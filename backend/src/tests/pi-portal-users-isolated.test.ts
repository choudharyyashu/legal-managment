/**
 * PI corrections and treatment billing, portal sessions and client isolation, notification settings and user accounts,
 * on a real database and the real HTTP API. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'crypto';
import { startIsolated } from './isolated-harness.js';
import { TokenService } from '../modules/auth/token.service.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const AT = tokens.attorney;
  const secret = () => `Aa1!${randomBytes(9).toString('hex')}`;

  const client = await newClient('Treated');
  const m = await newMatter(client.id, 'pa-pi', 'Treatment');
  const other = await newMatter(client.id, 'pa-pi', 'Other');
  const provider = await prisma.medicalProvider.create({ data: { matterId: m.id, providerName: 'Wasatch Clinic' } });
  const foreign = await prisma.medicalProvider.create({ data: { matterId: other.id, providerName: 'Elsewhere' } });

  await test('Provider, policy and demand can be corrected, and unsent drafts are marked out of date', async () => {
    const url = `/pi/matters/${m.id}`;
    const r = await api('PATCH', `${url}/providers/${provider.id}`, AT, { fax: '801-555-0100', treatmentStartDate: '2026-03-01' });
    assert.equal(r.status, 200, r.message);
    assert.equal(r.data.providerName, 'Wasatch Clinic');
    assert.equal((await api('PATCH', `${url}/providers/${provider.id}`, AT, { treatmentEndDate: '2026-02-01' })).status, 400);
    assert.equal((await api('PATCH', `${url}/providers/${provider.id}`, AT, { providerName: '' })).status, 400);
    assert.equal((await api('PATCH', `${url}/providers/${foreign.id}`, AT, { fax: '1' })).status, 404);
    const policy = await prisma.insurancePolicy.create({ data: { matterId: m.id, coverageType: 'Liability', insuranceCompany: 'Beehive' } });
    assert.equal((await api('PATCH', `${url}/insurance/${policy.id}`, AT, { claimNumber: 'BM-9' })).data.claimNumber, 'BM-9');
    const demand = await prisma.pIDemandPackage.create({ data: { matterId: m.id, demandTitle: 'D', recipientCarrier: 'Beehive', demandedAmount: 10, deadlineDate: new Date('2027-01-01') } });
    assert.equal((await api('PATCH', `${url}/demands/${demand.id}`, AT, { demandedAmount: 0 })).status, 400);
    assert.equal(Number((await api('PATCH', `${url}/demands/${demand.id}`, AT, { counterOfferAmount: 5.55 })).data.counterOfferAmount), 5.55);
    const missing = await api('POST', `${url}/damages`, AT, { treatmentSummary: 'Neck pain' });
    assert.equal(missing.code, 'REQUIRED_FIELDS_MISSING', 'no injury type or severity may be assumed');
    const damage = await api('POST', `${url}/damages`, AT, { injuryCategory: 'SPINE', anatomicalLocation: 'Neck', severityGrade: 'MILD' });
    assert.equal(damage.status, 201, damage.message);
    assert.equal((await api('PATCH', `${url}/damages/${damage.data.id}`, AT, { severityGrade: 'SEVERE' })).data.severityGrade, 'SEVERE');
    assert.equal((await api('PATCH', `${url}/providers/${provider.id}`, tokens.billing, { fax: '1' })).status, 403);
  });

  await test('Treatment bills: balance follows payments, reversals restore it, and it cannot go below zero', async () => {
    const url = `/pi/matters/${m.id}/treatment-bills`;
    assert.equal((await api('POST', url, AT, { providerId: foreign.id, totalBilled: 10 })).code, 'INVALID_PROVIDER');
    const bill = await api('POST', url, AT, { providerId: provider.id, totalBilled: 1000.1 });
    assert.equal(bill.status, 201, bill.message);
    assert.equal((await api('POST', url, AT, { providerId: provider.id, totalBilled: 5 })).code, 'DUPLICATE_TREATMENT_BILL');
    const pay = (body: any) => api('POST', `${url}/${bill.data.id}/payments`, AT, { transactionType: 'PAYMENT', paymentSource: 'PIP', paymentDate: '2026-04-01', ...body });
    assert.equal((await pay({ amount: 300.05 })).data.totals.balance, 700.05);
    const adj = await pay({ amount: 100, transactionType: 'ADJUSTMENT', paymentSource: 'HEALTH_INSURANCE' });
    assert.deepEqual(adj.data.totals, { billed: 1000.1, paid: 300.05, adjusted: 100, balance: 600.05 });
    assert.equal((await pay({ amount: 600.06 })).code, 'PAID_MORE_THAN_BILLED');
    assert.equal((await pay({ amount: 0 })).status, 400);
    assert.equal((await pay({ amount: 1, paymentSource: 'Bitcoin' })).status, 400);
    assert.equal((await api('PATCH', `${url}/${bill.data.id}`, AT, { totalBilled: 400 })).code, 'PAID_MORE_THAN_BILLED');

    const first = adj.data.payments.find((p: any) => p.transactionType === 'PAYMENT');
    const undo = (id: string, reason?: string) => api('POST', `${url}/${bill.data.id}/payments/${id}/reverse`, AT, { reason });
    assert.equal((await undo(first.id)).code, 'REVERSAL_REASON_REQUIRED');
    const twice = await Promise.all([undo(first.id, 'Entered on the wrong bill'), undo(first.id, 'Entered on the wrong bill')]);
    assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409]);
    const list = (await api('GET', url, AT)).data;
    assert.deepEqual(list.totals, { billed: 1000.1, paid: 0, adjusted: 100, balance: 900.1 });
    assert.equal(list.bills[0].payments.length, 3, 'the wrong entry stays on record');
    assert.equal(Number((await prisma.medicalBillingSummary.findUniqueOrThrow({ where: { id: bill.data.id } })).cachedBalanceOwed), 900.1);

    const race = await Promise.all([pay({ amount: 500 }), pay({ amount: 500 })]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409], 'two payments together cannot overpay');
    assert.equal((await api('GET', `/pi/matters/${other.id}/treatment-bills`, AT)).data.bills.length, 0);
    assert.equal(await prisma.generalLedgerEntry.count({ where: { matterId: m.id } }), 0, 'the firm ledger is not touched');
  });

  await test('Portal: a new password ends open sessions, and one client cannot reach another', async () => {
    const [a, b] = [await newClient('Portal A'), await newClient('Portal B')];
    for (const c of [a, b]) await prisma.client.update({ where: { id: c.id }, data: { portalAccessEnabled: true } });
    const [mine, theirs] = [await newMatter(a.id, 'pa-civ', 'Mine'), await newMatter(b.id, 'pa-civ', 'Theirs')];
    const { ClientPortalService } = await import('../modules/portal/portal.service.js');
    const first = secret();
    await ClientPortalService.setClientCredential(a.id, first);
    const login = (code: string) => ClientPortalService.authenticateClient(a.email, code);
    const old = (await login(first)).token;
    const portal = (path: string, token: string) => api('GET', `/portal${path}`, token);
    assert.equal((await portal('/matters', old)).status, 200);
    assert.deepEqual((await portal('/matters', old)).data.map((x: any) => x.id), [mine.id]);
    for (const path of ['', '/documents', '/messages']) {
      assert.ok([403, 404].includes((await portal(`/matters/${theirs.id}${path}`, old)).status), path || 'detail');
    }
    assert.ok((await api('GET', '/matters', old)).status >= 401, 'a client session must not open staff data');

    const second = secret();
    await ClientPortalService.setClientCredential(a.id, second);
    const ended = await portal('/matters', old);
    assert.equal(ended.status, 401);
    assert.equal(ended.code, 'PORTAL_SESSION_ENDED');
    await assert.rejects(() => login(first));
    const fresh = (await login(second)).token;
    assert.equal((await portal('/matters', fresh)).status, 200, 'signing in straight after the change works');
    await assert.rejects(() => login('wrong-code'));
    assert.equal((await portal('/matters', fresh)).status, 200, 'a failed sign-in does not end an open session');
  });

  await test('Notification settings are kept per user', async () => {
    const all = { courtDeadlineEmail: false, courtDeadlineSms: false, courtDeadlineLeadTime: '3 days', timeApprovalAlerts: false, conflictCheckNotices: true, dailyDigestEmail: true, clientMessageNotification: false };
    const before = await api('GET', '/notifications/preferences', AT);
    assert.equal(before.status, 200, before.message);
    const body = { ...all, courtDeadlineLeadTime: before.data.preferences.courtDeadlineLeadTime };
    const saved = await api('PUT', '/notifications/preferences', AT, body);
    assert.equal(saved.status, 200, saved.message);
    assert.deepEqual((await api('GET', '/notifications/preferences', AT)).data.preferences, body);
    assert.equal((await api('GET', '/notifications/preferences', tokens.paralegal)).data.updatedAt, null);
  });

  await test('Users: weak passwords are refused, simultaneous accounts work, the last administrator stays', async () => {
    const make = (n: string, password: string) => api('POST', '/users', tokens.super_admin, { name: `New ${n}`, email: `new${n}-${run}@example.com`, password, role: 'paralegal' });
    assert.ok([400, 422].includes((await make('weak', 'password')).status));
    const made = await Promise.all(['a', 'b', 'c'].map((n) => make(n, secret())));
    assert.ok(made.every((r) => r.status === 201), made.map((r) => `${r.status} ${r.message}`).join());
    assert.ok(!JSON.stringify(made[0].body).includes('passwordHash'));
    const same = await Promise.all([make('same', secret()), make('same', secret())]);
    assert.deepEqual(same.map((r) => r.status).sort(), [201, 409]);
    const admins = await prisma.user.findMany({ where: { role: 'super_admin', status: 'Active' }, select: { id: true } });
    await prisma.user.updateMany({ where: { role: 'super_admin', id: { not: users.super_admin } }, data: { status: 'Inactive' } });
    const r = await api('PUT', `/users/${users.super_admin}`, tokens.super_admin, { role: 'attorney' });
    await prisma.user.updateMany({ where: { id: { in: admins.map((x: any) => x.id) } }, data: { status: 'Active' } });
    assert.equal(r.code, 'LAST_ADMIN_DEMOTION_BLOCKED');
  });

  await test('A deactivated user is stopped at once, and a reset link works one time', async () => {
    const [p1, p2] = [secret(), secret()];
    const email = `signin-${run}@example.com`;
    const made = await api('POST', '/users', tokens.super_admin, { name: 'Sign In', email, password: p1, role: 'paralegal' });
    assert.equal(made.status, 201, made.message);
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    const login = (password: string) => api('POST', '/auth/login', undefined as any, { email, password });
    const first = await login(p1);
    assert.equal(first.status, 200, first.message);
    const session = first.data.accessToken;
    assert.equal((await api('GET', '/auth/me', session)).status, 200);
    const link = TokenService.generatePasswordResetToken(id, email);
    const reset = (newPassword: string) => api('POST', '/auth/reset-password', undefined as any, { token: link, newPassword });
    assert.equal((await reset(p2)).status, 200);
    assert.notEqual((await api('GET', '/auth/me', session)).status, 200, 'a reset ends open sessions');
    assert.notEqual((await reset(secret())).status, 200, 'the link cannot be used twice');
    assert.equal((await login(p1)).status, 401);
    const second = await login(p2);
    assert.equal(second.status, 200, second.message);
    assert.equal((await api('PATCH', `/users/${id}/status`, tokens.super_admin, { status: 'Inactive' })).status, 200);
    assert.ok([401, 403].includes((await api('GET', '/auth/me', second.data.accessToken)).status));
    assert.ok([401, 403].includes((await login(p2)).status));
  });

  await test('A task for an unknown matter is refused, not filed under another one', async () => {
    const task = (matterId: string) => ({ matterId, title: `Orphan ${run}`, assignedToUserId: users.attorney, dueDate: '2027-01-15', priority: 'High' });
    const before = await prisma.task.count();
    const refused = await api('POST', '/tasks', AT, task('00000000-0000-4000-8000-000000000000'));
    assert.ok([400, 404].includes(refused.status), `${refused.status} ${refused.message}`);
    assert.equal(refused.code, 'MATTER_NOT_FOUND');
    assert.equal(await prisma.task.count(), before);
    const kept = await api('POST', '/tasks', AT, task(m.id));
    assert.equal(kept.status, 201, kept.message);
    assert.equal((await prisma.task.findFirstOrThrow({ where: { title: `Orphan ${run}` } })).matterId, m.id);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
