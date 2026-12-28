/**
 * Money, matters and automatic tasks recorded in the evening in Utah must be dated that day, not the UTC day after,
 * and the month must still reconcile. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';
import { addDays, firmDay, firmMoment, firmMonthEnd } from '../utils/firm-time.js';
import { ReconciliationService } from '../modules/reconciliation/reconciliation.service.js';
import { LedgerService } from '../modules/ledger/ledger.service.js';
import { PIWorkflowAutomationService } from '../modules/personal-injury/pi.workflow.js';
import { WorkflowRulesService } from '../modules/workflows/workflow-rules.service.js';

// 6:30 in the evening of November 30 in Utah is already December 1 in UTC.
const EVENING = '2026-12-01T01:30:00.000Z';
const RealDate = Date;

async function at<T>(moment: string, work: () => Promise<T>): Promise<T> {
  const shift = RealDate.parse(moment) - RealDate.now();
  globalThis.Date = class extends RealDate {
    constructor(...args: any[]) {
      super(...((args.length ? args : [RealDate.now() + shift]) as [any]));
    }
    static now() {
      return RealDate.now() + shift;
    }
  } as DateConstructor;
  try {
    return await work();
  } finally {
    globalThis.Date = RealDate;
  }
}

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL } = tokens;
  const client = await newClient('Firm day');
  const a = await newMatter(client.id, 'pa-civ', 'Evening A');
  const b = await newMatter(client.id, 'pa-civ', 'Evening B');
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const month = async (m: string) => {
    const s = await ReconciliationService.calculateLiveStatus({ reconciliationMonth: m, bankStatementBalance: 0 } as any);
    return { clients: s.clientSubledgersTotalBalance, books: s.glTrustLiabilityBalance, items: s.items };
  };
  /** Records in the evening, and gives the rows the database wrote with its own clock the same time. */
  const evening = async (work: () => Promise<any>) => {
    const from = new Date();
    const r = await at(EVENING, work);
    assert.ok(r.status < 300, r.message);
    await prisma.trustTransaction.updateMany({ where: { createdAt: { gte: from } }, data: { createdAt: new Date(EVENING) } });
    await prisma.generalLedgerJournal.updateMany({ where: { createdAt: { gte: from } }, data: { createdAt: new Date(EVENING) } });
    return r;
  };
  const deposit = (ref: string, amount: number) =>
    api('POST', '/trust/deposits', BL, { matterId: a.id, amount, sourceReference: `${ref}-${run}`, purpose: 'Client retainer' });
  const tx = (ref: string) => prisma.trustTransaction.findFirstOrThrow({ where: { sourceReference: `${ref}-${run}` } });

  await test('The firm clock: evenings, winter, summer and the days the clocks change', async () => {
    assert.equal(firmDay(new Date(EVENING)), '2026-11-30');
    assert.equal(firmDay(new Date('2026-07-01T05:59:00Z')), '2026-06-30');
    assert.equal(firmDay(new Date('2026-07-01T06:00:00Z')), '2026-07-01');
    assert.equal(firmMoment('2026-12-30', '09:00').toISOString(), '2026-12-30T16:00:00.000Z');
    assert.equal(firmMoment('2026-07-30', '09:00').toISOString(), '2026-07-30T15:00:00.000Z');
    assert.equal(firmMoment('2027-03-14', '09:00').toISOString(), '2027-03-14T15:00:00.000Z');
    assert.equal(firmMoment('2027-03-14').toISOString(), '2027-03-14T07:00:00.000Z');
    assert.equal(firmMoment('2026-11-01', '09:00').toISOString(), '2026-11-01T16:00:00.000Z');
    assert.equal(firmMonthEnd('2026-12').toISOString(), '2027-01-01T07:00:00.000Z');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  });

  const before = { nov: await month('2026-11'), dec: await month('2026-12') };

  await test('Deposit, payment out, transfer, reversal and returned check are dated November 30', async () => {
    const from = new Date();
    await evening(() => deposit('FD-1', 1000));
    await evening(() => deposit('FD-2', 70));
    await evening(() => deposit('FD-3', 30));
    await evening(() => api('POST', '/trust/disbursements', BL, { matterId: a.id, amount: 100, sourceReference: `FD-4-${run}`, purpose: 'Refund to client' }));
    await evening(() => api('POST', '/trust/transfers', SA, { fromMatterId: a.id, toMatterId: b.id, amount: 200, sourceReference: `FD-5-${run}`, purpose: 'Moved to the second matter' }));
    const [second, third] = [await tx('FD-2'), await tx('FD-3')];
    await evening(() => api('POST', `/trust/transactions/${second.id}/reverse`, SA, { reason: 'Entered on the wrong matter' }));
    await evening(() => api('POST', `/trust/transactions/${third.id}/return`, SA, { reason: 'Returned by the bank' }));
    const journals = await prisma.generalLedgerJournal.findMany({ where: { createdAt: new Date(EVENING) } });
    assert.equal(journals.length, 7, `journals written since ${from.toISOString()}`);
    assert.deepEqual([...new Set(journals.map((j) => day(j.transactionDate)))], ['2026-11-30']);
    const ledger = await prisma.trustSubLedger.findUniqueOrThrow({ where: { matterId: a.id } });
    assert.deepEqual([Number(ledger.balance), day(ledger.lastAuditDate)], [700, '2026-11-30']);
  });

  await test('November still reconciles: client ledgers and books both rise by the same amount', async () => {
    const [nov, dec] = [await month('2026-11'), await month('2026-12')];
    const rise = (x: any, y: any) => [x.clients - y.clients, x.books - y.books].map((n) => Number(n.toFixed(2)));
    assert.deepEqual(rise(nov, before.nov), [900, 900]);
    assert.deepEqual(rise(dec, before.dec), [900, 900]);
    const own = nov.items.filter((i) => i.date === '2026-11-30' && [a.matterNumber, b.matterNumber].includes(i.matterNumber));
    assert.equal(own.length, 8, 'both sides of the transfer, the reversal and the returned check are listed in November');
  });

  await test('Money moved between matters or reversed never counts in two different months', async () => {
    const each = async (ref: string) => (await month('2026-11')).items.filter((i) => i.description.includes(ref)).length;
    assert.equal(await each('Moved to the second matter'), 2);
  });

  await test('An older transfer without the new dates keeps both sides in the month of its journal', async () => {
    const [n0, d0] = [await month('2026-11'), await month('2026-12')];
    const out = await prisma.trustTransaction.findFirstOrThrow({ where: { sourceReference: `FD-5-${run}`, transactionType: 'Transfer Out' } });
    const journal = await prisma.generalLedgerJournal.findFirstOrThrow({ where: { sourceId: out.id } });
    await prisma.generalLedgerJournal.update({ where: { id: journal.id }, data: { transactionDate: new Date('2026-12-01') } });
    const [n1, d1] = [await month('2026-11'), await month('2026-12')];
    assert.deepEqual([n1.clients, n1.books, d1.clients, d1.books], [n0.clients, n0.books, d0.clients, d0.books]);
    await prisma.generalLedgerJournal.update({ where: { id: journal.id }, data: { transactionDate: new Date('2026-11-30') } });
  });

  await test('The transaction list for November includes that evening, December does not', async () => {
    const list = async (m: string) => {
      const r = await api('GET', `/trust/transactions?month=${m}&matterId=${a.id}&limit=100`, SA);
      return (r.data.transactions || r.data.items || r.data).length;
    };
    assert.deepEqual([await list('2026-11'), await list('2026-12')], [7, 0]);
  });

  await test('A month certified on its last evening stays open until midnight in Utah', async () => {
    const certified = (reconciledAt: string) => ({
      threeWayReconciliation: { findUnique: async () => ({ isBalanced: true, reconciledAt: new Date(reconciledAt) }) },
    });
    await LedgerService.assertPeriodOpen('2026-11-30', [1020], certified('2026-12-01T01:30:00Z'));
    await assert.rejects(LedgerService.assertPeriodOpen('2026-11-30', [1020], certified('2026-12-01T07:00:00Z')), /is closed/);
  });

  await test('A stage milestone is at 9:00 in the morning in Utah, on the day its first task is due', async () => {
    const stage = await prisma.workflowStage.create({
      data: { id: `fd-${run}`, practiceAreaId: 'pa-civ', stageName: `Evening stage ${run}`, stageCode: `FD-${run}`, stageOrder: 901, requiredFields: [], autoTasks: [{ title: `Evening task ${run}`, role: 'attorney', dueDays: 3 }], isActive: true } as any,
    });
    const made = await at(EVENING, () => WorkflowRulesService.createStageTasks(a.id, stage, { userId: users.super_admin, userRole: 'super_admin' }));
    assert.deepEqual(made.failed, []);
    const task = await prisma.task.findFirstOrThrow({ where: { title: `Evening task ${run}` } });
    const event = await prisma.calendarEvent.findFirstOrThrow({ where: { title: `Evening stage ${run} Milestone` } });
    assert.equal(day(task.dueDate), '2026-12-03');
    assert.equal(event.startTime.toISOString(), '2026-12-03T16:00:00.000Z');
    assert.equal(event.endTime.toISOString(), '2026-12-03T16:30:00.000Z');
  });

  await test('A matter opened and closed in the evening carries that day', async () => {
    const m = await at(EVENING, () => newMatter(client.id, 'pa-civ', 'Evening matter'));
    const row = () => prisma.matter.findUniqueOrThrow({ where: { id: m.id } });
    assert.equal(day((await row()).openDate), '2026-11-30');
    const closed = await at(EVENING, () => api('PATCH', `/matters/${m.id}/status`, SA, { status: 'Concluded', confirmOpenItems: true }));
    assert.equal(closed.status, 200, closed.message);
    assert.equal(day((await row()).closeDate!), '2026-11-30');
    await api('PUT', `/matters/${m.id}`, SA, { status: 'Active' });
    const edited = await at(EVENING, () => api('PUT', `/matters/${m.id}`, SA, { status: 'Concluded', confirmOpenItems: true }));
    assert.equal(edited.status, 200, edited.message);
    assert.equal(day((await row()).closeDate!), '2026-11-30', 'the edit form too');
  });

  await test('Medical record requests and their tasks count their days from that evening', async () => {
    const m = await newMatter(client.id, 'pa-pi', 'Evening injury');
    const provider = await prisma.medicalProvider.create({ data: { matterId: m.id, providerName: 'Test Clinic', facilityAddress: '1 Clinic Rd', treatmentStartDate: new Date('2026-02-04') } });
    const form = await prisma.document.create({ data: { documentCode: `DOC-${run}`, matterId: m.id, clientId: client.id, title: 'Signed authorization', category: 'Medical' } });
    const request = await prisma.medicalRecordRequest.create({ data: { matterId: m.id, providerId: provider.id, requestCode: `RQ-${run}`, authorizationSigned: true, authorizationDocumentId: form.id, authorizationDate: new Date('2026-02-10') } });
    const sent = await at(EVENING, () => api('PATCH', `/pi/matters/${m.id}/records-requests/${request.id}/status`, SA, { status: 'Sent' }));
    assert.equal(sent.status, 200, sent.message);
    const saved = await prisma.medicalRecordRequest.findUniqueOrThrow({ where: { id: request.id } });
    assert.deepEqual([day(saved.requestSentDate!), day(saved.requestDueDate!)], ['2026-11-30', '2026-12-30']);
    const made = await at(EVENING, () => PIWorkflowAutomationService.onMissingAuthorizationDetected(m, saved, 'Test Clinic', { id: users.super_admin, role: 'super_admin' } as any, {}));
    const task = await prisma.task.findUniqueOrThrow({ where: { id: made.task.id } });
    assert.equal(day(task.dueDate), '2026-12-07');
  });

  await test('Work due today is not overdue or escalated that evening, only the next day', async () => {
    const m = await newMatter(client.id, 'pa-civ', 'Due today');
    const stage = await prisma.workflowStage.create({
      data: { id: `fe-${run}`, practiceAreaId: 'pa-civ', stageName: `Escalation ${run}`, stageCode: `FE-${run}`, stageOrder: 902, requiredFields: [], autoTasks: [], isActive: true } as any,
    });
    await prisma.task.deleteMany({ where: { matterId: m.id } });
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: stage.id } });
    const r = await api('POST', '/tasks', SA, { title: 'Due today', matterId: m.id, assignedToUserId: users.attorney, dueDate: '2026-11-30', priority: 'High' });
    assert.ok(r.status < 300, r.message);
    const rule = await api('POST', '/workflows/rules', SA, { practiceAreaId: 'pa-civ', ruleType: 'ESCALATION', name: `One day late ${run}`, stageId: stage.id, config: { trigger: 'TASK_OVERDUE', days: 1, role: 'attorney', priority: 'Urgent' } });
    assert.ok(rule.status < 300, rule.message);
    const due = async (now: string) => {
      const all: any = await WorkflowRulesService.runEscalations({ practiceAreaId: 'pa-civ', now: Date.parse(now), dryRun: true });
      return all.rules.find((x: any) => x.name === `One day late ${run}`).due;
    };
    assert.deepEqual([await due(EVENING), await due('2026-12-01T18:00:00Z')], [0, 1]);
    const overdue = (now: string) => at(now, () => PIWorkflowAutomationService.processOverdueTasks({ matterId: m.id }, { userId: users.super_admin, userRole: 'super_admin' }));
    assert.equal((await overdue(EVENING)).escalatedCount, 0);
    assert.equal((await overdue('2026-12-01T18:00:00Z')).escalatedCount, 1);
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
