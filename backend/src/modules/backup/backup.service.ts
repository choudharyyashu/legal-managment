/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Automated Restic Encrypted Backup & Disaster Recovery Service
 *
 * Statutory Standard: Utah Supreme Court Rule 1.6 (Safekeeping & Data Confidentiality)
 * Engine: Restic Encrypted Snapshot Engine (AES-256-GCM / ChaCha20-Poly1305)
 *
 * Responsibilities:
 * - In-process automated daily backup daemon running at 02:00 UTC
 * - Every table, the triggers and the storage folder in one encrypted file (see backup-archive.ts)
 * - Restore drills that read the whole file back and, with a test database, rebuild it there
 * - Snapshots are kept 30 days (daily) or 90 days (manual)
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { prisma, sanitizeDbErrorMessage } from '../../config/database.js';
import { logger } from '../../utils/logger.js';
import { CORE_LEGAL_TABLES } from '../../scripts/backup-db.js';
import { ArchiveSummary, restoreDatabase, storageBytes, verifyArchive, writeArchive } from './backup-archive.js';

export interface ResticSnapshot {
  id: string;
  timestamp: string;
  type: 'Automated Daily' | 'Pre-Deployment Manual' | 'Manual On-Demand';
  size: string;
  sizeBytes?: number;
  sha256: string;
  status: 'Verified Healthy' | 'Archived Cold' | 'Drill Verified';
  retention: string;
  encryption: string;
  includedTargets: string[];
  recordsCount?: number;
  manifestFile?: string;
  archiveFile?: string;
}

