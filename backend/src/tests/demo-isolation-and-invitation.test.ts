/**
 * LEGALPRO — DEMO ACCOUNT ISOLATION & SINGLE-USE SUPER ADMIN INVITATION TEST SUITE (ISOLATED)
 *
 * Uses mocked Prisma & in-memory transaction simulation. Zero writes to Railway MySQL.
 */

import assert from 'assert';
import crypto from 'crypto';
import { prisma } from '../config/database.js';
import { config } from '../config/env.js';
import { blockDemoFirmDataAccess } from '../middleware/auth.js';
import { InvitationService } from '../modules/auth/invitation.service.js';
import { PasswordService } from '../modules/auth/password.service.js';
import { authRouter, invitationRateLimiter } from '../modules/auth/auth.routes.js';
import { documentRouter } from '../modules/documents/document.routes.js';
import { trustRouter } from '../modules/trust/trust.routes.js';
import { ledgerRouter } from '../modules/ledger/ledger.routes.js';
import { reconciliationRouter } from '../modules/reconciliation/reconciliation.routes.js';
import { billingRouter } from '../modules/billing/billing.routes.js';
import { timeRouter } from '../modules/time/time.routes.js';
import { expenseRouter } from '../modules/expenses/expense.routes.js';
import { backupRouter } from '../modules/backup/backup.routes.js';
import { brandingRouter } from '../modules/settings/branding.routes.js';
import { intakeRouter } from '../modules/intakes/intake.routes.js';
import { communicationRouter } from '../modules/communications/communication.routes.js';
import { reportRouter } from '../modules/reports/report.routes.js';
import { piRouter } from '../modules/personal-injury/pi.routes.js';

function runMiddleware(mw: any, req: any): Promise<{ ok: boolean; err?: any }> {
  return new Promise((resolve) => {
    mw(req, {} as any, (err?: any) => resolve({ ok: !err, err }));
  });
}

