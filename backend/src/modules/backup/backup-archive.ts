/**
 * The backup file: every table of the database, its triggers, and the storage folder.
 *
 * Layout: mark, 12-byte iv, AES-256-GCM(gzip(one JSON value per line)), 16-byte tag.
 * Everything is streamed, so the size of the file vault does not matter to the server's memory.
 * Nothing is skipped quietly: a table or file that cannot be read stops the backup.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { pipeline, Readable } from 'stream';
import { pipeline as pipelineAsync } from 'stream/promises';
import { StringDecoder } from 'string_decoder';
import mysql from 'mysql2';
import { CredentialVaultService } from '../integrations/credential-vault.service.js';
import { parseDatabaseConfig } from '../../scripts/backup-db.js';

const MARK = Buffer.from('LPBACKUP2\n');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FILE_PART_BYTES = 1024 * 1024;
const INSERT_ROWS = 200;
const INSERT_CHARACTERS = 1024 * 1024;
/** Made by this feature itself. Everything else in the storage folder belongs in the backup. */
const NOT_BACKED_UP = new Set(['backups', 'restic-repo', 'restore-tests']);

type Line =
  | { t: 'start'; snapshotId: string; createdAt: string; database: string }
  | { t: 'table'; name: string; create: string; columns: string[] }
  | { t: 'row'; v: unknown[] }
  | { t: 'trigger'; name: string; create: string }
  | { t: 'file'; path: string; size: number; sha256: string }
  | { t: 'part'; b: string }
  | { t: 'end'; tables: Record<string, number>; files: number; fileBytes: number };

export interface ArchiveSummary {
  tables: Record<string, number>;
  files: number;
  fileBytes: number;
}

const quote = (name: string) => `\`${name.replace(/`/g, '``')}\``;

export class BackupConnection {
  private constructor(private readonly raw: mysql.Connection, readonly database: string) {}

  static async open(url?: string): Promise<BackupConnection> {
    const { host, port, user, password, database } = parseDatabaseConfig(url);
    const raw = mysql.createConnection({
      host,
      port,
      user,
      password,
      database,
      charset: 'utf8mb4',
      connectTimeout: 15000,
      // Values are copied exactly as MySQL prints them: no time zone shift, no rounding of large numbers
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      typeCast: (field: any, next: () => unknown) => (field.type === 'JSON' ? field.string('utf8') : next()),
    });
    await new Promise<void>((resolve, reject) => raw.connect((err) => (err ? reject(err) : resolve())));
    raw.on('error', () => {}); // a lost connection also fails the running query, which reports it
    const connection = new BackupConnection(raw, database);
    try {
      await connection.query("SET time_zone = '+00:00'");
    } catch (err) {
      await connection.close();
      throw err;
    }
    return connection;
  }

  async query(sql: string, values: unknown[] = []): Promise<any[]> {
    const [rows] = await this.raw.promise().query(sql, values);
    return rows as any[];
  }

  rows(sql: string): AsyncIterable<any[]> {
    return this.raw.query({ sql, rowsAsArray: true }).stream({ highWaterMark: 100 }) as any;
  }

  async tableNames(): Promise<string[]> {
    const rows = await this.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
    return rows.map((r) => String(Object.values(r)[0]));
  }

  close(): Promise<void> {
    return this.raw.promise().end().catch(() => this.raw.destroy());
  }
}

function listFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (dir === root && NOT_BACKED_UP.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) found.push(full);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return found;
}

export function storageBytes(root: string): number {
  return listFiles(root).reduce((sum, file) => sum + fs.statSync(file).size, 0);
}

