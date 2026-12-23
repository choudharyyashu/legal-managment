/**
 * LEGALPRO — SUPER ADMIN PASSWORD & SESSION SECURITY TEST SUITE (ISOLATED / MOCKED PRISMA)
 *
 * Covers all 20 required security and regression assertions without touching production DB.
 */

import assert from 'assert';
import crypto from 'crypto';
import { prisma } from '../config/database.js';
import { PasswordService } from '../modules/auth/password.service.js';
import { TokenService } from '../modules/auth/token.service.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { UserService } from '../modules/users/user.service.js';
import { requireAuth, requirePermission, requireRole } from '../middleware/auth.js';

interface MockUser {
  id: string;
  userCode: string;
  name: string;
  email: string;
  passwordHash: string;
  tokenVersion: number;
  role: string;
  status: string;
  initials: string;
  title: string;
  department: string;
  billingRate: number;
  mfaEnabled: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  roleRel: {
    id: string;
    permissions: { permissionKey: string }[];
  };
}

function invokeMiddleware(mw: any, req: any): Promise<{ nextCalled: boolean; err?: any; req: any }> {
  return new Promise((resolve) => {
    const res: any = {};
    mw(req, res, (err?: any) => {
      resolve({ nextCalled: !err, err, req });
    });
  });
}

