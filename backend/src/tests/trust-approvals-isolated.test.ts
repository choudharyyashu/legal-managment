/**
 * Trust payments that need a second person, and transfers between a client's own matters, on a real database and the
 * real HTTP API. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL, attorney: AT, paralegal: PL } = tokens;
  const [client, stranger] = [await newClient('Trust One'), await newClient('Trust Two')];
  const matter = (title: string, c = client) => newMatter(c.id, 'pa-civ', title);
  const deposit = (matterId: string, amount: number, ref: string) =>
    api('POST', '/trust/deposits', BL, { matterId, amount, sourceReference: `${ref}-${run}`, purpose: 'Client retainer' });
  const balance = async (matterId: string) => Number((await prisma.trustSubLedger.findUnique({ where: { matterId } }))?.balance ?? 0);
  const gl = async (matterId: string, account: number) => {
    const rows = await prisma.generalLedgerEntry.findMany({ where: { matterId, account: { accountNumber: account } } as any });
    return Math.round(rows.reduce((n: number, r: any) => n + Number(r.debit) - Number(r.credit), 0) * 100) / 100;
  };
  const policy = (body: object, token = SA) => api('PUT', '/trust/approval-policy', token, body);
  const ask = (body: object, token = BL) => api('POST', '/trust/requests', token, body);
  const decide = (id: string, verb: string, token: string, body: object = {}) => api('POST', `/trust/requests/${id}/${verb}`, token, body);

  await test('Transfer moves money between two matters of one client and leaves the bank total alone', async () => {
    const [from, to] = [await matter('From'), await matter('To')];
    await deposit(from.id, 1000, 'T-1');
    const send = (body: object, token = BL) =>
      api('POST', '/trust/transfers', token, { fromMatterId: from.id, toMatterId: to.id, amount: 250.25, sourceReference: `TR-1-${run}`, purpose: 'Client asked to fund the second case', ...body });
    assert.equal((await send({}, AT)).status, 403);
    assert.equal((await send({}, PL)).status, 403);
    assert.equal((await send({ purpose: 'short' })).status, 422);
    assert.equal((await send({ toMatterId: from.id })).code, 'TRANSFER_SAME_MATTER');
    assert.equal((await send({ toMatterId: (await matter('Foreign', stranger)).id })).code, 'TRANSFER_DIFFERENT_CLIENT');
    assert.equal((await send({ amount: 1000.01 })).code, 'INSUFFICIENT_TRUST_FUNDS');
    assert.deepEqual([await balance(from.id), await balance(to.id)], [1000, 0], 'refused transfers move nothing');

    const ok = await send({});
    assert.equal(ok.status, 201, ok.message);
    assert.deepEqual([await balance(from.id), await balance(to.id)], [749.75, 250.25]);
    assert.deepEqual([await gl(from.id, 2100), await gl(to.id, 2100)], [-749.75, -250.25], 'what the firm owes follows the matter');
    assert.equal((await gl(from.id, 1020)) + (await gl(to.id, 1020)), 1000, 'the trust bank account still holds everything');
    assert.equal((await send({})).status, 409, 'the same transfer again is a duplicate');
    const lines = await prisma.trustTransaction.findMany({ where: { sourceReference: `TR-1-${run}` } });
    assert.equal(lines.length, 2);
    const undo = await api('POST', `/trust/transactions/${lines[0].id}/reverse`, BL, { reason: 'Sent to the wrong matter' });
    assert.equal(undo.code, 'TRANSFER_NOT_REVERSIBLE');
  });

  await test('Many transfers at once never overdraw a matter', async () => {
    const [from, to] = [await matter('Race from'), await matter('Race to')];
    await deposit(from.id, 100, 'T-2');
    const sent = await Promise.all([1, 2, 3, 4].map((n) =>
      api('POST', '/trust/transfers', BL, { fromMatterId: from.id, toMatterId: to.id, amount: 60, sourceReference: `RACE-${n}-${run}`, purpose: 'Client asked to fund the second case' })));
    assert.equal(sent.filter((r) => r.status === 201).length, 1, sent.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.deepEqual([await balance(from.id), await balance(to.id)], [40, 60]);
  });

  await test('The rule is off at first, and only a super admin can change it', async () => {
    const first = await api('GET', '/trust/approval-policy', BL);
    assert.equal(first.data.required, false);
    assert.equal(first.data.available, true);
    const m = await matter('Free');
    await deposit(m.id, 100, 'P-1');
    assert.equal((await api('POST', '/trust/disbursements', BL, { matterId: m.id, amount: 10, sourceReference: `P-2-${run}`, purpose: 'Filing fee paid' })).status, 201);
    assert.equal((await policy({ required: true }, BL)).status, 403);
    assert.equal((await policy({ required: true, minAmount: -1 })).status, 422);
    const on = await policy({ required: true, minAmount: 100 });
    assert.equal(on.status, 200, on.message);
    assert.deepEqual([on.data.required, on.data.minAmount], [true, 100]);
    assert.ok(await prisma.auditLog.findFirst({ where: { action: 'TRUST_APPROVAL_POLICY_CHANGED' } }));
  });

  await test('With the rule on, one person cannot pay alone; small payments and deposits still work', async () => {
    const m = await matter('Alone');
    assert.equal((await deposit(m.id, 1000, 'A-1')).status, 201);
    const pay = (amount: number, ref: string) => api('POST', '/trust/disbursements', BL, { matterId: m.id, amount, sourceReference: `${ref}-${run}`, purpose: 'Expert witness paid' });
    assert.equal((await pay(100, 'A-2')).code, 'TRUST_APPROVAL_REQUIRED');
    assert.equal((await pay(99.99, 'A-3')).status, 201);
    const to = await matter('Alone to');
    const t = await api('POST', '/trust/transfers', BL, { fromMatterId: m.id, toMatterId: to.id, amount: 200, sourceReference: `A-4-${run}`, purpose: 'Client asked to fund the second case' });
    assert.equal(t.code, 'TRUST_APPROVAL_REQUIRED');
    assert.equal(await balance(m.id), 900.01);
  });

  await test('A request pays only when a different person approves it, and only once', async () => {
    const m = await matter('Two people');
    await deposit(m.id, 1000, 'R-1');
    const body = { requestType: 'DISBURSEMENT', matterId: m.id, amount: 400, sourceReference: `R-2-${run}`, purpose: 'Expert witness paid' };
    assert.equal((await ask(body, PL)).status, 403);
    assert.equal((await ask({ ...body, amount: 1000.01 })).code, 'INSUFFICIENT_TRUST_FUNDS');
    const r = await ask(body);
    assert.equal(r.status, 201, r.message);
    assert.equal(r.data.status, 'PENDING');
    assert.equal(await balance(m.id), 1000, 'asking moves nothing');
    assert.equal((await decide(r.data.id, 'approve', BL)).code, 'SECOND_APPROVER_REQUIRED');
    assert.equal((await decide(r.data.id, 'approve', AT)).status, 403);
    const both = await Promise.all([decide(r.data.id, 'approve', SA), decide(r.data.id, 'approve', SA)]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409], both.map((x) => x.message).join(' | '));
    assert.equal(await balance(m.id), 600);
    const paid = (await api('GET', `/trust/requests?matterId=${m.id}`, BL)).data[0];
    assert.equal(paid.status, 'PAID');
    assert.ok(await prisma.trustTransaction.findUnique({ where: { id: paid.trustTransactionId } }));
    assert.equal((await decide(r.data.id, 'reject', SA, { note: 'Too late now' })).code, 'TRUST_REQUEST_CLOSED');
  });

  await test('If the money has gone in the meantime the request stays open and nothing is paid', async () => {
    const m = await matter('Gone');
    await deposit(m.id, 150, 'G-1');
    const r = await ask({ requestType: 'DISBURSEMENT', matterId: m.id, amount: 150, sourceReference: `G-2-${run}`, purpose: 'Expert witness paid' });
    assert.equal((await api('POST', '/trust/disbursements', BL, { matterId: m.id, amount: 50, sourceReference: `G-3-${run}`, purpose: 'Filing fee paid' })).status, 201);
    assert.equal((await decide(r.data.id, 'approve', SA)).code, 'INSUFFICIENT_TRUST_FUNDS');
    assert.equal(await balance(m.id), 100);
    assert.equal((await prisma.trustDisbursementRequest.findUnique({ where: { id: r.data.id } }))?.status, 'PENDING');
    assert.equal((await decide(r.data.id, 'cancel', SA)).code, 'NOT_REQUESTER');
    assert.equal((await decide(r.data.id, 'reject', SA, { note: 'no' })).status, 422, 'a refusal needs a reason');
    assert.equal((await decide(r.data.id, 'reject', SA, { note: 'Not enough money left' })).data.status, 'REJECTED');
  });

  await test('A transfer and an invoice payment can be asked for and approved the same way', async () => {
    const [m, to] = [await matter('Invoice'), await matter('Second case')];
    await deposit(m.id, 1000, 'I-1');
    const t = await ask({ requestType: 'TRANSFER', fromMatterId: m.id, toMatterId: to.id, amount: 300, sourceReference: `I-2-${run}`, purpose: 'Client asked to fund the second case' });
    assert.equal((await decide(t.data.id, 'approve', SA)).status, 200);
    assert.deepEqual([await balance(m.id), await balance(to.id)], [700, 300]);

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber: `INV-${run}`, clientId: client.id, matterId: m.id, issueDate: new Date(), dueDate: new Date(),
        totalAmount: 500, balanceDue: 500, status: 'Sent',
      } as any,
    });
    const direct = await api('POST', '/billing/payments', BL, {
      invoiceId: invoice.id, amount: 500, paymentMethod: 'Trust Transfer', destinationAccount: 'Operating Account (1010)', transactionReference: `I-3-${run}`, receivedDate: new Date().toISOString().slice(0, 10),
    });
    assert.equal(direct.code, 'TRUST_APPROVAL_REQUIRED', `${direct.status} ${direct.message}`);
    assert.equal((await ask({ requestType: 'INVOICE_PAYMENT', invoiceId: invoice.id, amount: 500.01 })).code, 'PAYMENT_EXCEEDS_BALANCE');
    const p = await ask({ requestType: 'INVOICE_PAYMENT', invoiceId: invoice.id, amount: 500 });
    assert.equal(p.status, 201, p.message);
    const done = await decide(p.data.id, 'approve', SA);
    assert.equal(done.status, 200, done.message);
    assert.equal(await balance(m.id), 200);
    assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } }))?.balanceDue), 0);
  });

  await test('A walled-off matter does not appear in the list of requests', async () => {
    const m = await matter('Walled');
    await deposit(m.id, 500, 'W-1');
    await ask({ requestType: 'DISBURSEMENT', matterId: m.id, amount: 200, sourceReference: `W-2-${run}`, purpose: 'Expert witness paid' });
    assert.equal((await api('GET', `/trust/requests?matterId=${m.id}`, BL)).data.length, 1);
    assert.equal((await api('PUT', `/matters/${m.id}`, SA, { isEthicalWallEnabled: true })).status, 200);
    assert.equal((await api('GET', `/trust/requests?matterId=${m.id}`, BL)).data.length, 0);
    assert.ok(!(await api('GET', '/trust/requests', BL)).data.some((r: any) => r.matter.id === m.id));
    assert.equal((await api('GET', `/trust/requests?matterId=${m.id}`, SA)).data.length, 1);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