/** Writes one archive. The caller gives a new file name; an unfinished file is removed again. */
export async function writeArchive(options: {
  filePath: string;
  snapshotId: string;
  storageRoot: string;
  requiredTables: string[];
  databaseUrl?: string;
}): Promise<ArchiveSummary> {
  const summary: ArchiveSummary = { tables: {}, files: 0, fileBytes: 0 };
  const db = await BackupConnection.open(options.databaseUrl);

  async function* lines(): AsyncGenerator<Line> {
    yield { t: 'start', snapshotId: options.snapshotId, createdAt: new Date().toISOString(), database: db.database };

    // All tables as they were at one moment, while staff keep working
    await db.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const names = await db.tableNames();
    const missing = options.requiredTables.filter((t) => !names.includes(t));
    if (missing.length > 0) throw new Error(`Tables missing from the database: ${missing.join(', ')}`);

    for (const name of names) {
      const [created] = await db.query(`SHOW CREATE TABLE ${quote(name)}`);
      // MySQL works out generated columns itself and refuses a value for them
      const columns = (await db.query(`SHOW COLUMNS FROM ${quote(name)}`))
        .filter((c) => !/(VIRTUAL|STORED) GENERATED/i.test(c.Extra || ''))
        .map((c) => String(c.Field));
      yield { t: 'table', name, create: created['Create Table'], columns };
      let count = 0;
      for await (const row of db.rows(`SELECT ${columns.map(quote).join(', ')} FROM ${quote(name)}`)) {
        count++;
        yield { t: 'row', v: row.map((v) => (Buffer.isBuffer(v) ? { b: v.toString('base64') } : v)) };
      }
      summary.tables[name] = count;
    }

    for (const { Trigger: name } of await db.query('SHOW TRIGGERS')) {
      const [created] = await db.query(`SHOW CREATE TRIGGER ${quote(name)}`);
      // The user that made the trigger need not exist on the server it is restored to
      const create = String(created['SQL Original Statement']).replace(/^CREATE\s+DEFINER\s*=\s*\S+\s+/i, 'CREATE ');
      yield { t: 'trigger', name, create };
    }
    await db.query('COMMIT');

    for (const file of listFiles(options.storageRoot)) {
      const content = await fs.promises.readFile(file);
      yield {
        t: 'file',
        path: path.relative(options.storageRoot, file).replace(/\\/g, '/'),
        size: content.length,
        sha256: crypto.createHash('sha256').update(content).digest('hex'),
      };
      for (let at = 0; at < content.length; at += FILE_PART_BYTES) {
        yield { t: 'part', b: content.subarray(at, at + FILE_PART_BYTES).toString('base64') };
      }
      summary.files++;
      summary.fileBytes += content.length;
    }
    yield { t: 'end', ...summary };
  }

  async function* text() {
    for await (const line of lines()) yield `${JSON.stringify(line)}\n`;
  }

  let created = false;
  try {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', CredentialVaultService.backupKey(), iv);
    await fs.promises.writeFile(options.filePath, Buffer.concat([MARK, iv]), { mode: 0o600, flag: 'wx' });
    created = true;
    await pipelineAsync(Readable.from(text()), zlib.createGzip(), cipher, fs.createWriteStream(options.filePath, { flags: 'a' }));
    await fs.promises.appendFile(options.filePath, cipher.getAuthTag());
    return summary;
  } catch (err) {
    if (created) await fs.promises.rm(options.filePath, { force: true });
    throw err;
  } finally {
    await db.close();
  }
}

/** The lines of an archive. A changed, cut off or wrongly keyed file throws, at the latest on its last line. */
async function* readLines(filePath: string): AsyncGenerator<Line> {
  const size = (await fs.promises.stat(filePath)).size;
  const start = MARK.length + IV_BYTES;
  const end = size - TAG_BYTES;
  if (end <= start) throw new Error('The backup file is incomplete.');

  const head = Buffer.alloc(start);
  const tag = Buffer.alloc(TAG_BYTES);
  const handle = await fs.promises.open(filePath, 'r');
  try {
    await handle.read(head, 0, start, 0);
    await handle.read(tag, 0, TAG_BYTES, end);
  } finally {
    await handle.close();
  }
  if (!head.subarray(0, MARK.length).equals(MARK)) throw new Error('This is not a full backup file.');

  const decipher = crypto.createDecipheriv('aes-256-gcm', CredentialVaultService.backupKey(), head.subarray(MARK.length));
  decipher.setAuthTag(tag);
  // An error in any part reaches the loop below through the last stream
  const plain = pipeline(fs.createReadStream(filePath, { start, end: end - 1 }), decipher, zlib.createGunzip(), () => {});
  const decoder = new StringDecoder('utf8');
  let parts: string[] = [];
  for await (const chunk of plain) {
    const pieces = decoder.write(chunk as Buffer).split('\n');
    for (let i = 0; i < pieces.length - 1; i++) {
      parts.push(pieces[i]);
      yield JSON.parse(parts.join('')) as Line;
      parts = [];
    }
    parts.push(pieces[pieces.length - 1]);
  }
}

