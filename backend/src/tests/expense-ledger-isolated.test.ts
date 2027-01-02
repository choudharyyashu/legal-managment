/**
 * A matter's cost is booked in the ledger when it is entered, so a settlement that repays it brings account 5000 back
 * to zero. Also the figures the reports read: fees taken from trust, and the matter's own stage.
 * Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';
import { firmDay } from '../utils/firm-time.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL } = tokens;
  const client = await newClient('Expense ledger');
  const m = await newMatter(client.id, 'pa-civ', 'Expense ledger');

  const balance = async (accountNumber: number) => {
    const s = await prisma.generalLedgerEntry.aggregate({ where: { accountNumber, matterId: m.id }, _sum: { debit: true, credit: true } });
    return Number(s._sum.debit || 0) - Number(s._sum.credit || 0);
  };
  const both = async () => [await balance(5000), await balance(1010)];
  const add = (amount: number, date = firmDay()) => api('POST', '/expenses', SA, { matterId: m.id, date, category: 'Filing Fee', amount, confirmDuplicate: true });
  const idOf = (r: any) => (r.data.expense || r.data).id;

  await test('Entering, correcting and deleting a cost moves the ledger by exactly that amount', async () => {
    const r = await add(600);
    assert.equal(r.status, 201, r.message);
    assert.deepEqual(await both(), [600, -600]);
    const change = (body: object) => api('PUT', `/expenses/${idOf(r)}`, SA, body);
    assert.equal((await change({ amount: 450.25 })).status, 200);
    assert.deepEqual(await both(), [450.25, -450.25]);
    assert.equal((await change({ vendorName: 'Court' })).status, 200);
    assert.equal((await change({ amount: 700 })).status, 200);
    assert.deepEqual(await both(), [700, -700]);
    assert.ok((await api('DELETE', `/expenses/${idOf(r)}`, SA)).status < 300);
    assert.deepEqual(await both(), [0, 0]);
  });

  await test('Ten costs saved at once are each booked once', async () => {
    const all = await Promise.all(Array.from({ length: 10 }, () => add(10)));
    assert.deepEqual(all.map((r) => r.status), Array(10).fill(201));
    assert.deepEqual(await both(), [100, -100]);
    for (const r of all) await api('DELETE', `/expenses/${idOf(r)}`, SA);
    assert.deepEqual(await both(), [0, 0]);
  });

  await test('A cost entered before this change has no posting, so changing or deleting it books nothing', async () => {
    const old = await prisma.expense.create({
      data: { expenseCode: `OLD-${run}`, matterId: m.id, incurredByUserId: users.super_admin, date: new Date('2026-10-01'), category: 'Old', amount: 80 },
    });
    assert.equal((await api('PUT', `/expenses/${old.id}`, SA, { amount: 90 })).status, 200);
    assert.ok((await api('DELETE', `/expenses/${old.id}`, SA)).status < 300);
    assert.deepEqual(await both(), [0, 0]);
  });

  await test('A receipt from a certified month is booked today, and one from an open month on its own day', async () => {
    await prisma.operatingBankReconciliation.create({
      data: {
        statementDate: new Date('2026-08-31'), glBookBalance: 0, clearedTransactionIds: [], outstandingTransactionIds: [],
        status: 'Certified', preparedByUserId: users.super_admin,
      },
    });
    const dayOf = async (r: any) => {
      assert.equal(r.status, 201, r.message);
      const j = await prisma.generalLedgerJournal.findFirstOrThrow({ where: { sourceType: 'MATTER_EXPENSE', sourceId: idOf(r) } });
      return j.transactionDate.toISOString().slice(0, 10);
    };
    assert.equal(await dayOf(await add(20, '2026-08-10')), firmDay());
    assert.equal(await dayOf(await add(30, '2026-09-10')), '2026-09-10');
  });

  await test('A repaid cost leaves 5000 at zero, and an earned fee from trust is reported and falls away when reversed', async () => {
    const fees = async () => (await api('GET', '/reports/dashboard', SA)).data.financials.uninvoicedTrustFees;
    const start = await fees();
    const dep = await api('POST', '/trust/deposits', BL, { matterId: m.id, amount: 1000, sourceReference: `EL-1-${run}`, purpose: 'Client retainer' });
    assert.equal(dep.status, 201, dep.message);
    const pay = async (amount: number, ref: string, purpose: string) => {
      const r = await api('POST', '/trust/disbursements', BL, {
        matterId: m.id, amount, sourceReference: `${ref}-${run}`, purpose, destinationAccount: 'Operating Account',
      });
      assert.equal(r.status, 201, r.message);
      return r;
    };
    await pay(50, 'EL-2', 'Expense reimbursement');
    assert.equal(await balance(5000), 0);
    assert.equal(await fees(), start);
    await pay(300, 'EL-3', 'Earned fee');
    assert.equal(await fees(), start + 300);
    const tx = await prisma.trustTransaction.findFirstOrThrow({ where: { sourceReference: `EL-3-${run}` } });
    const rev = await api('POST', `/trust/transactions/${tx.id}/reverse`, SA, { reason: 'Entered on the wrong matter' });
    assert.ok(rev.status < 300, rev.message);
    assert.equal(await fees(), start);
  });

  await test('A matter gives the name of its own stage, and none when it has none', async () => {
    const stage = await prisma.workflowStage.create({
      data: { id: `ws-${run}`.slice(0, 50), practiceAreaId: 'pa-civ', stageName: 'Mediation', stageCode: 'MED', stageOrder: 90, requiredFields: [], autoTasks: [] },
    });
    const stageName = async () => {
      const one = (await api('GET', `/matters/${m.id}`, SA)).data;
      const list = (await api('GET', '/matters?limit=100', SA)).data;
      const row = (list.matters || list).find((x: any) => x.id === m.id);
      assert.equal(row.currentStageName, (one.matter || one).currentStageName);
      return row.currentStageName;
    };
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: stage.id } });
    assert.equal(await stageName(), stage.stageName);
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: null } });
    assert.equal(await stageName(), null);
  });

  await finish();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