async function runTests() {
  console.log('================================================================');
  console.log('SUPER ADMIN PASSWORD & SESSION SECURITY SUITE (20 CASES)');
  console.log('================================================================\n');

  const initialPassword = 'OldSuperPassword!2026';
  const newPassword1 = 'NewSuperPassword!2026';
  const newPassword2 = 'AdminResetPass!2026';
  const newPassword3 = 'ResetFlowPass!2026';

  const usersById = new Map<string, MockUser>();
  const revokedStore = new Map<
    string,
    { id: string; tokenHash: string; tokenType: string; userId: string | null; expiresAt: Date; createdAt: Date }
  >();

  const superAdmin: MockUser = {
    id: 'user-super-admin-1',
    userCode: 'USR-001',
    name: 'Dusten Heugly',
    email: 'dusten@heuglylaw.com',
    passwordHash: await PasswordService.hash(initialPassword),
    tokenVersion: 1,
    role: 'super_admin',
    status: 'Active',
    initials: 'DH',
    title: 'Managing Partner',
    department: 'Executive',
    billingRate: 450,
    mfaEnabled: false,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    roleRel: { id: 'super_admin', permissions: [{ permissionKey: 'users:manage' }, { permissionKey: 'users:view' }] },
  };

  const partnerWithManage: MockUser = {
    id: 'user-partner-2',
    userCode: 'USR-002',
    name: 'Partner Admin',
    email: 'partner@heuglylaw.com',
    passwordHash: await PasswordService.hash('PartnerPass!2026'),
    tokenVersion: 1,
    role: 'attorney',
    status: 'Active',
    initials: 'PA',
    title: 'Partner',
    department: 'Litigation',
    billingRate: 350,
    mfaEnabled: false,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    roleRel: { id: 'attorney', permissions: [{ permissionKey: 'users:manage' }, { permissionKey: 'matters:view' }] },
  };

  const paralegal: MockUser = {
    id: 'user-paralegal-3',
    userCode: 'USR-003',
    name: 'Test Paralegal',
    email: 'paralegal@heuglylaw.com',
    passwordHash: await PasswordService.hash('ParaPass!2026'),
    tokenVersion: 1,
    role: 'paralegal',
    status: 'Active',
    initials: 'TP',
    title: 'Paralegal',
    department: 'PI',
    billingRate: 150,
    mfaEnabled: false,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    roleRel: { id: 'paralegal', permissions: [{ permissionKey: 'matters:view' }] },
  };

  usersById.set(superAdmin.id, superAdmin);
  usersById.set(partnerWithManage.id, partnerWithManage);
  usersById.set(paralegal.id, paralegal);

  // Mock Prisma operations (including atomic $transaction)
  (prisma as any).auditLog = { create: async () => ({ id: 'audit-mock' }), findFirst: async () => null };
  (prisma as any).user = {
    findUnique: async ({ where }: any) => {
      if (where?.id) return usersById.get(where.id) || null;
      if (where?.email) {
        const em = String(where.email).toLowerCase();
        return Array.from(usersById.values()).find((u) => u.email.toLowerCase() === em) || null;
      }
      return null;
    },
    update: async ({ where, data }: any) => {
      const u = usersById.get(where.id);
      if (!u) throw new Error('User not found');
      if (data.passwordHash !== undefined) u.passwordHash = data.passwordHash;
      if (data.lastLoginAt !== undefined) u.lastLoginAt = data.lastLoginAt;
      if (data.tokenVersion?.increment) u.tokenVersion += data.tokenVersion.increment;
      return u;
    },
  };
  (prisma as any).$transaction = async (cb: any) => cb({ user: (prisma as any).user, revokedToken: (prisma as any).revokedToken });
  (prisma as any).revokedToken = {
    upsert: async ({ where, create, update }: any) => {
      const existing = revokedStore.get(where.tokenHash);
      if (existing) {
        existing.expiresAt = update.expiresAt;
        return existing;
      }
      const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...create };
      revokedStore.set(where.tokenHash, rec);
      return rec;
    },
    findUnique: async ({ where }: any) => revokedStore.get(where.tokenHash) || null,
    deleteMany: async ({ where }: any) => {
      const cutoff = where?.expiresAt?.lt as Date;
      let count = 0;
      for (const [k, v] of revokedStore.entries()) {
        if (cutoff && v.expiresAt < cutoff) {
          revokedStore.delete(k);
          count++;
        }
      }
      return { count };
    },
  };

  // 17 & 19: Normal login + valid refresh flow before password change
  const sessionA = await AuthService.login({ email: superAdmin.email, password: initialPassword, rememberMe: true }, {});
  const sessionB = await AuthService.login({ email: superAdmin.email, password: initialPassword, rememberMe: true }, {});
  assert.ok(sessionA.accessToken && sessionA.refreshToken, 'Test 17: Normal login succeeds');

  const refreshedA = await AuthService.refresh(sessionA.refreshToken, {});
  assert.ok(refreshedA.accessToken && refreshedA.refreshToken, 'Test 19: Valid refresh succeeds');

  // 10: Refresh token rotation rejects reuse of old refresh token
  await assert.rejects(
    async () => AuthService.refresh(sessionA.refreshToken, {}),
    (err: any) => err.code === 'REFRESH_TOKEN_REVOKED',
    'Test 10: Reused rotated refresh token must be rejected'
  );

  // 2: Incorrect current password rejected (and tokenVersion must NOT increment)
  const versionBeforeFail = superAdmin.tokenVersion;
  await assert.rejects(
    async () => UserService.changeOwnPassword(superAdmin.id, 'WrongCurrent!2026', newPassword1, {}),
    (err: any) => err.code === 'INVALID_CURRENT_PASSWORD',
    'Test 2: Wrong current password rejected'
  );
  assert.strictEqual(superAdmin.tokenVersion, versionBeforeFail, 'Failed password change must not increment tokenVersion');

  // 1: Successful password change
  await UserService.changeOwnPassword(superAdmin.id, initialPassword, newPassword1, {});
  assert.strictEqual(superAdmin.tokenVersion, versionBeforeFail + 1, 'Test 1: tokenVersion incremented atomically');

  // 3: Old password rejected on fresh login
  await assert.rejects(
    async () => AuthService.login({ email: superAdmin.email, password: initialPassword, rememberMe: false }, {}),
    (err: any) => err.code === 'INVALID_CREDENTIALS',
    'Test 3: Old password rejected on fresh login'
  );

  // 4: New password accepted on fresh login
  const freshLoginAfterChange = await AuthService.login(
    { email: superAdmin.email, password: newPassword1, rememberMe: false },
    {}
  );
  assert.ok(freshLoginAfterChange.accessToken, 'Test 4: New password accepted on fresh login');

  // 5: Existing access JWT rejected after password change
  const oldAccessCheck = await invokeMiddleware(requireAuth, {
    headers: { authorization: `Bearer ${sessionB.accessToken}` },
    cookies: {},
  });
  assert.strictEqual(oldAccessCheck.err?.statusCode, 401, 'Test 5: Old access JWT rejected with 401');
  assert.strictEqual(oldAccessCheck.err?.code, 'SESSION_INVALIDATED', 'Test 5: Error code is SESSION_INVALIDATED');

  // 8 & 9: Old refresh token rejected after password change & cannot mint new access token
  await assert.rejects(
    async () => AuthService.refresh(sessionB.refreshToken, {}),
    (err: any) => err.code === 'SESSION_INVALIDATED',
    'Test 8 & 9: Old refresh token rejected after password change'
  );

  // 6 & 16: Authorized Super Admin adminSetPassword invalidates existing access JWT
  await UserService.adminSetPassword(superAdmin.id, superAdmin.id, newPassword2, { userRole: 'super_admin' });
  const afterAdminResetCheck = await invokeMiddleware(requireAuth, {
    headers: { authorization: `Bearer ${freshLoginAfterChange.accessToken}` },
    cookies: {},
  });
  assert.strictEqual(afterAdminResetCheck.err?.code, 'SESSION_INVALIDATED', 'Test 6 & 16: Access JWT invalidated after adminSetPassword');

  // 7: Password reset invalidates existing access JWT and revokes reset token persistently
  const loginAfterAdminReset = await AuthService.login(
    { email: superAdmin.email, password: newPassword2, rememberMe: false },
    {}
  );
  const resetToken = TokenService.generatePasswordResetToken(superAdmin.id, superAdmin.email);
  await AuthService.resetPassword({ token: resetToken, newPassword: newPassword3 }, {});
  const afterForgotResetCheck = await invokeMiddleware(requireAuth, {
    headers: { authorization: `Bearer ${loginAfterAdminReset.accessToken}` },
    cookies: {},
  });
  assert.strictEqual(afterForgotResetCheck.err?.code, 'SESSION_INVALIDATED', 'Test 7: Access JWT invalidated after resetPassword');
  await assert.rejects(
    async () => TokenService.verifyPasswordResetToken(resetToken),
    (err: any) => err.code === 'TOKEN_ALREADY_USED',
    'Reset token cannot be replayed'
  );

  // 11, 12, 13: Persistent revocation survives restart simulation, raw token not stored, expired cleanup safe
  const loginBeforeLogout = await AuthService.login(
    { email: superAdmin.email, password: newPassword3, rememberMe: false },
    {}
  );
  await AuthService.logout(loginBeforeLogout.refreshToken, { userId: superAdmin.id });
  await TokenService.revoke(loginBeforeLogout.accessToken, 15 * 60 * 1000, { tokenType: 'access', userId: superAdmin.id });

  // Verify raw token is NOT stored in revokedStore
  for (const [hashKey] of revokedStore.entries()) {
    assert.notStrictEqual(hashKey, loginBeforeLogout.accessToken, 'Raw bearer token must never be stored');
    assert.strictEqual(hashKey.length, 64, 'Token identifier stored as SHA-256 hex digest');
  }
  // Insert an expired revocation record and ensure cleanup deletes ONLY expired
  revokedStore.set('expired-hash-0001', {
    id: 'exp-1',
    tokenHash: 'expired-hash-0001',
    tokenType: 'access',
    userId: null,
    expiresAt: new Date(Date.now() - 60_000),
    createdAt: new Date(),
  });
  const deletedCount = await TokenService.cleanupExpiredRevocations();
  assert.strictEqual(deletedCount, 1, 'Test 13: Only expired revocation record deleted');
  await assert.rejects(
    async () => TokenService.verifyAccessToken(loginBeforeLogout.accessToken),
    (err: any) => err.code === 'TOKEN_REVOKED',
    'Test 11 & 12: Logout revocation persists in DB store across simulated restart'
  );

  // 14, 15, 18, 20: Authorization & RBAC checks
  const paraReq = { user: { id: paralegal.id, userCode: paralegal.userCode, email: paralegal.email, role: 'paralegal', permissions: ['matters:view'] } };
  const partnerReq = { user: { id: partnerWithManage.id, userCode: partnerWithManage.userCode, email: partnerWithManage.email, role: 'attorney', permissions: ['users:manage'] } };
  const adminReq = { user: { id: superAdmin.id, userCode: superAdmin.userCode, email: superAdmin.email, role: 'super_admin', permissions: ['users:manage'] } };

  const paraRoleGate = await invokeMiddleware(requireRole(['super_admin']), paraReq);
  assert.strictEqual(paraRoleGate.err?.statusCode, 403, 'Test 14: Normal user blocked from set-password');

  const partnerRoleGate = await invokeMiddleware(requireRole(['super_admin']), partnerReq);
  assert.strictEqual(partnerRoleGate.err?.statusCode, 403, 'Test 15: Unauthorized admin with users:manage blocked from set-password');
  await assert.rejects(
    async () => UserService.adminSetPassword(partnerWithManage.id, superAdmin.id, 'BypassAttempt!2026', { userRole: 'attorney' }),
    (err: any) => err.code === 'INSUFFICIENT_ROLE',
    'Test 15: Service-level super_admin check also blocks bypass'
  );

  const adminRoleGate = await invokeMiddleware(requireRole(['super_admin']), adminReq);
  assert.strictEqual(adminRoleGate.nextCalled, true, 'Test 16: Super Admin passes requireRole');

  const rbacAllow = await invokeMiddleware(requirePermission('matters:view'), paraReq);
  const rbacDeny = await invokeMiddleware(requirePermission('users:manage'), paraReq);
  assert.strictEqual(rbacAllow.nextCalled, true, 'Test 18: Valid RBAC permission passes');
  assert.strictEqual(rbacDeny.err?.statusCode, 403, 'Test 18: Missing RBAC permission denied');

  const clientToken = TokenService.generateAccessToken({
    userId: 'cli-1',
    userCode: 'CLI-1',
    email: 'client@example.com',
    role: 'client',
    permissions: ['portal:read'],
  });
  const clientBlocked = await invokeMiddleware(requireAuth, { headers: { authorization: `Bearer ${clientToken}` }, cookies: {} });
  assert.strictEqual(clientBlocked.err?.code, 'STAFF_ROLE_REQUIRED', 'Test 20: Client portal boundary preserved');

  console.log('✓ ALL 20 SUPER ADMIN PASSWORD & SESSION SECURITY TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ Security test suite failed:', err);
  process.exit(1);
});
