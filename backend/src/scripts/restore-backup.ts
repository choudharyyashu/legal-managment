/**
 * Restores a full backup of the application (SNAP-….backup.enc) into a NEW, EMPTY database and folder.
 *
 *   RESTORE_DATABASE_URL=mysql://… RESTORE_STORAGE_DIR=/new/folder npm run db:restore -- <backup file>
 *
 * INTEGRATIONS_ENCRYPTION_KEY must be the key of the server that made the backup.
 * With neither target set, the file is only checked.
 */
import 'dotenv/config';
import { restoreDatabase, restoreFiles, verifyArchive } from '../modules/backup/backup-archive.js';
import { sanitizeDbErrorMessage } from '../config/database.js';

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Give the path of the backup file.');
  const { RESTORE_DATABASE_URL, RESTORE_STORAGE_DIR } = process.env;

  const held = await verifyArchive(file);
  const rows = Object.values(held.tables).reduce((sum, n) => sum + n, 0);
  console.log(`The backup is sound: ${Object.keys(held.tables).length} tables, ${rows} rows, ${held.files} files.`);

  if (RESTORE_DATABASE_URL) {
    const done = await restoreDatabase(file, RESTORE_DATABASE_URL);
    console.log(`Database restored: ${done.tables} tables, ${done.rows} rows, ${done.triggers} triggers.`);
  }
  if (RESTORE_STORAGE_DIR) console.log(`Files restored: ${await restoreFiles(file, RESTORE_STORAGE_DIR)}.`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`Restore failed: ${sanitizeDbErrorMessage(err?.message || String(err))}`);
    process.exit(1);
  }
);
