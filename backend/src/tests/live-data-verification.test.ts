import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-live-verify-'));
process.env.STORAGE_ROOT = tempStorageRoot;

import { MfaService } from '../modules/auth/mfa.service.js';
import { BackupService } from '../modules/backup/backup.service.js';
import { prisma } from '../config/database.js';

async function main() {
  let passed = 0;

  // 1. Live BackupService: empty initially, computes real DB row counts + SHA-256 manifest, verifies restore drill
  {
    assert.deepStrictEqual(BackupService.getSnapshots(), [], 'Backup ledger must start empty (no hardcoded snapshots)');

    const origCounts = {
      user: (prisma.user as any).count,
      client: (prisma.client as any).count,
      matter: (prisma.matter as any).count,
      intake: (prisma.intake as any).count,
      document: (prisma.document as any).count,
      invoice: (prisma.invoice as any).count,
      trustSubLedger: (prisma.trustSubLedger as any).count,
      communication: (prisma.communication as any).count,
      task: (prisma.task as any).count,
      timeEntry: (prisma.timeEntry as any).count,
      auditLog: (prisma.auditLog as any).create,
    };

    try {
      (prisma.user as any).count = async () => 5;
      (prisma.client as any).count = async () => 12;
      (prisma.matter as any).count = async () => 18;
      (prisma.intake as any).count = async () => 4;
      (prisma.document as any).count = async () => 25;
      (prisma.invoice as any).count = async () => 9;
      (prisma.trustSubLedger as any).count = async () => 7;
      (prisma.communication as any).count = async () => 11;
      (prisma.task as any).count = async () => 19;
      (prisma.timeEntry as any).count = async () => 30;
      (prisma.auditLog as any).create = async () => ({});

      const snap = await BackupService.performBackup('Manual On-Demand');
      assert.equal(snap.recordsCount, 140, 'Backup must compute actual DB sum rather than fake 1420');
      assert.ok(/^[a-f0-9]{64}$/.test(snap.sha256), 'Backup SHA-256 must be real digest');
      assert.equal(BackupService.getSnapshots().length, 1);

      const drill = await BackupService.performTestRestoreDrill(snap.id);
      assert.equal(drill.success, true);
      assert.equal(drill.checksumMatched, true);
      assert.equal(drill.recordsVerified, 140);
      console.log('PASS: 1. BackupService uses real DB counts, disk ledger, and SHA-256 verification');
      passed++;
    } finally {
      (prisma.user as any).count = origCounts.user;
      (prisma.client as any).count = origCounts.client;
      (prisma.matter as any).count = origCounts.matter;
      (prisma.intake as any).count = origCounts.intake;
      (prisma.document as any).count = origCounts.document;
      (prisma.invoice as any).count = origCounts.invoice;
      (prisma.trustSubLedger as any).count = origCounts.trustSubLedger;
      (prisma.communication as any).count = origCounts.communication;
      (prisma.task as any).count = origCounts.task;
      (prisma.timeEntry as any).count = origCounts.timeEntry;
      (prisma.auditLog as any).create = origCounts.auditLog;
    }
  }

  // 2. Real RFC 6238 TOTP MFA verification (rejects arbitrary codes, accepts valid TOTP, persists to DB)
  {
    const users = new Map<string, any>([
      [
        'u-mfa-1',
        { id: 'u-mfa-1', name: 'Test Admin', email: 'admin@test.com', role: 'super_admin', mfaEnabled: false, mfaSecret: null },
      ],
    ]);
    const origFind = (prisma.user as any).findUnique;
    const origUpdate = (prisma.user as any).update;
    const origAudit = (prisma.auditLog as any).create;

    (prisma.user as any).findUnique = async ({ where }: any) => users.get(where.id) || null;
    (prisma.user as any).update = async ({ where, data }: any) => {
      const row = users.get(where.id);
      Object.assign(row, data);
      return row;
    };
    (prisma.auditLog as any).create = async () => ({});
    const origAuditFindMany = (prisma.auditLog as any).findMany;
    const origRevokedCreate = (prisma.revokedToken as any).create;
    const usedCodes = new Set<string>();
    (prisma.revokedToken as any).create = async ({ data }: any) => {
      if (usedCodes.has(data.tokenHash)) throw Object.assign(new Error('Duplicate'), { code: 'P2002' });
      usedCodes.add(data.tokenHash);
      return data;
    };

    try {
      const setup = await MfaService.initiateSetup('u-mfa-1');
      assert.ok(setup.secret.length >= 32, 'Secret must be generated Base32 string');
      assert.ok(setup.otpauthUrl.startsWith('otpauth://totp/'));

      // Wrong code rejected
      await assert.rejects(
        () => MfaService.verifyAndEnable('u-mfa-1', '000000'),
        (e: any) => e.code === 'INVALID_MFA_CODE'
      );

      // Valid RFC 6238 TOTP accepted
      const validCode = MfaService.computeTotp(setup.secret, Math.floor(Date.now() / 1000 / 30));
      const enabled = await MfaService.verifyAndEnable('u-mfa-1', validCode);
      assert.equal(enabled.mfaEnabled, true);
      assert.equal(users.get('u-mfa-1').mfaEnabled, true);

      const rows: string[] = [];
      (prisma.auditLog as any).create = async ({ data }: any) => rows.unshift(data.action);
      (prisma.auditLog as any).findMany = async () => rows.map((action) => ({ action }));
      await assert.rejects(() => MfaService.disable('u-mfa-1', validCode), (e: any) => e.code === 'MFA_CODE_ALREADY_USED');
      const nextCode = MfaService.computeTotp(setup.secret, Math.floor(Date.now() / 1000 / 30) + 1);
      const disabled = await MfaService.disable('u-mfa-1', nextCode);
      assert.equal(disabled.mfaEnabled, false);
      assert.equal(users.get('u-mfa-1').mfaSecret, null);

      console.log('PASS: 2. MfaService generates unique Base32 secrets, rejects arbitrary 6-digit codes, and validates RFC 6238 TOTP');
      passed++;
    } finally {
      (prisma.user as any).findUnique = origFind;
      (prisma.user as any).update = origUpdate;
      (prisma.auditLog as any).create = origAudit;
      (prisma.auditLog as any).findMany = origAuditFindMany;
      (prisma.revokedToken as any).create = origRevokedCreate;
    }
  }

  fs.rmSync(tempStorageRoot, { recursive: true, force: true });
  console.log(`\nLive Data Verification Summary: ${passed} passed, 0 failed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
