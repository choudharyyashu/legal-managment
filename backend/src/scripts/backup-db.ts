/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Database Backup Utility
 *
 * Requirements:
 * - Strictly parses DATABASE_URL or DB_* environment variables.
 * - Redacts sensitive credentials in all log statements.
 * - Refuses to silently connect to cloud/remote databases without explicit confirmation.
 * - Generates a valid SQL schema + data dump.
 * - Verifies backup integrity against core legal practice tables.
 *
 * RUN: npm run db:backup -- --confirm-cloud
 *
 * RESTORE PROCEDURE (new, EMPTY database only; the file never drops or replaces a table):
 *   RESTORE_DATABASE_URL=mysql://USER:PASS@HOST:PORT/EMPTY_DB npm run db:verify-dump -- <BACKUP_FILE>.sql
 * or
 *   mysql -h <HOST> -P <PORT> -u <USER> -p <EMPTY_DATABASE> < <BACKUP_FILE>.sql
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

/** The last line of a complete file. A file that was cut off does not have it. */
export const DUMP_END_MARK = '-- Dump completed';

export interface DatabaseConfig {
  host: string;
  port: number;
  user: string;
  password?: string;
  database: string;
  isCloud: boolean;
}

export const CORE_LEGAL_TABLES = [
  'matters',
  'clients',
  'users',
  'trust_sub_ledgers',
  'trust_transactions',
];

/**
 * Safely redacts credentials from any connection string or URL.
 */
export function redactCredentials(rawUrl?: string): string {
  if (!rawUrl) return '[EMPTY_URL]';
  return rawUrl.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:***@');
}

/**
 * Parses and validates connection parameters from DATABASE_URL or environment variables.
 * Refuses to silently default to localhost.
 */
export function parseDatabaseConfig(connectionUrl?: string): DatabaseConfig {
  const urlString = connectionUrl || process.env.DATABASE_URL;

  if (urlString) {
    try {
      const parsed = new URL(urlString);
      const host = parsed.hostname;
      const port = parsed.port ? parseInt(parsed.port, 10) : 3306;
      const user = decodeURIComponent(parsed.username || 'root');
      const password = decodeURIComponent(parsed.password || '');
      const database = parsed.pathname.replace(/^\//, '');

      if (!host || !database) {
        throw new Error('DATABASE_URL is missing host or database name.');
      }

      const isCloud = host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';

      return {
        host,
        port,
        user,
        password,
        database,
        isCloud,
      };
    } catch (err: any) {
      throw new Error(`Failed to parse DATABASE_URL: ${err.message}`);
    }
  }

  // Fallback to explicit DB_* variables
  const host = process.env.DB_HOST;
  const port = process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306;
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME;

  if (!host || !user || !database) {
    throw new Error(
      'Database configuration missing. Neither DATABASE_URL nor DB_HOST/DB_USER/DB_NAME are set. Refusing to default to localhost.'
    );
  }

  const isCloud = host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';

  return {
    host,
    port,
    user,
    password,
    database,
    isCloud,
  };
}

/**
 * Validates whether remote/cloud backup is authorized.
 */
export function validateTargetHost(config: DatabaseConfig, allowCloud: boolean): void {
  if (config.isCloud && !allowCloud) {
    throw new Error(
      `ABORTED: Target '${config.host}:${config.port}/${config.database}' is a remote/cloud database. ` +
        `Cloud backups require explicit confirmation via --confirm-cloud or CONFIRM_CLOUD_BACKUP=true.`
    );
  }
}

/**
 * Verifies that a generated SQL dump file is non-empty and contains required core tables.
 */
export function verifyBackupIntegrity(
  filePath: string,
  requiredTables: string[] = CORE_LEGAL_TABLES
): { isValid: boolean; isComplete: boolean; tableCount: number; missingTables: string[]; fileSizeBytes: number } {
  if (!fs.existsSync(filePath)) {
    return { isValid: false, isComplete: false, tableCount: 0, missingTables: requiredTables, fileSizeBytes: 0 };
  }

  const stat = fs.statSync(filePath);
  if (stat.size === 0) {
    return { isValid: false, isComplete: false, tableCount: 0, missingTables: requiredTables, fileSizeBytes: 0 };
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const missingTables: string[] = [];

  for (const table of requiredTables) {
    const tablePattern = new RegExp(`CREATE TABLE (\`?${table}\`?|"${table}")`, 'i');
    if (!tablePattern.test(content)) {
      missingTables.push(table);
    }
  }

  const createMatches = content.match(/CREATE TABLE/gi);
  const tableCount = createMatches ? createMatches.length : 0;

  const isComplete = content.trimEnd().split('\n').pop()!.startsWith(DUMP_END_MARK) && /^COMMIT;$/m.test(content);

  return {
    isValid: missingTables.length === 0 && tableCount > 0 && stat.size > 1024 && isComplete,
    isComplete,
    tableCount,
    missingTables,
    fileSizeBytes: stat.size,
  };
}

const ident = (name: string) => `\`${name.replace(/`/g, '``')}\``;
const INSERT_CHARACTERS = 512 * 1024;