async function runTests() {
  console.log('================================================================');
  console.log('DEMO ISOLATION & SINGLE-USE SUPER ADMIN INVITATION TESTS');
  console.log('================================================================\n');

  // ------------------------------------------------------------------
  // 1. DEMO ACCOUNT SECURITY: All Domain Routers Protected
  // ------------------------------------------------------------------
  {
    const routersToVerify: Array<[string, any]> = [
      ['documentRouter', documentRouter],
      ['trustRouter', trustRouter],
      ['ledgerRouter', ledgerRouter],
      ['reconciliationRouter', reconciliationRouter],
      ['billingRouter', billingRouter],
      ['timeRouter', timeRouter],
      ['expenseRouter', expenseRouter],
      ['backupRouter', backupRouter],
      ['brandingRouter', brandingRouter],
      ['intakeRouter', intakeRouter],
      ['communicationRouter', communicationRouter],
      ['reportRouter', reportRouter],
      ['piRouter', piRouter],
    ];

    for (const [name, router] of routersToVerify) {
      const hasGuard = (router as any).stack.some((layer: any) => layer.handle === blockDemoFirmDataAccess);
      assert.strictEqual(hasGuard, true, `${name} must mount blockDemoFirmDataAccess`);
    }

    const demoUserReq: any = {
      params: { id: 'real-prod-id-123' },
      user: { id: 'demo-1', email: 'demo.attorney@hb-legal.test', role: 'attorney', isDemoAccount: true },
    };
    const staffUserReq: any = {
      params: { id: 'real-prod-id-123' },
      user: { id: 'usr-4', email: 't.bludworth@utahslawyers.com', role: 'attorney', isDemoAccount: false },
    };

    const origDemoMode = config.demoMode;
    try {
      (config as any).demoMode = false;
      const blocked = await runMiddleware(blockDemoFirmDataAccess, demoUserReq);
      assert.strictEqual(blocked.ok, false);
      assert.strictEqual(blocked.err?.code, 'DEMO_PRODUCTION_ACCESS_DENIED');

      const staffAllowed = await runMiddleware(blockDemoFirmDataAccess, staffUserReq);
      assert.strictEqual(staffAllowed.ok, true);

      (config as any).demoMode = true;
      const demoModeAllowed = await runMiddleware(blockDemoFirmDataAccess, demoUserReq);
      assert.strictEqual(demoModeAllowed.ok, true, 'Legitimate DEMO_MODE=true environment must allow demo user');
    } finally {
      (config as any).demoMode = origDemoMode;
    }

    console.log('1. Demo Account Router Coverage, Direct-ID Blocking & DEMO_MODE Separation PASSED.');
  }

  // ------------------------------------------------------------------
  // 2. INVITATION SECURITY: Lifecycle, Hashing, Concurrency & Audit Logs
  // ------------------------------------------------------------------
  {
    const origUserFindUnique = prisma.user.findUnique;
    const origUserUpdate = prisma.user.update;
    const origAuditCreate = prisma.auditLog.create;
    const origTx = (prisma as any).$transaction;
    const origStaffInv = (prisma as any).staffInvitation;

    const usersById: Record<string, any> = {
      'usr-super-1': {
        id: 'usr-super-1',
        userCode: 'USR-001',
        name: 'Dusten L. Heugly',
        email: 'dusten@utahslawyers.com',
        role: 'super_admin',
        status: 'Active',
        passwordHash: 'old_hash',
        tokenVersion: 1,
      },
      'usr-att-1': {
        id: 'usr-att-1',
        userCode: 'USR-004',
        name: 'Thomas Bludworth',
        email: 't.bludworth@utahslawyers.com',
        role: 'attorney',
        status: 'Active',
        passwordHash: 'att_hash',
        tokenVersion: 1,
      },
    };

    const invitations: any[] = [];
    const auditLogs: any[] = [];
    let invSeq = 1;

    const mockStaffInvDelegate = {
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const inv of invitations) {
          const matchesId = !where.id || inv.id === where.id;
          const matchesUser = !where.userId || inv.userId === where.userId;
          const matchesStatus = !where.status || inv.status === where.status;
          const matchesUsed = where.usedAt === undefined || inv.usedAt === where.usedAt;
          const matchesRevoked = where.revokedAt === undefined || inv.revokedAt === where.revokedAt;
          const matchesExpiry = !where.expiresAt?.gt || new Date(inv.expiresAt) > where.expiresAt.gt;
          if (matchesId && matchesUser && matchesStatus && matchesUsed && matchesRevoked && matchesExpiry) {
            Object.assign(inv, data);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }: any) => {
        const row = { id: `inv-${invSeq++}`, createdAt: new Date(), usedAt: null, revokedAt: null, ...data };
        invitations.push(row);
        return row;
      },
      findUnique: async ({ where, include }: any) => {
        const found = invitations.find(
          (i) => (where.id && i.id === where.id) || (where.tokenHash && i.tokenHash === where.tokenHash)
        );
        if (!found) return null;
        return include?.user ? { ...found, user: usersById[found.userId] } : { ...found };
      },
      update: async ({ where, data }: any) => {
        const idx = invitations.findIndex((i) => i.id === where.id);
        Object.assign(invitations[idx], data);
        return invitations[idx];
      },
      findMany: async ({ where, orderBy, take, select }: any) => {
        let filtered = invitations.filter((i) => !where?.userId || i.userId === where.userId);
        if (orderBy?.createdAt === 'desc') {
          filtered = [...filtered].reverse();
        }
        if (typeof take === 'number') {
          filtered = filtered.slice(0, take);
        }
        return filtered.map((row) => {
          if (!select) return { ...row };
          const projected: any = {};
          for (const key of Object.keys(select)) {
            if (select[key]) projected[key] = row[key];
          }
          return projected;
        });
      },
    };

    try {
      (prisma.user as any).findUnique = async ({ where }: any) => usersById[where.id] || null;
      (prisma.user as any).update = async ({ where, data }: any) => {
        const u = usersById[where.id];
        if (data.passwordHash) u.passwordHash = data.passwordHash;
        if (data.tokenVersion?.increment) u.tokenVersion += data.tokenVersion.increment;
        return u;
      };
      (prisma.auditLog as any).create = async ({ data }: any) => {
        auditLogs.push(data);
        return data;
      };
      (prisma as any).staffInvitation = mockStaffInvDelegate;
      (prisma as any).$transaction = async (fn: any) =>
        fn({
          staffInvitation: mockStaffInvDelegate,
          user: prisma.user,
        });

      // 2a. Unauthorized user cannot create invitation
      let unauthErr: any = null;
      try {
        await InvitationService.createInvitation('usr-super-1', { id: 'usr-att-1', role: 'attorney' }, {});
      } catch (e) {
        unauthErr = e;
      }
      assert.strictEqual(unauthErr?.code, 'INSUFFICIENT_ROLE');

      // 2b. Super Admin creates invitation, email failure does NOT mark delivered, raw token not in response/DB/audit
      let capturedAcceptUrl = '';
      const resOk = await InvitationService.createInvitation(
        'usr-super-1',
        { id: 'usr-super-1', role: 'super_admin' },
        {},
        {
          emailSender: async (payload) => {
            capturedAcceptUrl = payload.acceptUrl;
          },
        }
      );
      assert.strictEqual(resOk.emailDeliveryStatus, 'DELIVERED');
      assert.strictEqual((resOk as any).rawToken, undefined, 'Raw token must not be returned in ordinary API result');
      const rawToken1 = new URL(capturedAcceptUrl).searchParams.get('token')!;
      assert.ok(/^[a-f0-9]{64}$/.test(rawToken1), 'Token must be 64-char crypto hex');
      assert.notStrictEqual(invitations[0].tokenHash, rawToken1, 'Only SHA-256 hash may be stored in DB');
      assert.strictEqual(Object.keys(usersById).length, 2, 'No duplicate user created');
      assert.strictEqual(JSON.stringify(auditLogs).includes(rawToken1), false, 'Raw token must never appear in audit logs');

      // Email failure check
      let failedUrl = '';
      const resFail = await InvitationService.createInvitation(
        'usr-super-1',
        { id: 'usr-super-1', role: 'super_admin' },
        {},
        {
          emailSender: async (payload) => {
            failedUrl = payload.acceptUrl;
            throw new Error('SMTP down');
          },
        }
      );
      assert.strictEqual(resFail.emailDeliveryStatus, 'FAILED', 'Failed email must not be marked delivered');
      assert.strictEqual(invitations[0].status, 'Revoked', 'Prior pending invitation must be superseded');

      // 2c. Valid invitation accepted & concurrent acceptance cannot both succeed
      const rawToken2 = new URL(failedUrl).searchParams.get('token')!;
      const valRes = await InvitationService.validateInvitation(rawToken2);
      assert.strictEqual(valRes.valid, true);

      const newPass = 'DustenSuperAdmin#2026';
      const [r1, r2] = await Promise.allSettled([
        InvitationService.acceptInvitation(rawToken2, newPass, {}),
        InvitationService.acceptInvitation(rawToken2, newPass, {}),
      ]);
      const fulfilledCount = [r1, r2].filter((r) => r.status === 'fulfilled').length;
      const rejectedCount = [r1, r2].filter((r) => r.status === 'rejected').length;
      assert.strictEqual(fulfilledCount, 1, 'Exactly one concurrent acceptance may succeed');
      assert.strictEqual(rejectedCount, 1, 'Second concurrent acceptance must be rejected');

      assert.strictEqual(await PasswordService.verify(newPass, usersById['usr-super-1'].passwordHash), true);
      assert.strictEqual(usersById['usr-super-1'].tokenVersion, 2, 'tokenVersion must increment to invalidate old sessions');

      // 2d. Reused token rejected
      const reuseVal = await InvitationService.validateInvitation(rawToken2);
      assert.deepStrictEqual(reuseVal, { valid: false, reason: 'USED' });
      await assert.rejects(() => InvitationService.acceptInvitation(rawToken2, newPass, {}), (e: any) => e.code === 'INVITATION_USED');

      // 2e. Used invitation cannot be revoked
      await assert.rejects(
        () => InvitationService.revokeInvitation(invitations[1].id, { id: 'usr-super-1', role: 'super_admin' }, {}),
        (e: any) => e.code === 'INVITATION_ALREADY_USED'
      );

      // 2f. Revoked invitation rejected
      let revUrl = '';
      const resRev = await InvitationService.createInvitation(
        'usr-super-1',
        { id: 'usr-super-1', role: 'super_admin' },
        {},
        { emailSender: async (p) => { revUrl = p.acceptUrl; } }
      );
      const rawToken3 = new URL(revUrl).searchParams.get('token')!;
      await InvitationService.revokeInvitation(resRev.invitationId, { id: 'usr-super-1', role: 'super_admin' }, {});
      assert.deepStrictEqual(await InvitationService.validateInvitation(rawToken3), { valid: false, reason: 'REVOKED' });
      await assert.rejects(() => InvitationService.acceptInvitation(rawToken3, newPass, {}), (e: any) => e.code === 'INVITATION_REVOKED');

      // 2g. Expired invitation rejected
      const rawExp = crypto.randomBytes(32).toString('hex');
      invitations.push({
        id: 'inv-exp',
        userId: 'usr-super-1',
        email: 'dusten@utahslawyers.com',
        tokenHash: InvitationService.hashToken(rawExp),
        status: 'Pending',
        expiresAt: new Date(Date.now() - 60_000),
        createdByUserId: 'usr-super-1',
        createdAt: new Date(Date.now() - 120_000),
        usedAt: null,
        revokedAt: null,
      });
      assert.deepStrictEqual(await InvitationService.validateInvitation(rawExp), { valid: false, reason: 'EXPIRED' });
      await assert.rejects(() => InvitationService.acceptInvitation(rawExp, newPass, {}), (e: any) => e.code === 'INVITATION_EXPIRED');

      // 2h. Invalid token rejected without enumeration
      assert.deepStrictEqual(await InvitationService.validateInvitation('not-a-valid-token'), { valid: false, reason: 'INVALID' });
      await assert.rejects(() => InvitationService.acceptInvitation('f'.repeat(64), newPass, {}), (e: any) => e.code === 'INVALID_INVITATION');

      // 2i. Rate limiter mounted on public invitation endpoints
      const valRoute = (authRouter as any).stack.find((l: any) => l.route?.path === '/invitations/validate' && l.route?.methods?.get);
      const accRoute = (authRouter as any).stack.find((l: any) => l.route?.path === '/invitations/accept' && l.route?.methods?.post);
      assert.ok(valRoute?.route?.stack?.some((s: any) => s.handle === invitationRateLimiter), '/invitations/validate must be rate-limited');
      assert.ok(accRoute?.route?.stack?.some((s: any) => s.handle === invitationRateLimiter), '/invitations/accept must be rate-limited');

      // 2j. Audit logs created
      const actions = auditLogs.map((a) => a.action);
      assert.ok(actions.includes('USER_INVITATION_CREATED'));
      assert.ok(actions.includes('USER_INVITATION_ACCEPTED'));
      assert.ok(actions.includes('USER_INVITATION_REVOKED'));

      // 2k. listUserInvitations enforces super_admin, normalizes Expired, and never leaks tokenHash
      await assert.rejects(
        () => InvitationService.listUserInvitations('usr-super-1', { id: 'usr-att-1', role: 'attorney' }),
        (e: any) => e.code === 'INSUFFICIENT_ROLE'
      );
      const listRes = await InvitationService.listUserInvitations('usr-super-1', { id: 'usr-super-1', role: 'super_admin' });
      assert.ok(listRes.invitations.length >= 4);
      const expRow = listRes.invitations.find((r) => r.id === 'inv-exp');
      assert.strictEqual(expRow?.status, 'Expired', 'Expired pending invitation must normalize to Expired on read');
      assert.strictEqual('tokenHash' in (listRes.invitations[0] as any), false, 'tokenHash must never be exposed in invitation list');

      console.log('2. Single-Use Super Admin Invitation Security, Concurrency, Revocation & Rate-Limit PASSED.');
    } finally {
      (prisma.user as any).findUnique = origUserFindUnique;
      (prisma.user as any).update = origUserUpdate;
      (prisma.auditLog as any).create = origAuditCreate;
      (prisma as any).$transaction = origTx;
      (prisma as any).staffInvitation = origStaffInv;
    }
  }

  console.log('\n✓ ALL DEMO ISOLATION & SINGLE-USE INVITATION TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
