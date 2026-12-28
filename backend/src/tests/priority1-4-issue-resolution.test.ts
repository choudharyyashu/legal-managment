/**
 * Priority 2, 3 & 4 Regression Verification Suite
 * Tests:
 * - Priority 2: Trust Three-Way Reconciliation live status (bank, ledger and client balances agree) & server-side clearance persistence
 * - Priority 3: Role permission management (Role.id lookup, permission validation, Super Admin enforcement, MySQL persistence)
 * - Priority 4: Cross-role API/middleware RBAC isolation (403 enforcement for non-super_admin & restricted roles)
 */
import assert from 'node:assert/strict';
import { prisma } from '../config/database.js';
import { ensureBaselineRecords, ensureTrustDeposit } from './test-fixtures.js';
import { UserService } from '../modules/users/user.service.js';
import { ReconciliationService } from '../modules/reconciliation/reconciliation.service.js';
import { requireRole, requirePermission, requireAnyPermission } from '../middleware/auth.js';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
    throw err;
  }
}

function runMiddleware(mw: any, user: any): Promise<any> {
  return new Promise((resolve) => {
    const req: any = { user };
    const res: any = {};
    mw(req, res, (err?: any) => resolve(err || null));
  });
}

async function run() {
  console.log('\n=== PRIORITY 2, 3 & 4 REGRESSION VERIFICATION ===');

  await ensureBaselineRecords();
  await ensureTrustDeposit(16000, '2026-12');
  const superAdmin = await prisma.user.findFirst({ where: { role: 'super_admin', status: 'Active' } });
  assert.ok(superAdmin, 'Expected active super_admin user in DB');

  // -------------------------------------------------------------------------
  // PRIORITY 3: Role Permission Management (Real MySQL + Safe Restore)
  // -------------------------------------------------------------------------
  await test('P3.1: getRolesWithPermissions returns canonical Role.id keys', async () => {
    const matrix = await UserService.getRolesWithPermissions();
    for (const key of ['super_admin', 'attorney', 'paralegal', 'billing', 'supervisor']) {
      assert.ok(Array.isArray(matrix[key]), `Expected role key '${key}' in matrix`);
    }
    assert.equal(matrix['Attorney'], undefined, 'Display label Role.name must not be used as key');
  });

  await test('P3.2: Non-super_admin caller cannot update role permissions (403 INSUFFICIENT_ROLE)', async () => {
    await assert.rejects(
      () =>
        UserService.updateRolePermissions('paralegal', ['matters:view'], {
          userId: 'non-admin',
          userRole: 'attorney',
        }),
      (err: any) => err.statusCode === 403 && err.code === 'INSUFFICIENT_ROLE'
    );
  });

  await test('P3.3: Super Admin cannot modify super_admin role (403 SUPER_ADMIN_IMMUTABLE)', async () => {
    await assert.rejects(
      () =>
        UserService.updateRolePermissions('super_admin', ['matters:view'], {
          userId: superAdmin.id,
          userRole: 'super_admin',
        }),
      (err: any) => err.statusCode === 403 && err.code === 'SUPER_ADMIN_IMMUTABLE'
    );
  });

  await test('P3.4: Invalid role ID returns 404 ROLE_NOT_FOUND', async () => {
    await assert.rejects(
      () =>
        UserService.updateRolePermissions('nonexistent_role', ['matters:view'], {
          userId: superAdmin.id,
          userRole: 'super_admin',
        }),
      (err: any) => err.statusCode === 404 && err.code === 'ROLE_NOT_FOUND'
    );
  });

  await test('P3.5: Invalid permission key returns 422 INVALID_PERMISSION_KEY', async () => {
    await assert.rejects(
      () =>
        UserService.updateRolePermissions('paralegal', ['matters:view', 'fake:root_bypass'], {
          userId: superAdmin.id,
          userRole: 'super_admin',
        }),
      (err: any) => err.statusCode === 422 && err.code === 'INVALID_PERMISSION_KEY'
    );
  });

  await test('P3.6: Valid role permission update persists in MySQL and restores cleanly', async () => {
    const before = (await UserService.getRolesWithPermissions()).paralegal;
    assert.ok(before.length > 0);
    const updatedSet = Array.from(new Set([...before, 'reports:matter_view']));

    try {
      const saved = await UserService.updateRolePermissions('paralegal', updatedSet, {
        userId: superAdmin.id,
        userRole: 'super_admin',
      });
      assert.ok(saved.includes('reports:matter_view'));

      const reloaded = (await UserService.getRolesWithPermissions()).paralegal;
      assert.ok(reloaded.includes('reports:matter_view'), 'Updated permission must persist in MySQL');
    } finally {
      await UserService.updateRolePermissions('paralegal', before, {
        userId: superAdmin.id,
        userRole: 'super_admin',
      });
      await prisma.auditLog.deleteMany({
        where: { action: 'ROLE_PERMISSIONS_UPDATED', resourceId: 'paralegal' },
      });
    }
  });

  // -------------------------------------------------------------------------
  // PRIORITY 4: Cross-Role API Middleware RBAC Boundaries
  // -------------------------------------------------------------------------
  await test('P4.1: Paralegal / restricted role lacks Super Admin, Financial, Trust, Security & Integration permissions', async () => {
    const matrix = await UserService.getRolesWithPermissions();
    const paralegalUser = { id: 'dev-sim', role: 'paralegal', permissions: matrix.paralegal };

    const adminRoleErr = await runMiddleware(requireRole(['super_admin']), paralegalUser);
    assert.equal(adminRoleErr?.statusCode, 403);

    for (const perm of ['roles:manage', 'security:manage', 'integrations:manage', 'trust:view', 'cosmolex:export', 'invoices:manage']) {
      const permErr = await runMiddleware(requirePermission(perm), paralegalUser);
      assert.equal(permErr?.statusCode, 403, `Expected 403 for paralegal on ${perm}`);
    }

    const reconErr = await runMiddleware(requireAnyPermission(['trust:view', 'reports:financial_view']), paralegalUser);
    assert.equal(reconErr?.statusCode, 403);
  });

  await test('P4.2: Super Admin passes RBAC gates', async () => {
    const adminUser = { id: superAdmin.id, role: 'super_admin', permissions: [] };
    assert.equal(await runMiddleware(requireRole(['super_admin']), adminUser), null);
    assert.equal(await runMiddleware(requirePermission('roles:manage'), adminUser), null);
  });

  // -------------------------------------------------------------------------
  // PRIORITY 2: Three-Way Trust Reconciliation Baseline & Clearance Persistence
  // -------------------------------------------------------------------------
  await test('P2.1: December 2026 Three-Way Reconciliation live status balances bank, ledger and client totals', async () => {
    // The statement a bank would send: what the clients hold, without what it has not processed yet
    const open = await ReconciliationService.calculateLiveStatus({ reconciliationMonth: '2026-12', bankStatementBalance: 0 });
    const held = open.clientSubledgersTotalBalance;
    const status = await ReconciliationService.calculateLiveStatus({
      reconciliationMonth: '2026-12',
      bankStatementBalance: held - open.depositsInTransit + open.outstandingChecks,
    });
    assert.ok(held > 0, 'Expected client money in trust');
    assert.equal(status.adjustedBankBalance, held);
    assert.equal(status.glTrustLiabilityBalance, held);
    assert.equal(status.glTrustBankBalance, held);
    assert.equal(status.clientSubledgersTotalBalance, held);
    assert.equal(status.reconciliationVariance, 0);
    assert.equal(status.glDataAvailable, true);
    assert.equal(status.isBalanced, true);
  });

  await test('P2.2: Reconciliation clearance state persists in MySQL audit_logs and cleans up test key', async () => {
    const tx = await prisma.trustTransaction.findFirst({ select: { id: true } });
    assert.ok(tx, 'Expected existing trust transaction in DB');

    const testMonth = '2099-01';
    try {
      await ReconciliationService.setClearanceState(
        { reconciliationMonth: testMonth, transactionId: tx.id, cleared: true },
        { userId: superAdmin.id, userRole: 'super_admin' }
      );
      const state = await ReconciliationService.getClearanceState(testMonth);
      assert.equal(state[tx.id], true);
    } finally {
      await prisma.auditLog.deleteMany({
        where: {
          action: 'TRUST_RECON_ITEM_CLEARANCE',
          resourceType: 'TRUST_RECONCILIATION',
          resourceId: `${testMonth}:${tx.id}`,
        },
      });
    }
  });

  console.log(`\nALL PRIORITY 2-4 TESTS PASSED (${passed}/${passed})`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