/** Opens a connection that returns every value exactly as MySQL prints it. */
export async function openForDump(url?: string): Promise<{ connection: mysql.Connection; config: DatabaseConfig }> {
  const config = parseDatabaseConfig(url);
  const connection = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    connectTimeout: 20000,
    // No time zone shift, no lost milliseconds, no rounding of large numbers
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    typeCast: (field: any, next: () => unknown) => (field.type === 'JSON' ? field.string('utf8') : next()),
  });
  await connection.query("SET time_zone = '+00:00'");
  return { connection, config };
}

function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return v.toString();
  if (Buffer.isBuffer(v)) return v.length ? `0x${v.toString('hex')}` : "''";
  return mysql.escape(String(v));
}

/**
 * Generates the full SQL file: all tables as they were at one moment, their rows and the triggers.
 * Anything that cannot be read stops it, so a partial file is never produced.
 */
export async function generateSqlDump(
  connection: mysql.Connection,
  databaseName: string
): Promise<{ sql: string; counts: Record<string, number>; triggers: number }> {
  const query = async (sql: string) => (await connection.query(sql))[0] as any[];
  await query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  const tables = (await query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")).map((row) => String(Object.values(row)[0]));

  const out: string[] = [
    '-- HEUGLY & BLUDWORTH Database Backup',
    `-- Database: ${databaseName}`,
    `-- Timestamp: ${new Date().toISOString()}`,
    '-- Restore into a new, empty database.',
    '',
    'SET NAMES utf8mb4;',
    "SET time_zone = '+00:00';",
    'SET FOREIGN_KEY_CHECKS = 0;',
    "SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO';",
    '',
  ];
  const counts: Record<string, number> = {};

  // Creating a table ends a transaction in MySQL, so all tables come first and the rows follow in one transaction.
  for (const table of tables) {
    const [created] = await query(`SHOW CREATE TABLE ${ident(table)}`);
    out.push(`${created['Create Table']};`, '');
  }
  out.push('START TRANSACTION;', '');
  for (const table of tables) {
    // MySQL works out generated columns itself and refuses a value for them
    const columns = (await query(`SHOW COLUMNS FROM ${ident(table)}`))
      .filter((c) => !/(VIRTUAL|STORED) GENERATED/i.test(c.Extra || ''))
      .map((c) => ident(String(c.Field)));
    const [rows] = (await connection.query({ sql: `SELECT ${columns.join(', ')} FROM ${ident(table)}`, rowsAsArray: true })) as any;
    counts[table] = rows.length;
    let batch: string[] = [];
    let size = 0;
    const flush = () => {
      if (batch.length) out.push(`INSERT INTO ${ident(table)} (${columns.join(', ')}) VALUES\n${batch.join(',\n')};`);
      batch = [];
      size = 0;
    };
    for (const row of rows as unknown[][]) {
      const text = `(${row.map(sqlValue).join(', ')})`;
      if (size + text.length > INSERT_CHARACTERS) flush();
      batch.push(text);
      size += text.length;
    }
    flush();
  }
  out.push('', 'COMMIT;', '');

  const triggers = await query('SHOW TRIGGERS');
  for (const { Trigger: name } of triggers) {
    const [created] = await query(`SHOW CREATE TRIGGER ${ident(name)}`);
    // The user that made the trigger need not exist on the server it is restored to
    const create = String(created['SQL Original Statement']).replace(/^CREATE\s+DEFINER\s*=\s*\S+\s+/i, 'CREATE ');
    out.push('DELIMITER $$', `${create}$$`, 'DELIMITER ;', '');
  }
  await query('COMMIT');

  const rowTotal = Object.values(counts).reduce((sum, n) => sum + n, 0);
  out.push('SET FOREIGN_KEY_CHECKS = 1;', `${DUMP_END_MARK}: ${tables.length} tables, ${rowTotal} rows, ${triggers.length} triggers`, '');
  return { sql: out.join('\n'), counts, triggers: triggers.length };
}

/** The statements of a file made above, one by one. */
export function splitDump(sql: string): string[] {
  const statements: string[] = [];
  let delimiter = ';';
  let current: string[] = [];
  let inString = false;
  for (const line of sql.split('\n')) {
    if (!inString && !current.length && (/^\s*$/.test(line) || line.startsWith('--'))) continue;
    if (!inString && /^DELIMITER /.test(line)) {
      delimiter = line.slice(10).trim();
      continue;
    }
    if (delimiter === ';') {
      for (let i = 0; i < line.length; i++) {
        if (inString && line[i] === '\\') i++;
        else if (line[i] === "'") inString = !inString;
      }
    }
    current.push(line);
    if (!inString && line.endsWith(delimiter)) {
      statements.push(current.join('\n').slice(0, -delimiter.length));
      current = [];
    }
  }
  if (current.length) throw new Error('The file ends in the middle of a statement. It is incomplete.');
  return statements;
}

/**
 * Main Backup Orchestrator
 */
export async function backupDatabase(options?: {
  dryRun?: boolean;
  confirmCloud?: boolean;
  targetUrl?: string;
  outputDir?: string;
}): Promise<string> {
  const allowCloud =
    options?.confirmCloud ||
    process.env.CONFIRM_CLOUD_BACKUP === 'true' ||
    process.argv.includes('--confirm-cloud');

  const config = parseDatabaseConfig(options?.targetUrl);

  console.log(`[Backup] Host: ${config.host}:${config.port}`);
  console.log(`[Backup] Database: ${config.database}`);
  console.log(`[Backup] Target Type: ${config.isCloud ? 'REMOTE / CLOUD' : 'LOCAL'}`);

  validateTargetHost(config, allowCloud);

  if (options?.dryRun) {
    console.log('[Backup] Dry run mode enabled. Configuration verified successfully.');
    return 'DRY_RUN_SUCCESS';
  }

  const { connection } = await openForDump(options?.targetUrl);

  try {
    console.log(`[Backup] Connected to database '${config.database}'. Extracting schema and data...`);
    const dump = await generateSqlDump(connection, config.database);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupsDir = options?.outputDir || path.resolve(process.cwd(), 'backups');

    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }

    const backupFilePath = path.join(backupsDir, `backup-${config.database}-${timestamp}.sql`);
    // Written under another name first, so a file with the final name is always a finished one
    const partialPath = `${backupFilePath}.partial`;
    fs.writeFileSync(partialPath, dump.sql, { encoding: 'utf-8', mode: 0o600 });

    const integrity = verifyBackupIntegrity(partialPath);
    const expected = Object.keys(dump.counts).length;
    if (!integrity.isValid || integrity.tableCount < expected) {
      fs.rmSync(partialPath, { force: true });
      throw new Error(
        integrity.missingTables.length
          ? `Backup verification failed: Missing required core tables [${integrity.missingTables.join(', ')}].`
          : `Backup verification failed: the file holds ${integrity.tableCount} of ${expected} tables or has no end mark.`
      );
    }
    fs.renameSync(partialPath, backupFilePath);

    console.log(`[Backup] Backup successfully written to: ${backupFilePath}`);
    console.log(`[Backup] Tables: ${expected}, rows: ${Object.values(dump.counts).reduce((a, n) => a + n, 0)}, triggers: ${dump.triggers}, File size: ${integrity.fileSizeBytes} bytes`);
    return backupFilePath;
  } finally {
    await connection.end();
  }
}

// Execution CLI block
if (process.argv[1] && process.argv[1].endsWith('backup-db.ts')) {
  backupDatabase().catch((err) => {
    console.error('[Backup Error]:', err.message);
    process.exit(1);
  });
}