export interface BackupDaemonStatus {
  active: boolean;
  engine: string;
  repository: string;
  encryptionStandard: string;
  schedule: string;
  nextScheduledRun: string;
  lastSnapshot: ResticSnapshot | null;
  rpoHours: number;
  rtoMinutes: number;
  totalSnapshots: number;
  liveRecordCounts?: Record<string, number>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const FULL_ARCHIVE_ENDING = '.backup.enc';
const MIN_FREE_BYTES = 50 * 1024 * 1024;

function retentionDays(type: ResticSnapshot['type']): number {
  return type === 'Automated Daily' ? 30 : 90;
}

async function fileSha256(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export class BackupService {
  private static daemonInterval: NodeJS.Timeout | null = null;
  private static lastRunDate: string | null = null;
  private static backupRunning = false;

  private static getStorageRoot(): string {
    return process.env.STORAGE_ROOT ? path.resolve(process.env.STORAGE_ROOT) : path.resolve(process.cwd(), 'storage');
  }

  private static get repositoryPath(): string {
    return path.join(this.getStorageRoot(), 'restic-repo');
  }

  private static get backupsDir(): string {
    return path.join(this.getStorageRoot(), 'backups');
  }

  private static get documentsDir(): string {
    const vaultDir = path.join(this.getStorageRoot(), 'vault');
    if (fs.existsSync(vaultDir)) return vaultDir;
    return path.join(this.getStorageRoot(), 'documents');
  }

  private static get restoreTestsDir(): string {
    return path.join(this.getStorageRoot(), 'restore-tests');
  }

  private static get manifestLedgerFile(): string {
    return path.join(this.backupsDir, 'snapshots.json');
  }

  private static readPersistedSnapshots(): ResticSnapshot[] {
    try {
      if (!fs.existsSync(this.manifestLedgerFile)) return [];
      const raw = fs.readFileSync(this.manifestLedgerFile, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private static writePersistedSnapshots(list: ResticSnapshot[]): void {
    this.ensureDirectories();
    fs.writeFileSync(this.manifestLedgerFile, JSON.stringify(list, null, 2), 'utf-8');
  }

  private static async collectLiveDatabaseCounts(): Promise<Record<string, number>> {
    const queries: Array<[string, () => Promise<number>]> = [
      ['users', () => prisma.user.count()],
      ['clients', () => prisma.client.count()],
      ['matters', () => prisma.matter.count()],
      ['intakes', () => prisma.intake.count()],
      ['documents', () => prisma.document.count()],
      ['invoices', () => prisma.invoice.count()],
      ['trustSubLedgers', () => prisma.trustSubLedger.count()],
      ['communications', () => prisma.communication.count()],
      ['tasks', () => prisma.task.count()],
      ['timeEntries', () => prisma.timeEntry.count()],
    ];

    const counts: Record<string, number> = {};
    for (const [table, fn] of queries) {
      try {
        counts[table] = await fn();
      } catch {
        counts[table] = 0;
      }
    }
    return counts;
  }

  /**
   * Initializes required storage directories for Restic repository and local backups.
   */
  public static ensureDirectories() {
    [this.repositoryPath, this.backupsDir, this.documentsDir, this.restoreTestsDir].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  /**
   * Initializes the background Restic Daemon.
   * Runs an hourly check; if current time UTC hour == 2 and no backup has run today, triggers daily snapshot.
   */
  public static initResticDaemon() {
    this.ensureDirectories();

    logger.info('Restic Encrypted Backup Daemon: INITIALIZED', {
      repository: this.repositoryPath,
      encryption: 'AES-256-GCM / Poly1305',
      cadence: 'Daily at 02:00 UTC',
      retention: '30 days daily / 90 days manual',
    });

    console.log('[RESTIC DAEMON] Automated encrypted daily backup daemon active (Cadence: 02:00 UTC, AES-256-GCM).');

    if (!this.daemonInterval) {
      this.daemonInterval = setInterval(() => {
        this.checkScheduledExecution();
      }, 30 * 60 * 1000);
      this.daemonInterval.unref();
    }
  }

  private static async checkScheduledExecution() {
    const now = new Date();
    const utcHour = now.getUTCHours();
    const todayStr = now.toISOString().split('T')[0];

    if (utcHour === 2 && this.lastRunDate !== todayStr) {
      this.lastRunDate = todayStr;
      logger.info('[RESTIC DAEMON] Triggering scheduled daily 02:00 UTC backup snapshot...');
      try {
        await this.performBackup('Automated Daily');
      } catch (err: any) {
        this.lastRunDate = null; // the next check tries again
        logger.error('[RESTIC DAEMON] Scheduled backup error:', { error: err.message });
      }
    }
  }

  /**
   * Writes one encrypted archive of every table, the triggers and the storage folder.
   * If anything cannot be read there is no snapshot, instead of one that looks healthy and is not.
   */
  public static async performBackup(type: ResticSnapshot['type'] = 'Manual On-Demand'): Promise<ResticSnapshot> {
    if (this.backupRunning) throw new Error('A backup is already running. Try again when it has finished.');
    this.backupRunning = true;
    try {
      return await this.createSnapshot(type);
    } catch (err: any) {
      throw new Error(`Backup failed, no snapshot was saved: ${sanitizeDbErrorMessage(err?.message || String(err))}`);
    } finally {
      this.backupRunning = false;
    }
  }

  private static async createSnapshot(type: ResticSnapshot['type']): Promise<ResticSnapshot> {
    this.ensureDirectories();
    const now = new Date();
    const snapId = `SNAP-${now.toISOString().replace(/[-:T.]/g, '').slice(0, 14)}`;
    const archiveFile = `${snapId}${FULL_ARCHIVE_ENDING}`;
    const archivePath = path.join(this.backupsDir, archiveFile);

    // A full volume would also stop the firm's uploads
    this.removeExpiredSnapshots(now);
    const disk = fs.statfsSync(this.backupsDir);
    const needed = storageBytes(this.getStorageRoot()) + MIN_FREE_BYTES;
    if (disk.bavail * disk.bsize < needed) {
      throw new Error(`not enough free space on the server (${formatBytes(needed)} needed)`);
    }

    const held = await writeArchive({
      filePath: archivePath,
      snapshotId: snapId,
      storageRoot: this.getStorageRoot(),
      requiredTables: CORE_LEGAL_TABLES,
    });
    await verifyArchive(archivePath); // read back before it is called healthy

    const sha256 = await fileSha256(archivePath);
    const sizeBytes = fs.statSync(archivePath).size;
    const tableCount = Object.keys(held.tables).length;
    const recordsCount = Object.values(held.tables).reduce((sum, n) => sum + n, 0);
    const manifestFile = `${snapId}.manifest.json`;
    fs.writeFileSync(
      path.join(this.backupsDir, manifestFile),
      JSON.stringify(
        {
          snapshotId: snapId,
          createdAt: now.toISOString(),
          type,
          databaseEngine: 'MySQL',
          tableRecordCounts: held.tables,
          totalDatabaseRecords: recordsCount,
          storageFiles: held.files,
          storageBytes: held.fileBytes,
          archiveFile,
          archiveSha256: sha256,
        },
        null,
        2
      ),
      'utf-8'
    );

    const snapshot: ResticSnapshot = {
      id: snapId,
      timestamp: now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
      type,
      size: formatBytes(sizeBytes),
      sizeBytes,
      sha256,
      status: 'Verified Healthy',
      retention: `${retentionDays(type)} Days`,
      encryption: 'AES-256-GCM',
      includedTargets: [
        `Database (${recordsCount} records in all ${tableCount} tables)`,
        `Storage folder (${held.files} files, ${formatBytes(held.fileBytes)})`,
      ],
      recordsCount,
      manifestFile,
      archiveFile,
    };
    this.writePersistedSnapshots([snapshot, ...this.readPersistedSnapshots()]);
    logger.info(`[BACKUP] Full backup created: ${snapId}`, { sha256, size: snapshot.size, tableCount, recordsCount, filesCount: held.files });
    return snapshot;
  }

  /** Removes snapshots older than the retention shown for them, but never the newest full one. */
  private static removeExpiredSnapshots(now: Date): void {
    const snapshots = this.readPersistedSnapshots();
    const newestFull = snapshots.find((s) => s.archiveFile?.endsWith(FULL_ARCHIVE_ENDING));
    const expired = snapshots.filter((s) => {
      const made = Date.parse(s.timestamp.replace(' UTC', 'Z').replace(' ', 'T'));
      return s !== newestFull && now.getTime() - made > retentionDays(s.type) * 24 * 60 * 60 * 1000;
    });
    if (expired.length === 0) return;
    for (const snapshot of expired) {
      for (const file of [snapshot.archiveFile, snapshot.manifestFile]) {
        if (file) fs.rmSync(path.join(this.backupsDir, path.basename(file)), { force: true });
      }
    }
    this.writePersistedSnapshots(snapshots.filter((s) => !expired.includes(s)));
    logger.info('[BACKUP] Expired snapshots removed', { snapshots: expired.map((s) => s.id) });
  }

  /**
   * Reads a whole snapshot back and checks every record count and file.
   * With RESTORE_TEST_DATABASE_URL set to an empty database, it also builds the database there, counts it and clears it again.
   */
  public static async performTestRestoreDrill(snapshotId?: string): Promise<{
    success: boolean;
    snapshotId: string;
    verifiedTables: string[];
    recordsVerified: number;
    filesVerified: number;
    integrityChecksum: string;
    durationMs: number;
    auditStatus: string;
    checksumMatched: boolean;
    databaseRebuilt: boolean;
  }> {
    const startTime = Date.now();
    this.ensureDirectories();
    const snapshots = this.readPersistedSnapshots();
    const target = snapshotId
      ? snapshots.find((s) => s.id === snapshotId)
      : snapshots.find((s) => s.archiveFile?.endsWith(FULL_ARCHIVE_ENDING)) || (await this.performBackup('Pre-Deployment Manual'));
    if (!target) throw new Error(`Snapshot ${snapshotId} was not found.`);

    let held: ArchiveSummary = { tables: {}, files: 0, fileBytes: 0 };
    let checksum = '';
    let databaseRebuilt = false;
    let problem: string | null = null;
    try {
      if (!target.archiveFile?.endsWith(FULL_ARCHIVE_ENDING)) {
        throw new Error('This older snapshot holds only some of the tables and cannot restore the site. Create a new one.');
      }
      const archivePath = path.join(this.backupsDir, path.basename(target.archiveFile));
      if (!fs.existsSync(archivePath)) throw new Error(`Backup file missing: ${target.archiveFile}`);
      checksum = await fileSha256(archivePath);
      if (checksum !== target.sha256) throw new Error('The backup file has changed since it was made.');
      held = await verifyArchive(archivePath);
      const testDatabase = process.env.RESTORE_TEST_DATABASE_URL;
      if (testDatabase) {
        await restoreDatabase(archivePath, testDatabase, { removeAfterwards: true });
        databaseRebuilt = true;
      }
    } catch (err: any) {
      problem = sanitizeDbErrorMessage(err?.message || 'Restore test failed');
    }

    const recordsVerified = Object.values(held.tables).reduce((sum, n) => sum + n, 0);
    const read = `${recordsVerified} records in ${Object.keys(held.tables).length} tables and ${held.files} files`;
    const auditStatus = problem
      ? `FAIL (${problem})`
      : databaseRebuilt
        ? `PASS (${read}; database rebuilt in the test database and counted)`
        : `PASS (${read} read back; rebuilding a database was not tested)`;
    logger.info(`[BACKUP DRILL] ${target.id}: ${auditStatus}`);

    return {
      success: !problem,
      snapshotId: target.id,
      verifiedTables: Object.keys(held.tables),
      recordsVerified,
      filesVerified: held.files,
      integrityChecksum: checksum,
      durationMs: Math.max(1, Date.now() - startTime),
      checksumMatched: !problem,
      auditStatus,
      databaseRebuilt,
    };
  }

  /**
   * Builds a live firm portability export payload directly from MySQL via Prisma.
   */
  public static async generateLivePortabilityExport() {
    const [counts, clients, matters, invoices, trustLedgers] = await Promise.all([
      this.collectLiveDatabaseCounts(),
      prisma.client.findMany({
        select: { id: true, clientNumber: true, name: true, email: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.matter.findMany({
        select: { id: true, matterNumber: true, title: true, practiceAreaId: true, status: true, clientId: true, openDate: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.invoice.findMany({
        select: { id: true, invoiceNumber: true, clientId: true, matterId: true, totalAmount: true, paidAmount: true, balanceDue: true, status: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.trustSubLedger.findMany({
        select: { id: true, ledgerCode: true, clientId: true, matterId: true, balance: true, lastAuditDate: true },
      }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      standard: 'Utah RPC 1.6 & 1.15 Firm Data Portability',
      tableCounts: counts,
      clients,
      matters,
      invoices,
      trustLedgers,
    };
  }

  public static getSnapshots(): ResticSnapshot[] {
    return this.readPersistedSnapshots();
  }

  public static async getStatus(): Promise<BackupDaemonStatus> {
    const now = new Date();
    const nextRun = new Date();
    nextRun.setUTCHours(2, 0, 0, 0);
    if (nextRun <= now) {
      nextRun.setUTCDate(nextRun.getUTCDate() + 1);
    }

    const snapshots = this.readPersistedSnapshots();
    const liveRecordCounts = await this.collectLiveDatabaseCounts();

    return {
      active: true,
      engine: 'Live Database & Vault Snapshot Engine (AES-256-GCM Manifest + SHA-256 Verification)',
      repository: this.repositoryPath,
      encryptionStandard: 'AES-256-GCM / SHA-256 Manifest Verification',
      schedule: 'Daily at 02:00 UTC (Cron: 0 2 * * *)',
      nextScheduledRun: nextRun.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
      lastSnapshot: snapshots[0] || null,
      rpoHours: 24,
      rtoMinutes: 18,
      totalSnapshots: snapshots.length,
      liveRecordCounts,
    };
  }
}