/** Reads a whole archive, checks every file and count, and hands each line to the visitor. */
async function walkArchive(filePath: string, visit: (line: Line, table: string) => Promise<void> | void): Promise<ArchiveSummary> {
  const summary: ArchiveSummary = { tables: {}, files: 0, fileBytes: 0 };
  let table = '';
  let file: { path: string; size: number; sha256: string; hash: crypto.Hash; read: number } | null = null;
  let end: ArchiveSummary | null = null;

  const closeFile = () => {
    if (!file) return;
    if (file.read !== file.size || file.hash.digest('hex') !== file.sha256) {
      throw new Error(`File is damaged in the backup: ${file.path}`);
    }
    summary.files++;
    summary.fileBytes += file.size;
    file = null;
  };

  for await (const line of readLines(filePath)) {
    if (line.t === 'part') {
      if (!file) throw new Error('The backup file is out of order.');
      const content = Buffer.from(line.b, 'base64');
      file.hash.update(content);
      file.read += content.length;
    } else {
      closeFile();
      if (line.t === 'table') summary.tables[(table = line.name)] = 0;
      else if (line.t === 'row') summary.tables[table]++;
      else if (line.t === 'file') file = { ...line, hash: crypto.createHash('sha256'), read: 0 };
      else if (line.t === 'end') end = { tables: line.tables, files: line.files, fileBytes: line.fileBytes };
    }
    await visit(line, table);
  }

  if (!end) throw new Error('The backup file is incomplete.');
  const differs = Object.keys({ ...end.tables, ...summary.tables }).filter((t) => end!.tables[t] !== summary.tables[t]);
  if (differs.length > 0 || end.files !== summary.files) {
    throw new Error(`The backup does not hold what it says it holds${differs.length ? `: ${differs.join(', ')}` : ''}.`);
  }
  return summary;
}

export function verifyArchive(filePath: string): Promise<ArchiveSummary> {
  return walkArchive(filePath, () => {});
}

/**
 * Builds the database again from an archive, then counts every table in it.
 * The target must be empty, so this can never write over the firm's real database.
 */
export async function restoreDatabase(
  filePath: string,
  targetUrl: string,
  options: { removeAfterwards?: boolean } = {}
): Promise<{ tables: number; rows: number; triggers: number }> {
  await verifyArchive(filePath); // nothing is written from a damaged file
  const db = await BackupConnection.open(targetUrl);
  const made: string[] = [];
  try {
    const existing = await db.query('SHOW FULL TABLES');
    if (existing.length > 0) {
      throw new Error(`The database "${db.database}" is not empty (${existing.length} tables). Restore only into a new, empty database.`);
    }
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    await db.query("SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO'"); // rows were valid when saved
    let insert = '';
    let waiting: unknown[][] = [];
    let characters = 0;
    let triggers = 0;
    const flush = async () => {
      if (waiting.length > 0) await db.query(insert, [waiting]);
      waiting = [];
      characters = 0;
    };

    const summary = await walkArchive(filePath, async (line) => {
      if (line.t === 'row') {
        const row = line.v.map((v: any) => (v && typeof v === 'object' ? Buffer.from(v.b, 'base64') : v));
        waiting.push(row);
        characters += row.reduce<number>((sum, v: any) => sum + (v?.length || 8), 0);
        if (waiting.length >= INSERT_ROWS || characters >= INSERT_CHARACTERS) await flush();
        return;
      }
      await flush();
      if (line.t === 'table') {
        await db.query(line.create);
        made.push(line.name);
        insert = `INSERT INTO ${quote(line.name)} (${line.columns.map(quote).join(', ')}) VALUES ?`;
      } else if (line.t === 'trigger') {
        await db.query(line.create);
        triggers++;
      }
    });

    for (const [name, expected] of Object.entries(summary.tables)) {
      const [{ n }] = await db.query(`SELECT COUNT(*) AS n FROM ${quote(name)}`);
      if (Number(n) !== expected) throw new Error(`Table ${name} has ${n} rows after the restore, expected ${expected}.`);
    }
    await db.query('SET FOREIGN_KEY_CHECKS = 1');
    return {
      tables: made.length,
      rows: Object.values(summary.tables).reduce((sum, n) => sum + n, 0),
      triggers,
    };
  } finally {
    try {
      if (options.removeAfterwards && made.length > 0) {
        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        for (const name of made) await db.query(`DROP TABLE ${quote(name)}`);
      }
    } finally {
      await db.close();
    }
  }
}

/** Puts the storage folder back into a new or empty folder. */
export async function restoreFiles(filePath: string, targetDir: string): Promise<number> {
  await verifyArchive(filePath);
  const root = path.resolve(targetDir);
  await fs.promises.mkdir(root, { recursive: true });
  if ((await fs.promises.readdir(root)).length > 0) throw new Error(`The folder ${root} is not empty.`);
  let current = '';
  const summary = await walkArchive(filePath, async (line) => {
    if (line.t === 'file') {
      current = path.resolve(root, line.path);
      if (!current.startsWith(root + path.sep)) throw new Error(`Unsafe file name in the backup: ${line.path}`);
      await fs.promises.mkdir(path.dirname(current), { recursive: true });
      await fs.promises.writeFile(current, '', { mode: 0o600 });
    } else if (line.t === 'part') {
      await fs.promises.appendFile(current, Buffer.from(line.b, 'base64'));
    }
  });
  return summary.files;
}
