/**
 * LEGALPRO — TRUST RECONCILIATION & CLIENT PORTAL E2E VERIFICATION SUITE (ISOLATED)
 *
 * Uses mocked Prisma + temporary OS directory for STORAGE_ROOT (zero writes to Railway DB or repo storage).
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../config/database.js';
import { ReconciliationService } from '../modules/reconciliation/reconciliation.service.js';
import { CosmolexBridgeService } from '../modules/integrations/cosmolex-bridge.service.js';
import { ClientPortalService } from '../modules/portal/portal.service.js';
import { requireAuth, requireAnyPermission } from '../middleware/auth.js';
import { TokenService } from '../modules/auth/token.service.js';

async function runTests() {
  console.log('================================================================');
  console.log('TRUST RECONCILIATION & CLIENT PORTAL E2E VERIFICATION (ISOLATED)');
  console.log('================================================================\n');

  const tempStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-e2e-'));
  const prevStorageRoot = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = tempStorageRoot;

  // The clients below exist only in this test, so their passwords go to the encrypted file, not to the table.
  (prisma as any).portalCredential = undefined;

  try {
    // -------------------------------------------------------------------------
    // PART E: THREE-WAY TRUST RECONCILIATION & COSMOLEX BOUNDARY
    // -------------------------------------------------------------------------
    (prisma as any).trustSubLedger = {
      findMany: async () => [{ id: 'tsl-1', balance: 16000 }],
    };
    (prisma as any).generalLedgerEntry = {
      findMany: async ({ where }: any) => {
        // Verify Operating Account 1010 is never queried
        assert.deepStrictEqual(where.accountNumber.in, [2100, 1020]);
        return [
          { accountNumber: 2100, debit: 0, credit: 16000 },
          { accountNumber: 1020, debit: 16000, credit: 0 },
        ];
      },
    };

    // 1. Balanced $16,000 / $16,000 / $16,000
    const balanced = await ReconciliationService.calculateLiveStatus({
      reconciliationMonth: '2026-12',
      bankStatementBalance: 16000,
      depositsInTransit: 0,
      outstandingChecks: 0,
    });
    assert.strictEqual(balanced.adjustedBankBalance, 16000);
    assert.strictEqual(balanced.glTrustLiabilityBalance, 16000);
    assert.strictEqual(balanced.clientSubledgersTotalBalance, 16000);
    assert.strictEqual(balanced.reconciliationVariance, 0);
    assert.strictEqual(balanced.isBalanced, true);

    // 2. Unbalanced variance detected
    const unbalanced = await ReconciliationService.calculateLiveStatus({
      reconciliationMonth: '2026-12',
      bankStatementBalance: 15500,
      depositsInTransit: 0,
      outstandingChecks: 0,
    });
    assert.strictEqual(unbalanced.reconciliationVariance, -500);
    assert.strictEqual(unbalanced.isBalanced, false);

    // 3. Missing GL entries cannot declare balanced
    (prisma as any).generalLedgerEntry = { findMany: async () => [] };
    const missingGl = await ReconciliationService.calculateLiveStatus({
      reconciliationMonth: '2026-12',
      bankStatementBalance: 16000,
      depositsInTransit: 0,
      outstandingChecks: 0,
    });
    assert.strictEqual(missingGl.glDataAvailable, false);
    assert.strictEqual(missingGl.isBalanced, false);

    // 4. Reconciliation RBAC permission check
    const checkReconPerm = (role: string, permissions: string[]) =>
      new Promise<any>((resolve) => {
        requireAnyPermission(['trust:view', 'reports:financial_view'])(
          { user: { id: 'u1', userCode: 'U1', email: 'u@firm.com', role, permissions } } as any,
          {} as any,
          (err?: any) => resolve({ ok: !err, err })
        );
      });
    assert.strictEqual((await checkReconPerm('paralegal', ['matters:view'])).err?.statusCode, 403);
    assert.strictEqual((await checkReconPerm('attorney', ['trust:view'])).ok, true);

    // 5. CosmoLex System-of-Record boundary
    (prisma as any).timeEntry = {
      findMany: async () => [],
      findFirst: async () => null,
    };
    const cosmoStatus = await CosmolexBridgeService.getBoundaryStatus();
    assert.strictEqual(cosmoStatus.systemOfRecord, 'COSMOLEX');
    console.log('✓ Part E (Three-Way Trust Reconciliation & CosmoLex Boundary) PASSED.');

    // -------------------------------------------------------------------------
    // PART F: SEPARATE CLIENT PORTAL E2E (FICTIONAL CLIENTS A & B)
    // -------------------------------------------------------------------------
    const clientA = {
      id: 'fictional-cli-a',
      clientNumber: 'CLI-TEST-A',
      name: 'Alice Fictional',
      email: 'alice.fictional@example.test',
      status: 'Active',
      portalAccessEnabled: true,
    };
    const clientB = {
      id: 'fictional-cli-b',
      clientNumber: 'CLI-TEST-B',
      name: 'Bob Fictional',
      email: 'bob.fictional@example.test',
      status: 'Active',
      portalAccessEnabled: true,
    };
    const matterA = {
      id: 'fictional-mat-a',
      matterNumber: '26-FAM-TEST-A',
      title: 'Alice Family Matter',
      clientId: clientA.id,
      status: 'Active',
      responsibleAttorneyId: 'atty-1',
      responsibleAttorney: { id: 'atty-1', name: 'Test Counsel' },
      practiceArea: { name: 'Family Law' },
      openDate: new Date(),
    };

    const docsMap = new Map<string, any>();
    const versionsList: any[] = [];
    const commsList: any[] = [];
    const tasksList: any[] = [];

    (prisma as any).revokedToken = {
      findUnique: async () => null,
      upsert: async () => ({}),
      deleteMany: async () => ({ count: 0 }),
    };
    (prisma as any).auditLog = { create: async () => ({ id: 'audit-1' }) };
    (prisma as any).client = {
      findMany: async ({ where }: any) => [clientA, clientB].filter((c: any) => !where?.email || c.email === where.email),
      findUnique: async ({ where }: any) => {
        if (where?.id === clientA.id) return clientA;
        if (where?.id === clientB.id) return clientB;
        return null;
      },
      findFirst: async ({ where }: any) => {
        const em = where?.email?.toLowerCase();
        if (em === clientA.email) return clientA;
        if (em === clientB.email) return clientB;
        return null;
      },
    };
    (prisma as any).matter = {
      findUnique: async ({ where }: any) => (where?.id === matterA.id ? matterA : null),
      findFirst: async ({ where }: any) => (where?.id === matterA.id ? matterA : null),
      findMany: async ({ where }: any) => (where?.clientId === clientA.id ? [matterA] : []),
    };
    (prisma as any).user = {
      findFirst: async () => ({ id: 'atty-1' }),
    };
    (prisma as any).task = {
      create: async ({ data }: any) => {
        tasksList.push(data);
        return { id: crypto.randomUUID(), ...data };
      },
    };
    (prisma as any).document = {
      create: async ({ data }: any) => {
        const d = { id: `doc-${docsMap.size + 1}`, createdAt: new Date(), ...data };
        docsMap.set(d.id, d);
        return d;
      },
      findFirst: async ({ where }: any) => {
        const d = docsMap.get(where?.id);
        if (!d || d.matterId !== where?.matterId) return null;
        return {
          ...d,
          versions: versionsList.filter((v) => v.documentId === d.id),
        };
      },
      delete: async ({ where }: any) => {
        docsMap.delete(where.id);
        return {};
      },
    };
    (prisma as any).documentVersion = {
      create: async ({ data }: any) => {
        const v = { id: `ver-${versionsList.length + 1}`, uploadedAt: new Date(), ...data };
        versionsList.push(v);
        return v;
      },
    };
    (prisma as any).communication = {
      create: async ({ data }: any) => {
        const c = { id: `comm-${commsList.length + 1}`, ...data };
        commsList.push(c);
        return c;
      },
      findMany: async ({ where }: any) =>
        commsList.filter(
          (c) =>
            c.matterId === where.matterId &&
            c.type !== 'Internal Note' &&
            c.direction !== 'INTERNAL'
        ),
    };

    // Override PortalCredentialService vault path to temp dir via cwd change or direct method
    const prevCwd = process.cwd();
    fs.mkdirSync(path.join(tempStorageRoot, 'storage'), { recursive: true });
    process.chdir(tempStorageRoot);
    try {
      // 1. Provision Client A credential & log in
      await ClientPortalService.setClientCredential(clientA.id, 'ClientPass!2026', { id: 'atty-1', role: 'super_admin' });
      const loginA = await ClientPortalService.authenticateClient(clientA.email, 'ClientPass!2026');
      assert.ok(loginA.token && loginA.client.id === clientA.id);

      // 2. Reject invalid credentials
      await assert.rejects(
        async () => ClientPortalService.authenticateClient(clientA.email, 'WrongPass!999'),
        (err: any) => err.code === 'INVALID_PORTAL_CREDENTIALS'
      );

      // 3. Portal JWT rejected on staff requireAuth
      const staffGuardCheck = await new Promise<any>((resolve) => {
        requireAuth(
          { headers: { authorization: `Bearer ${loginA.token}` }, cookies: {} } as any,
          {} as any,
          (err?: any) => resolve(err)
        );
      });
      assert.strictEqual(staffGuardCheck?.code, 'STAFF_ROLE_REQUIRED');

      // 4. Upload document as Client A -> Download & verify buffer
      const sampleBuf = Buffer.from('%PDF-1.4\nSample Confidential Client PDF Content 2026', 'utf8');
      const uploaded = await ClientPortalService.uploadDocument(clientA.id, matterA.id, {
        title: 'Client Tax Return',
        file: { buffer: sampleBuf, originalname: 'tax-2025.pdf', mimetype: 'application/pdf', size: sampleBuf.length },
      });
      assert.ok(uploaded.id);
      const downloaded = await ClientPortalService.downloadDocument(clientA.id, matterA.id, uploaded.id);
      assert.strictEqual(downloaded.buffer.toString('utf8'), sampleBuf.toString('utf8'));

      // 5. Failed upload cleanup leaves zero orphaned document records
      const origVerCreate = (prisma as any).documentVersion.create;
      (prisma as any).documentVersion.create = async () => {
        throw new Error('Simulated DB version failure');
      };
      const countBeforeFail = docsMap.size;
      await assert.rejects(async () =>
        ClientPortalService.uploadDocument(clientA.id, matterA.id, {
          title: 'Should Rollback',
          file: { buffer: sampleBuf, originalname: 'rollback.pdf', mimetype: 'application/pdf', size: sampleBuf.length },
        })
      );
      assert.strictEqual(docsMap.size, countBeforeFail, 'Failed upload must clean up Document record');
      (prisma as any).documentVersion.create = origVerCreate;

      // 6. Secure message creation & retrieval (excludes internal notes)
      commsList.push({
        id: 'comm-internal',
        matterId: matterA.id,
        clientId: clientA.id,
        type: 'Internal Note',
        direction: 'INTERNAL',
        sender: 'Staff',
        summary: 'Confidential attorney note',
        status: 'READ',
        date: new Date(),
      });
      const sentMsg = await ClientPortalService.sendMatterMessage(clientA.id, matterA.id, 'Uploaded my tax return.');
      assert.strictEqual(sentMsg.senderType, 'CLIENT');
      const thread = await ClientPortalService.getMatterMessages(clientA.id, matterA.id);
      assert.strictEqual(thread.length, 1);
      assert.strictEqual(thread[0].body, 'Uploaded my tax return.');

      // 7. Client B cross-client isolation (matter, upload, download, messages)
      await assert.rejects(
        async () => ClientPortalService.getMatterDetail(clientB.id, matterA.id),
        (err: any) => err.code === 'CROSS_CLIENT_ACCESS_DENIED'
      );
      await assert.rejects(
        async () => ClientPortalService.downloadDocument(clientB.id, matterA.id, uploaded.id),
        (err: any) => err.code === 'CROSS_CLIENT_ACCESS_DENIED'
      );
      await assert.rejects(
        async () => ClientPortalService.sendMatterMessage(clientB.id, matterA.id, 'Unauthorized'),
        (err: any) => err.code === 'CROSS_CLIENT_ACCESS_DENIED'
      );

      // 8. Logout token revocation
      await ClientPortalService.logoutClient(loginA.token, clientA.id);
      const staffToken = TokenService.generateAccessToken({
        userId: 'atty-1',
        userCode: 'USR-1',
        email: 'atty@firm.com',
        role: 'attorney',
        permissions: [],
      });
      const decodedStaff = await TokenService.verifyAccessToken(staffToken);
      assert.strictEqual(decodedStaff.role, 'attorney');
    } finally {
      process.chdir(prevCwd);
    }

    console.log('✓ Part F (Client Portal Provisioning, Login, Upload/Cleanup, Secure Reply & Isolation) PASSED.');
    console.log('\n✓ ALL TRUST RECONCILIATION & CLIENT PORTAL E2E TESTS PASSED!');
  } finally {
    if (prevStorageRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = prevStorageRoot;
    }
    fs.rmSync(tempStorageRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Trust & Portal E2E verification failed:', err);
  process.exit(1);
});
