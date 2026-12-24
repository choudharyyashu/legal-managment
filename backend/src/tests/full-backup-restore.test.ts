/**
 * Backup and restore against a small stand-in for MySQL on this computer, which speaks the real MySQL protocol.
 * It proves what is read, stored and written back. It does not prove that a real MySQL accepts the statements.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-backup-test-'));
process.env.STORAGE_ROOT = storage;
delete process.env.RESTORE_TEST_DATABASE_URL;

type Column = { name: string; type: number; flags?: number; charset?: number; extra?: string };
type Table = { columns: Column[]; rows: any[][] };
const TEXT = 253, BIGINT = 8, DECIMAL = 246, DATETIME = 12, JSON_TYPE = 245, BLOB = 252;
const BINARY = 63;

function startServer(tables: Record<string, Table>, brokenTable?: string) {
  const statements: string[] = [];
  const counts: Record<string, number> = {};
  const column = (c: Column) => ({
    catalog: 'def', schema: 's', table: 't', orgTable: 't', name: c.name, orgName: c.name,
    characterSet: c.charset ?? 224, columnLength: 1000, columnType: c.type, flags: c.flags ?? 0, decimals: 0,
  });
  const server = (mysql as any).createServer();
  server.on('connection', (conn: any) => {
    conn.on('error', () => {});
    conn.serverHandshake({
      protocolVersion: 10, serverVersion: '8.0.0', connectionId: 1, statusFlags: 2, characterSet: 224, capabilityFlags: 0xffffff,
      // Every request starts a new count of packets
      authCallback: (_: any, done: (e: any) => void) => (done(null), (conn.sequenceId = 0)),
    });
    const reply = (names: string[], rows: any[][]) =>
      conn.writeTextResult(rows.map((r) => Object.fromEntries(r.map((v, i) => [names[i], v]))), names.map((name) => column({ name, type: TEXT })));
    const answer = (sql: string) => {
      statements.push(sql);
      const name = /`([^`]+)`/.exec(sql)?.[1] || '';
      if (sql.startsWith('SHOW FULL TABLES')) return reply(['Tables_in_s', 'Table_type'], Object.keys(tables).map((t) => [t, 'BASE TABLE']));
      if (sql.startsWith('SHOW CREATE TABLE')) return reply(['Table', 'Create Table'], [[name, `CREATE TABLE \`${name}\` (id varchar(36))`]]);
      if (sql.startsWith('SHOW COLUMNS')) return reply(['Field', 'Extra'], tables[name].columns.map((c) => [c.name, c.extra || '']));
      if (sql === 'SHOW TRIGGERS') return reply(['Trigger'], tables.matters ? [['trg_no_overdraft']] : []);
      if (sql.startsWith('SHOW CREATE TRIGGER')) {
        return reply(['Trigger', 'SQL Original Statement'], [[name, 'CREATE DEFINER=`root`@`%` TRIGGER `trg_no_overdraft` BEFORE UPDATE ON `matters` FOR EACH ROW SET @a = 1']]);
      }
      if (sql.startsWith('SELECT COUNT(*)')) return reply(['n'], [[String(counts[name] || 0)]]);
      if (sql.startsWith('SELECT')) {
        if (name === brokenTable || sql.includes(`FROM \`${brokenTable}\``)) {
          return conn.writeError({ code: 1030, message: 'disk error' });
        }
        const table = tables[/FROM `([^`]+)`/.exec(sql)![1]];
        const kept = table.columns.map((c, i) => ({ c, i })).filter(({ c }) => sql.includes(`\`${c.name}\``));
        return conn.writeTextResult(table.rows.map((r) => Object.fromEntries(kept.map(({ c, i }) => [c.name, r[i]]))), kept.map(({ c }) => column(c)));
      }
      if (sql.startsWith('INSERT')) counts[name] = (counts[name] || 0) + (sql.match(/\('id-/g)?.length || 0);
      conn.writeOk();
    };
    for (const event of ['query', 'stmt_prepare']) {
      conn.on(event, (sql: string) => {
        answer(sql);
        conn.sequenceId = 0;
      });
    }
  });
  return new Promise<{ url: string; statements: string[]; close: () => void }>((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const { port } = server._server.address();
      resolve({ url: `mysql://test:test@127.0.0.1:${port}/s`, statements, close: () => server.close() });
    })
  );
}

const id: Column = { name: 'id', type: TEXT };
const simple = (n: number): Table => ({ columns: [id], rows: Array.from({ length: n }, (_, i) => [`id-${i}`]) });

const firm: Record<string, Table> = {
  clients: simple(3),
  matters: simple(2),
  trust_sub_ledgers: simple(1),
  trust_transactions: simple(450),
  pi_liens: {
    columns: [
      id,
      { name: 'big', type: BIGINT },
      { name: 'amount', type: DECIMAL, charset: BINARY },
      { name: 'made', type: DATETIME, charset: BINARY },
      { name: 'details', type: JSON_TYPE, charset: BINARY },
      { name: 'raw', type: BLOB, flags: 128, charset: BINARY },
      { name: 'note', type: TEXT },
      { name: 'total', type: TEXT, extra: 'STORED GENERATED' },
    ],
    rows: [
      ['id-1', '9223372036854775807', '60500.10', '2026-12-24 09:05:38.123', '{"a": 1}', '\u0000\u0001\'\\', "O'Brien \\ é ✓\nline", 'x'],
      ['id-2', null, '0.00', '2026-07-01 00:00:00.000', null, null, '', 'x'],
    ],
  },
  users: { columns: [id, { name: 'password_hash', type: TEXT }], rows: [['id-1', 'HASH-IN-TEST']] },
};

async function main() {
  const { BackupService } = await import('../modules/backup/backup.service.js');
  const { restoreDatabase, restoreFiles, verifyArchive } = await import('../modules/backup/backup-archive.js');
  let passed = 0;
  const test = async (name: string, run: () => Promise<void>) => {
    await run();
    console.log(`PASS ${++passed}: ${name}`);
  };

  fs.mkdirSync(path.join(storage, 'vault', 'm1'), { recursive: true });
  const large = Buffer.alloc(6 * 1024 * 1024, 7);
  fs.writeFileSync(path.join(storage, 'vault', 'm1', 'large-scan.pdf'), large);
  fs.writeFileSync(path.join(storage, 'vault', 'm1', 'empty.txt'), '');

  const source = await startServer(firm);
  process.env.DATABASE_URL = source.url;
  const backups = path.join(storage, 'backups');
  let archive = '';

  await test('all tables and files are held, also a file over 5 MB', async () => {
    const snap = await BackupService.performBackup();
    archive = path.join(backups, snap.archiveFile!);
    const held = await verifyArchive(archive);
    assert.deepEqual(held.tables, { clients: 3, matters: 2, trust_sub_ledgers: 1, trust_transactions: 450, pi_liens: 2, users: 1 });
    assert.equal(snap.recordsCount, 459);
    assert.equal(held.files, 2);
    assert.equal(held.fileBytes, large.length);
    assert.ok(source.statements.includes('START TRANSACTION WITH CONSISTENT SNAPSHOT'));
    assert.ok(!source.statements.some((s) => /^(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER)/.test(s)), 'the live database is only read');
    const raw = fs.readFileSync(archive);
    assert.ok(!raw.includes('HASH-IN-TEST') && !raw.includes('CREATE TABLE'), 'the file is encrypted');
    const manifest = fs.readFileSync(path.join(backups, snap.manifestFile!), 'utf8');
    assert.ok(!manifest.includes('HASH-IN-TEST'));
  });

  await test('an empty database is built again with the same values', async () => {
    const target = await startServer({});
    const done = await restoreDatabase(archive, target.url);
    assert.deepEqual(done, { tables: 6, rows: 459, triggers: 1 });
    const insert = target.statements.find((s) => s.startsWith('INSERT INTO `pi_liens`'))!;
    assert.ok(insert.startsWith('INSERT INTO `pi_liens` (`id`, `big`, `amount`, `made`, `details`, `raw`, `note`) VALUES'), 'no generated column');
    for (const value of ["'9223372036854775807'", "'60500.10'", "'2026-12-24 09:05:38.123'", `'{\\"a\\": 1}'`, "X'0001275c'", `'O\\'Brien \\\\ é ✓\\nline'`]) {
      assert.ok(insert.includes(value), `${value} in ${insert}`);
    }
    const trigger = target.statements.find((s) => s.includes('TRIGGER'))!;
    assert.ok(trigger.startsWith('CREATE TRIGGER `trg_no_overdraft`'), trigger);
    assert.ok(!target.statements.some((s) => s.startsWith('DROP')));
    target.close();
  });

  await test('a database that holds anything is refused and left alone', async () => {
    const before = source.statements.length;
    await assert.rejects(restoreDatabase(archive, source.url, { removeAfterwards: true }), /not empty/);
    assert.ok(!source.statements.slice(before).some((s) => /^(CREATE|INSERT|DROP)/.test(s)));
  });

  await test('the restore test says whether a database was rebuilt, and clears the test database', async () => {
    const without = await BackupService.performTestRestoreDrill();
    assert.equal(without.success, true);
    assert.equal(without.databaseRebuilt, false);
    assert.match(without.auditStatus, /rebuilding a database was not tested/);

    const target = await startServer({});
    process.env.RESTORE_TEST_DATABASE_URL = target.url;
    const withDatabase = await BackupService.performTestRestoreDrill();
    assert.equal(withDatabase.databaseRebuilt, true, withDatabase.auditStatus);
    assert.equal(target.statements.filter((s) => s.startsWith('DROP TABLE')).length, 6);
    delete process.env.RESTORE_TEST_DATABASE_URL;
    target.close();
  });

  await test('files come back the same, and only into an empty folder', async () => {
    const out = path.join(storage, 'restore-tests', 'out');
    assert.equal(await restoreFiles(archive, out), 2);
    assert.ok(fs.readFileSync(path.join(out, 'vault', 'm1', 'large-scan.pdf')).equals(large));
    assert.equal(fs.statSync(path.join(out, 'vault', 'm1', 'empty.txt')).size, 0);
    await assert.rejects(restoreFiles(archive, out), /not empty/);
  });

  await test('a changed or cut off file is found', async () => {
    const bytes = fs.readFileSync(archive);
    const copy = path.join(storage, 'restore-tests', 'copy.enc');
    fs.writeFileSync(copy, bytes.subarray(0, bytes.length - 100));
    await assert.rejects(verifyArchive(copy));
    const changed = Buffer.from(bytes);
    changed[changed.length >> 1] ^= 1;
    fs.writeFileSync(copy, changed);
    await assert.rejects(verifyArchive(copy));
    const target = await startServer({});
    await assert.rejects(restoreDatabase(copy, target.url));
    assert.equal(target.statements.length, 0, 'nothing is written from a damaged file');
    target.close();
  });

  await test('an unreadable table or a missing database gives no snapshot at all', async () => {
    const count = BackupService.getSnapshots().length;
    const files = fs.readdirSync(backups).length;
    const broken = await startServer(firm, 'pi_liens');
    process.env.DATABASE_URL = broken.url;
    await assert.rejects(BackupService.performBackup(), /no snapshot was saved/);
    broken.close();
    process.env.DATABASE_URL = 'mysql://none:none@127.0.0.1:1/none';
    await assert.rejects(BackupService.performBackup(), /no snapshot was saved/);
    assert.equal(BackupService.getSnapshots().length, count);
    assert.equal(fs.readdirSync(backups).length, files, 'no half file is left');
  });

  await test('old snapshots go after their retention, the newest full one never', async () => {
    const ledger = path.join(backups, 'snapshots.json');
    const [full] = JSON.parse(fs.readFileSync(ledger, 'utf8'));
    fs.writeFileSync(path.join(backups, 'old.backup.enc'), 'x');
    const old = { ...full, id: 'SNAP-OLD', timestamp: '2026-01-01 02:00:00 UTC', archiveFile: 'old.backup.enc', manifestFile: undefined };
    fs.writeFileSync(ledger, JSON.stringify([{ ...full, timestamp: '2026-01-02 02:00:00 UTC' }, old]));
    (BackupService as any).removeExpiredSnapshots(new Date('2026-12-24T00:00:00Z'));
    assert.deepEqual(BackupService.getSnapshots().map((s) => s.id), [full.id]);
    assert.ok(fs.existsSync(archive) && !fs.existsSync(path.join(backups, 'old.backup.enc')));
  });

  source.close();
}

main()
  .then(() => 0, (err) => (console.error(err), 1))
  .then((code) => {
    fs.rmSync(storage, { recursive: true, force: true });
    process.exit(code);
  });
