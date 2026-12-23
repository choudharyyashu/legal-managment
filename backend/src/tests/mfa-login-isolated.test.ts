/**
 * Sign-in with an authenticator app on a real database and the real HTTP API.
 * Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { startIsolated } from './isolated-harness.js';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'mfa-login-test-'));
process.env.STORAGE_ROOT = storage; // the firm's security policy is a file

async function main() {
  const { prisma, api, tokens, users, test, finish, run } = await startIsolated();
  const { AuthService } = await import('../modules/auth/auth.service.js');
  const { MfaService } = await import('../modules/auth/mfa.service.js');
  const { TokenService } = await import('../modules/auth/token.service.js');
  const bcrypt = (await import('bcryptjs')).default;

  const codeFor = (secret: string, drift = 0) => MfaService.computeTotp(secret, Math.floor(Date.now() / 30000) + drift);
  const wrongFor = (secret: string) => {
    const right = [-2, -1, 0, 1, 2].map((d) => codeFor(secret, d));
    return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !right.includes(c))!;
  };
  let count = 0;
  /** An account with a known password, with an authenticator if asked. */
  const person = async (withMfa: boolean, role = 'attorney') => {
    const password = `${randomBytes(12).toString('base64url')}Aa1!`;
    const n = ++count;
    const user = await prisma.user.create({
      data: {
        email: `mfa${n}.${run}@iso-firm.example`,
        name: `MFA ${n} ${run}`,
        initials: 'MF',
        role,
        passwordHash: await bcrypt.hash(password, 4),
        status: 'Active',
        title: role,
        department: 'Test',
        billingRate: 100,
        userCode: `MF-${n}-${run}`,
      } as any,
    });
    let secret = '';
    if (withMfa) {
      secret = (await MfaService.initiateSetup(user.id)).secret;
      await MfaService.verifyAndEnable(user.id, codeFor(secret, -1));
    }
    return { id: user.id, email: user.email, password, secret };
  };
  const signIn = async (p: { email: string; password: string }) =>
    (await AuthService.login({ email: p.email, password: p.password } as any, {})) as any;
  const refused = (code: string) => (e: any) => {
    assert.equal(e.code, code, e.message);
    return true;
  };

  await test('The password alone opens no session when the account has an authenticator', async () => {
    const p = await person(true);
    const res = await fetch(`${await baseUrl()}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: p.email, password: p.password }),
    });
    const body: any = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.mfaRequired, true);
    assert.deepEqual(Object.keys(body.data).sort(), ['mfaRequired', 'mfaToken'], 'nothing else may be handed out');
    assert.equal(res.headers.get('set-cookie'), null, 'no session cookie');
    for (const url of ['/auth/me', '/matters', '/clients']) {
      assert.equal((await api('GET', url, body.data.mfaToken)).status, 401, `${url} must refuse the sign-in token`);
    }
    assert.equal(await prisma.auditLog.count({ where: { userId: p.id, action: 'USER_LOGIN_SUCCESS' } }), 0);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: p.id } })).lastLoginAt, null);

    const token = body.data.mfaToken;
    const malformed = await api('POST', '/auth/mfa/login', null, { mfaToken: token, code: '12' });
    assert.equal(malformed.status, 422);
    const bad = await api('POST', '/auth/mfa/login', null, { mfaToken: token, code: wrongFor(p.secret) });
    assert.equal(bad.status, 400);
    assert.equal(bad.code, 'INVALID_MFA_CODE');

    const code = codeFor(p.secret);
    const good = await api('POST', '/auth/mfa/login', null, { mfaToken: token, code });
    assert.equal(good.status, 200, good.message);
    assert.equal(good.data.user.id, p.id);
    assert.equal(good.data.user.mfaSecret, undefined, 'the key never leaves the server');
    assert.equal((await api('GET', '/auth/me', good.data.accessToken)).status, 200);

    const again = await api('POST', '/auth/mfa/login', null, { mfaToken: token, code: codeFor(p.secret, 1) });
    assert.equal(again.status, 401, 'a sign-in is completed once');
    const second = await signIn(p);
    const reused = await api('POST', '/auth/mfa/login', null, { mfaToken: second.mfaToken, code });
    assert.equal(reused.code, 'MFA_CODE_ALREADY_USED', 'a code seen by someone else is worthless');
  });

  await test('A wrong password says nothing about the authenticator', async () => {
    const p = await person(true);
    const r = await api('POST', '/auth/login', null, { email: p.email, password: 'Wrong-password-1!' });
    assert.equal(r.status, 401);
    assert.equal(r.code, 'INVALID_CREDENTIALS');
  });

  await test('Five attempts, then the account waits, also for guesses sent together', async () => {
    const p = await person(true);
    const { mfaToken } = await signIn(p);
    for (let i = 0; i < 5; i++) {
      await assert.rejects(AuthService.completeMfaLogin(mfaToken, wrongFor(p.secret), {}), refused('INVALID_MFA_CODE'));
    }
    await assert.rejects(AuthService.completeMfaLogin(mfaToken, codeFor(p.secret), {}), refused('MFA_TOO_MANY_ATTEMPTS'));
    const fresh = await signIn(p);
    await assert.rejects(AuthService.completeMfaLogin(fresh.mfaToken, codeFor(p.secret), {}), refused('MFA_TOO_MANY_ATTEMPTS'));

    const q = await person(true);
    const c = await signIn(q);
    const guesses = await Promise.allSettled(
      Array.from({ length: 12 }, () => AuthService.completeMfaLogin(c.mfaToken, wrongFor(q.secret), {}))
    );
    const checked = guesses.filter((g) => g.status === 'rejected' && g.reason.code === 'INVALID_MFA_CODE').length;
    assert.ok(checked <= 5, `${checked} guesses were checked`);

    // The wait ends after 15 minutes
    await prisma.auditLog.updateMany({ where: { resourceId: p.id, action: 'USER_MFA_ATTEMPT' }, data: { timestamp: new Date(Date.now() - 16 * 60000) } });
    assert.ok((await AuthService.completeMfaLogin(fresh.mfaToken, codeFor(p.secret), {})).accessToken);
  });

  await test('One sign-in completed twice at the same moment opens one session', async () => {
    const p = await person(true);
    const { mfaToken } = await signIn(p);
    const both = await Promise.allSettled([0, 1].map((d) => AuthService.completeMfaLogin(mfaToken, codeFor(p.secret, d), {})));
    assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
  });

  await test('Tokens of another kind, another account state or another person are refused', async () => {
    const p = await person(true);
    const code = codeFor(p.secret);
    const enroll = TokenService.generateMfaToken(p.id, 1, 'MFA_ENROLL');
    await assert.rejects(AuthService.completeMfaLogin(enroll, code, {}), refused('MFA_SIGN_IN_EXPIRED'));
    await assert.rejects(AuthService.completeMfaLogin(TokenService.generatePasswordResetToken(p.id, p.email), code, {}), refused('MFA_SIGN_IN_EXPIRED'));
    await assert.rejects(AuthService.completeMfaLogin(tokens.attorney, code, {}), refused('MFA_SIGN_IN_EXPIRED'));
    // The enrolment step must not hand a new key to someone who only knows the password
    await assert.rejects(AuthService.startMfaEnrollment(enroll), refused('MFA_ALREADY_ENABLED'));
    const { mfaToken } = await signIn(p);
    await assert.rejects(AuthService.startMfaEnrollment(mfaToken), refused('MFA_SIGN_IN_EXPIRED'));
    await assert.rejects(TokenService.verifyPasswordResetToken(mfaToken), refused('TOKEN_INVALID_PURPOSE'));

    await prisma.user.update({ where: { id: p.id }, data: { tokenVersion: { increment: 1 } } });
    await assert.rejects(AuthService.completeMfaLogin(mfaToken, code, {}), refused('MFA_SIGN_IN_EXPIRED'));
    const next = await signIn(p);
    await prisma.user.update({ where: { id: p.id }, data: { status: 'Inactive' } });
    await assert.rejects(AuthService.completeMfaLogin(next.mfaToken, code, {}), refused('MFA_SIGN_IN_EXPIRED'));
  });

  await test('A saved key that cannot be read blocks the sign-in instead of skipping the code', async () => {
    const p = await person(true);
    await prisma.user.update({ where: { id: p.id }, data: { mfaSecret: 'v1:00:00:00' } });
    const { mfaToken, accessToken } = await signIn(p);
    assert.equal(accessToken, undefined);
    await assert.rejects(AuthService.completeMfaLogin(mfaToken, '123456', {}), refused('MFA_SECRET_UNREADABLE'));
  });

  await test('Turning the authenticator off needs a code from it', async () => {
    const p = await person(true);
    const { mfaToken } = await signIn(p);
    const { accessToken } = await AuthService.completeMfaLogin(mfaToken, codeFor(p.secret), {});
    assert.equal((await api('POST', '/auth/mfa/disable', accessToken, {})).status, 422);
    assert.equal((await api('POST', '/auth/mfa/disable', accessToken, { code: wrongFor(p.secret) })).code, 'INVALID_MFA_CODE');
    assert.equal((await api('POST', '/auth/mfa/setup', accessToken)).code, 'MFA_ALREADY_ENABLED', 'the key cannot be swapped');
    assert.equal((await api('POST', '/auth/mfa/disable', accessToken, { code: codeFor(p.secret, 1) })).status, 200);
    assert.ok((await signIn(p)).accessToken, 'after that the password is enough');
  });

  await test('A Super Admin resets a lost authenticator, and nobody else', async () => {
    const p = await person(true);
    const { mfaToken } = await signIn(p);
    const { accessToken } = await AuthService.completeMfaLogin(mfaToken, codeFor(p.secret), {});
    assert.equal((await api('GET', '/auth/me', accessToken)).status, 200, 'in use, so the server may remember it');
    for (const role of ['attorney', 'paralegal', 'billing'] as const) {
      assert.equal((await api('POST', `/users/${p.id}/mfa/reset`, tokens[role])).status, 403, role);
    }
    assert.equal((await api('POST', `/users/${users.super_admin}/mfa/reset`, tokens.super_admin)).code, 'MFA_RESET_SELF');
    assert.equal((await api('POST', `/users/${users.attorney}/mfa/reset`, tokens.super_admin)).code, 'MFA_NOT_ENABLED');
    const done = await api('POST', `/users/${p.id}/mfa/reset`, tokens.super_admin);
    assert.equal(done.status, 200, done.message);
    assert.equal((await api('GET', '/auth/me', accessToken)).status, 401, 'open sessions of that person end');
    assert.equal(await prisma.auditLog.count({ where: { action: 'USER_MFA_RESET_BY_ADMIN', resourceId: p.id, userId: users.super_admin } }), 1);
    assert.ok((await signIn(p)).accessToken);
  });

  await test('The firm can require an authenticator from everybody', async () => {
    const admin = await person(false, 'super_admin');
    const member = await person(false);
    const before = await signIn(member);
    assert.equal((await api('GET', '/auth/me', before.accessToken)).status, 200);
    const AT = (await signIn(admin)).accessToken;
    const tooEarly = await api('PUT', '/settings/security', AT, { mfaRequired: true });
    assert.equal(tooEarly.code, 'MFA_SETUP_FIRST', 'an admin may not lock themselves out');
    assert.ok((await signIn(member)).accessToken, 'nothing changed');

    const { secret } = (await api('POST', '/auth/mfa/setup', AT)).data;
    assert.equal((await api('POST', '/auth/mfa/verify-enable', AT, { code: codeFor(secret, -1) })).status, 200);
    assert.equal((await api('PUT', '/settings/security', tokens.attorney, { mfaRequired: true })).status, 403);
    const on = await api('PUT', '/settings/security', AT, { mfaRequired: true });
    assert.equal(on.status, 200, on.message);
    assert.equal((await api('GET', '/settings/security', AT)).data.mfaRequired, true, 'the admin stays signed in');

    assert.equal((await api('GET', '/auth/me', before.accessToken)).status, 401, 'people without one are signed out');
    await assert.rejects(AuthService.refresh(before.refreshToken, {}));
    const step = await signIn(member);
    assert.equal(step.accessToken, undefined);
    assert.equal(step.mfaSetupRequired, true);
    const setup = await api('POST', '/auth/mfa/enroll', null, { mfaToken: step.mfaToken });
    assert.equal(setup.status, 200, setup.message);
    const key = setup.data.secret;
    assert.equal((await api('POST', '/auth/mfa/enroll/confirm', null, { mfaToken: step.mfaToken, code: wrongFor(key) })).status, 400);
    const session = await api('POST', '/auth/mfa/enroll/confirm', null, { mfaToken: step.mfaToken, code: codeFor(key) });
    assert.equal(session.status, 200, session.message);
    assert.equal((await api('GET', '/auth/me', session.data.accessToken)).status, 200);
    assert.equal((await signIn(member)).mfaRequired, true, 'from now on the code is asked');

    // A new server without the policy file still knows the policy
    fs.rmSync(path.join(storage, 'firm_security_policy.enc.json'));
    assert.equal((await signIn(await person(false))).mfaSetupRequired, true);

    assert.equal((await api('PUT', '/settings/security', AT, { mfaRequired: false })).status, 200);
    assert.ok((await signIn(await person(false))).accessToken);
  });

  await test('Accounts without an authenticator sign in as before', async () => {
    const p = await person(false);
    assert.ok((await signIn(p)).accessToken);
    await prisma.user.update({ where: { id: p.id }, data: { mfaEnabled: true, mfaSecret: null } });
    assert.ok((await signIn(p)).accessToken, 'an old flag without a key cannot be checked and locks nobody out');
  });

  fs.rmSync(storage, { recursive: true, force: true });
  await finish();
}

/** The harness keeps its address to itself, so a second listener of the same app shows the raw headers. */
let rawBase = '';
async function baseUrl(): Promise<string> {
  if (rawBase) return rawBase;
  const { app } = await import('../app.js');
  const server: any = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  server.unref();
  rawBase = `http://127.0.0.1:${server.address().port}/api/v1`;
  return rawBase;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
