/**
 * Proves that a file from `npm run db:backup` can be restored: loads it into a NEW, EMPTY database, then checks the
 * number of tables, rows and triggers against the last line of the file, and that no foreign key points to nothing.
 *
 *   RESTORE_DATABASE_URL=mysql://USER:PASS@HOST:PORT/EMPTY_DB npm run db:verify-dump -- <file.sql>
 *
 * The target must be given and must be empty, so this can never write over the firm's real database.
 */
import fs from 'fs';
import { pathToFileURL } from 'url';
import { DUMP_END_MARK, openForDump, splitDump, verifyBackupIntegrity } from './backup-db.js';

export async function restoreSqlDump(file: string, targetUrl: string) {
  const integrity = verifyBackupIntegrity(file);
  if (!integrity.isValid) {
    throw new Error(
      `The file is not a complete backup${integrity.missingTables.length ? `; missing tables: ${integrity.missingTables.join(', ')}` : ''}.`
    );
  }
  const sql = fs.readFileSync(file, 'utf-8');
  const statements = splitDump(sql);
  const lastLine = sql.trimEnd().split('\n').pop()!;
  const [, tables, rows, triggers] = (/: (\d+) tables, (\d+) rows, (\d+) triggers$/.exec(lastLine) || []).map(Number);
  if (!lastLine.startsWith(DUMP_END_MARK) || !tables) throw new Error('The last line of the file does not say what it holds.');

  const { connection, config } = await openForDump(targetUrl);
  const query = async (text: string) => (await connection.query(text))[0] as any[];
  try {
    if ((await query('SHOW FULL TABLES')).length) {
      throw new Error(`The database "${config.database}" is not empty. Restore only into a new, empty database.`);
    }
    for (const statement of statements) await query(statement);

    const names = (await query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")).map((r) => String(Object.values(r)[0]));
    const counts: Record<string, number> = {};
    for (const name of names) counts[name] = Number((await query(`SELECT COUNT(*) AS n FROM \`${name}\``))[0].n);
    const found = {
      tables: names.length,
      rows: Object.values(counts).reduce((sum, n) => sum + n, 0),
      triggers: (await query('SHOW TRIGGERS')).length,
    };
    if (found.tables !== tables || found.rows !== rows || found.triggers !== triggers) {
      throw new Error(`Restored ${JSON.stringify(found)}, but the file says ${JSON.stringify({ tables, rows, triggers })}.`);
    }

    const keys = await query(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c, REFERENCED_TABLE_NAME AS rt, REFERENCED_COLUMN_NAME AS rc
      FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`);
    const orphans: string[] = [];
    for (const k of keys) {
      const [{ n }] = await query(
        `SELECT COUNT(*) AS n FROM \`${k.t}\` a LEFT JOIN \`${k.rt}\` b ON a.\`${k.c}\` = b.\`${k.rc}\` WHERE a.\`${k.c}\` IS NOT NULL AND b.\`${k.rc}\` IS NULL`
      );
      if (Number(n)) orphans.push(`${k.t}.${k.c} -> ${k.rt}: ${n}`);
    }
    return { ...found, foreignKeys: keys.length, orphans, counts };
  } finally {
    await connection.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  const target = process.env.RESTORE_DATABASE_URL;
  (async () => {
    if (!file || !target) throw new Error('Give the .sql file, and RESTORE_DATABASE_URL for a new, empty database.');
    const r = await restoreSqlDump(file, target);
    console.log(`Restored and counted: ${r.tables} tables, ${r.rows} rows, ${r.triggers} triggers, ${r.foreignKeys} foreign keys.`);
    if (r.orphans.length) throw new Error(`Rows that point to nothing: ${r.orphans.join('; ')}`);
    console.log('Every foreign key points to an existing row.');
  })().catch((err) => {
    console.error(`Restore check failed: ${String(err?.message || err).replace(/:\/\/([^:]+):([^@]+)@/g, '://$1:***@')}`);
    process.exit(1);
  });
}
