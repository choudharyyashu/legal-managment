/**
 * Uncleared trust money cannot pay an invoice, reversing a pending deposit releases its hold, and a settlement does not
 * deduct an expense that was already invoiced. Real database and real HTTP API.
 * Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';
import { firmDay, firmDateIn } from '../utils/firm-time.js';
import { LedgerService } from '../modules/ledger/ledger.service.js';
import { resolveEligibleExpenseCents, calculateSettlement } from '../modules/personal-injury/settlement-calculator.util.js';

async function main() {
  const { prisma, api, tokens, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL, attorney: AT } = tokens;
  const client = await newClient('Clearance');
  const today = firmDay();
  const due = firmDateIn(30).toISOString().slice(0, 10);
  let n = 0;
  const ref = (p: string) => `${p}-${++n}-${run}`;

  const matter = (title: string, extra: object = {}) => newMatter(client.id, 'pa-civ', title, extra);
  const deposit = async (matterId: string, amount: number, clearanceStatus: 'PENDING' | 'CLEARED') => {
    const r = await api('POST', '/trust/deposits', BL, { matterId, amount, sourceReference: ref('DEP'), purpose: 'Client retainer', clearanceStatus });
    assert.equal(r.status, 201, r.message);
    return r.data.transaction.id as string;
  };
  const invoice = async (matterId: string, amount: number) => {
    const t = await api('POST', '/time/entries', AT, { matterId, date: today, hours: amount / 300, rate: 300, activityType: 'Drafting', description: 'Drafted the complaint', isBillable: true });
    assert.equal(t.status, 201, t.message);
    const timeEntryId = (t.data.entry || t.data.timeEntry || t.data).id;
    assert.equal((await api('PATCH', `/time/entries/${timeEntryId}/approve`, SA, { status: 'Approved' })).status, 200);
    const r = await api('POST', '/billing/invoices', BL, {
      clientId: client.id, matterId, issueDate: today, dueDate: due,
      lineItems: [{ itemType: 'Time', timeEntryId, description: 'Drafting', quantity: amount / 300, unitRate: 300 }],
    });
    assert.equal(r.status, 201, r.message);
    const id = (r.data.invoice || r.data).id as string;
    assert.equal((await api('PATCH', `/billing/invoices/${id}/status`, BL, { status: 'Issued' })).status, 200);
    return id;
  };
  const pay = (invoiceId: string, amount: number, paymentMethod = 'Trust Transfer') =>
    api('POST', '/billing/payments', BL, { invoiceId, amount, paymentMethod, receivedDate: today, transactionReference: ref('PAY') });
  const reverse = (id: string) => api('POST', `/trust/transactions/${id}/reverse`, BL, { reason: 'Entered on the wrong matter' });
  /** [balance, pending, available] as stored */
  const funds = async (matterId: string) => {
    const l = await prisma.trustSubLedger.findUniqueOrThrow({ where: { matterId } });
    return [Number(l.balance), Number(l.pendingBalance), Number(l.availableBalance)];
  };
  /** The trust bank account and what the firm owes must both equal the matter's ledger. */
  const inStep = async (matterId: string) => {
    const [balance] = await funds(matterId);
    const rows = await prisma.generalLedgerEntry.findMany({ where: { matterId, accountNumber: { in: [1020, 2100] } } });
    const sum = (acct: number) => Math.round(rows.filter((r) => r.accountNumber === acct).reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0) * 100) / 100;
    assert.equal(sum(1020), balance, 'trust bank account');
    assert.equal(sum(2100) + balance, 0, 'client trust liability');
  };

  // ---- DEF-D5-010 ----
  await test('Invoice payment: only cleared trust money can be spent', async () => {
    const m = await matter('Pay');
    const inv = await invoice(m.id, 900);
    await deposit(m.id, 900, 'PENDING');
    const blocked = await pay(inv, 600);
    assert.deepEqual([blocked.status, blocked.code], [400, 'INSUFFICIENT_CLEARED_TRUST_FUNDS'], 'fully pending');
    assert.deepEqual(await funds(m.id), [900, 900, 0]);
    assert.equal(await prisma.paymentRecord.count({ where: { invoiceId: inv } }), 0, 'nothing recorded');

    await deposit(m.id, 500, 'CLEARED');
    assert.equal((await pay(inv, 500.01)).code, 'INSUFFICIENT_CLEARED_TRUST_FUNDS', 'one cent over the available amount');
    const exact = await pay(inv, 500);
    assert.equal(exact.status, 201, exact.message);
    assert.deepEqual(await funds(m.id), [900, 900, 0], 'the pending money is untouched');
    await inStep(m.id);
  });

  await test('Invoice payment: fully cleared, more than the balance, and an empty ledger', async () => {
    const m = await matter('Cleared');
    const inv = await invoice(m.id, 1200);
    const dep = await deposit(m.id, 1000, 'CLEARED');
    assert.equal((await pay(inv, 1000.01)).code, 'INSUFFICIENT_TRUST_FUNDS');
    assert.equal((await pay(inv, 600)).status, 201);
    assert.deepEqual(await funds(m.id), [400, 0, 400], 'available follows the payment');
    assert.equal((await reverse(dep)).code, 'INSUFFICIENT_TRUST_FUNDS');
    assert.equal((await pay(inv, 400)).status, 201);
    assert.equal((await pay(inv, 1)).code, 'INSUFFICIENT_TRUST_FUNDS', 'zero balance');
    assert.deepEqual(await funds(m.id), [0, 0, 0]);
    await inStep(m.id);
  });

  await test('Invoice payment: a check that bounces later can still be recorded', async () => {
    const m = await matter('Bounce');
    const inv = await invoice(m.id, 600);
    const dep = await deposit(m.id, 900, 'PENDING');
    assert.equal((await pay(inv, 600)).status, 400);
    const back = await api('POST', `/trust/transactions/${dep}/return`, BL, { reason: 'Bank returned the check' });
    assert.ok(back.status < 300, back.message);
    assert.deepEqual(await funds(m.id), [0, 0, 0]);
    await inStep(m.id);
  });

  await test('Invoice payment: payments at the same time never spend pending money', async () => {
    const m = await matter('Race');
    const invoices = [await invoice(m.id, 600), await invoice(m.id, 600), await invoice(m.id, 600)];
    await deposit(m.id, 1000, 'PENDING');
    await deposit(m.id, 900, 'CLEARED');
    const sent = await Promise.all(invoices.map((id) => pay(id, 600)));
    assert.equal(sent.filter((r) => r.status === 201).length, 1, sent.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.deepEqual(await funds(m.id), [1300, 1000, 300]);
    await inStep(m.id);
  });

  // ---- DEF-D5-004 ----
  await test('Reversing a pending deposit releases its hold and leaves other deposits alone', async () => {
    const m = await matter('Pending');
    const [wrong, other] = [await deposit(m.id, 1000, 'PENDING'), await deposit(m.id, 250, 'PENDING')];
    const r = await reverse(wrong);
    assert.equal(r.status, 201, r.message);
    assert.deepEqual(await funds(m.id), [250, 250, 0]);
    assert.deepEqual([r.data.ledger.pendingBalance, r.data.ledger.availableBalance], [250, 0]);
    const again = await Promise.all([reverse(wrong), reverse(wrong)]);
    assert.deepEqual(again.map((x) => x.code), ['ALREADY_REVERSED', 'ALREADY_REVERSED']);
    assert.equal((await api('POST', `/trust/transactions/${wrong}/clear`, BL, {})).code, 'ALREADY_REVERSED', 'clearing it must not free the other deposit');
    assert.deepEqual(await funds(m.id), [250, 250, 0]);
    assert.ok((await api('POST', `/trust/transactions/${other}/clear`, BL, {})).status < 300);
    assert.deepEqual(await funds(m.id), [250, 0, 250]);
    await inStep(m.id);

    const log = await prisma.auditLog.findFirst({ where: { action: 'TRUST_TRANSACTION_REVERSED', resourceId: wrong } });
    assert.equal((log?.details as any)?.reversalTransactionId, r.data.transaction.id, 'the audit entry names both records');
    const journal = await prisma.generalLedgerJournal.findFirst({ where: { sourceId: wrong, memo: { startsWith: 'Reversal of' } }, include: { entries: true } });
    const total = (side: 'debit' | 'credit') => (journal?.entries || []).reduce((s, e) => s + Number(e[side]), 0);
    assert.deepEqual([total('debit'), total('credit')], [1000, 1000]);
  });

  await test('Two reversals at the same time: one is recorded', async () => {
    const m = await matter('Twice');
    const dep = await deposit(m.id, 700, 'PENDING');
    const sent = await Promise.all([reverse(dep), reverse(dep), reverse(dep)]);
    assert.equal(sent.filter((r) => r.status === 201).length, 1, sent.map((r) => `${r.status} ${r.code}`).join(', '));
    assert.deepEqual(await funds(m.id), [0, 0, 0]);
    await inStep(m.id);
  });

  await test('Reversing a cleared deposit, also one that was pending first', async () => {
    const m = await matter('Was pending');
    const direct = await deposit(m.id, 300, 'CLEARED');
    const later = await deposit(m.id, 200, 'PENDING');
    assert.equal((await reverse(direct)).status, 201);
    assert.deepEqual(await funds(m.id), [200, 200, 0], 'the hold on the other deposit stays');
    assert.ok((await api('POST', `/trust/transactions/${later}/clear`, BL, {})).status < 300);
    assert.equal((await reverse(later)).status, 201);
    assert.deepEqual(await funds(m.id), [0, 0, 0]);
    await inStep(m.id);
  });

  await test('A cleared deposit that was spent cannot be reversed out of pending money', async () => {
    const m = await matter('Spent');
    const spent = await deposit(m.id, 500, 'CLEARED');
    await deposit(m.id, 500, 'PENDING');
    assert.equal((await pay(await invoice(m.id, 300), 300)).status, 201);
    assert.equal((await reverse(spent)).code, 'INSUFFICIENT_CLEARED_TRUST_FUNDS');
    assert.deepEqual(await funds(m.id), [700, 500, 200]);
  });

  await test('A pending total that does not cover the deposit stops the reversal', async () => {
    const m = await matter('Mismatch');
    const dep = await deposit(m.id, 400, 'PENDING');
    await prisma.trustSubLedger.update({ where: { matterId: m.id }, data: { pendingBalance: 100, availableBalance: 300 } });
    assert.equal((await reverse(dep)).code, 'PENDING_BALANCE_MISMATCH');
    assert.deepEqual(await funds(m.id), [400, 100, 300]);
  });

  await test('If the journal cannot be posted, the whole reversal is undone', async () => {
    const m = await matter('Rollback');
    const dep = await deposit(m.id, 800, 'PENDING');
    const real = LedgerService.executePostJournal;
    (LedgerService as any).executePostJournal = async () => {
      throw new Error('Journal failed in test');
    };
    try {
      assert.equal((await reverse(dep)).status, 500);
    } finally {
      (LedgerService as any).executePostJournal = real;
    }
    assert.deepEqual(await funds(m.id), [800, 800, 0]);
    assert.equal(await prisma.trustTransaction.count({ where: { trustSubLedger: { matterId: m.id } } }), 1);
    assert.equal((await reverse(dep)).status, 201, 'and it can be tried again');
    assert.deepEqual(await funds(m.id), [0, 0, 0]);
  });

  // ---- DEF-D5-007 ----
  await test('Expense rule: billed and invoiced expenses cost a settlement nothing', async () => {
    const e = (id: string, amount: number | string, status?: string) => ({ id, amount, status });
    assert.equal(resolveEligibleExpenseCents(e('a', '400.10', 'Unbilled')), 40010);
    for (const s of ['Billed', 'BILLED', 'Invoiced', 'Reimbursed', 'Void']) assert.equal(resolveEligibleExpenseCents(e('a', 400, s)), 0, s);
    const costs = (caseExpenses: any[]) =>
      calculateSettlement({ grossSettlementAmount: 10000, contingencyFeePercentage: 33.33, caseExpenses } as any).totalCaseExpenses;
    assert.equal(costs([e('a', 100, 'Unbilled'), e('b', 400, 'Billed'), e('c', 50, 'Invoiced')]), 100);
    assert.equal(costs([e('b', 400, 'Billed')]), 0);
    assert.equal(costs([]), 0);
    assert.equal(costs([e('a', 0.1, 'Unbilled'), e('b', 0.2, 'Unbilled'), e('c', 33.335, 'Unbilled'), e('d', 9.99, 'Billed')]), 33.64);
  });

  await test('Settlement: an invoiced expense is not deducted again, and comes back if the invoice is voided', async () => {
    const m = await newMatter(client.id, 'pa-pi', 'Settle', { billingType: 'Contingency', contingencyPercentage: 33.33 });
    const expense = async (amount: number) => {
      const r = await api('POST', '/expenses', AT, { matterId: m.id, date: today, category: 'Filing Fee', amount, vendorName: 'Court' });
      assert.equal(r.status, 201, r.message);
      return (r.data.expense || r.data).id as string;
    };
    const billed = await expense(400);
    await expense(100);
    const costs = async () => {
      const r = await api('POST', `/pi/matters/${m.id}/settlements`, SA, { grossSettlementAmount: 10000, contingencyFeePercentage: 33.33 });
      assert.equal(r.status, 201, r.message);
      const v = await prisma.pISettlementDisbursementVersion.findFirstOrThrow({ where: { settlementDisbursement: { matterId: m.id } }, orderBy: { versionNumber: 'desc' } });
      return Number(v.totalLitigationCosts);
    };
    assert.equal(await costs(), 500);
    const inv = await api('POST', '/billing/invoices', BL, {
      clientId: client.id, matterId: m.id, issueDate: today, dueDate: due,
      lineItems: [{ itemType: 'Expense', expenseId: billed, description: 'Filing fee', quantity: 1, unitRate: 400 }],
    });
    assert.equal(inv.status, 201, inv.message);
    assert.equal(await costs(), 100);
    const voided = await api('PATCH', `/billing/invoices/${(inv.data.invoice || inv.data).id}/status`, BL, { status: 'Void' });
    assert.equal(voided.status, 200, voided.message);
    assert.equal(await costs(), 500);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
