/**
 * Closing a matter, numbers taken by many people at once, and the court facts on the matter list, on a real database
 * and the real HTTP API. Run with TEST_DATABASE_URL pointing at a local test database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, newClient, newMatter, test, finish, run } = await startIsolated();
  const { super_admin: SA, billing: BL, attorney: AT } = tokens;
  const client = await newClient('Closing');
  const matter = (title: string, area = 'pa-civ') => newMatter(client.id, area, title);
  const close = (id: string, body: object = {}) => api('PATCH', `/matters/${id}/status`, AT, { status: 'Concluded', ...body });
  const row = (id: string) => prisma.matter.findUniqueOrThrow({ where: { id } });
  const today = new Date().toISOString().slice(0, 10);
  const deposit = (matterId: string, ref: string) =>
    api('POST', '/trust/deposits', BL, { matterId, amount: 100, sourceReference: `${ref}-${run}`, purpose: 'Client retainer' });
  const invoice = (matterId: string) =>
    api('POST', '/billing/invoices', BL, {
      clientId: client.id, matterId, issueDate: today, dueDate: '2027-12-31',
      lineItems: [{ itemType: 'FlatFee', description: 'Agreed flat fee', quantity: 1, unitRate: 50 }],
    });

  await test('Money in trust always stops a matter from closing, by both ways of saving', async () => {
    const m = await matter('Trust money');
    assert.equal((await deposit(m.id, 'CL-1')).status, 201);
    for (const r of [await close(m.id), await close(m.id, { confirmOpenItems: true }), await api('PUT', `/matters/${m.id}`, AT, { status: 'Concluded', confirmOpenItems: true })]) {
      assert.deepEqual([r.status, r.code], [409, 'MATTER_HAS_TRUST_BALANCE'], r.message);
      assert.match(r.message, /\$100\.00/);
    }
    assert.deepEqual([(await row(m.id)).status, (await row(m.id)).closeDate], ['Active', null]);
    assert.equal((await api('POST', '/trust/disbursements', BL, { matterId: m.id, amount: 100, sourceReference: `CL-2-${run}`, purpose: 'Refund to client' })).status, 201);
    assert.notEqual((await close(m.id, { confirmOpenItems: true })).status, 409, 'closes once the money is out');
  });

  await test('Open tasks and unpaid invoices are listed, and close only when confirmed', async () => {
    const m = await matter('Open work');
    const t = await api('POST', '/tasks', AT, { title: 'Return the original deed', matterId: m.id, assignedToUserId: m.responsibleAttorneyId, dueDate: '2027-01-05', priority: 'High' });
    assert.ok(t.status < 300, t.message);
    const inv = await invoice(m.id);
    assert.equal(inv.status, 201, inv.message);
    const stopped = await close(m.id);
    assert.deepEqual([stopped.status, stopped.code], [409, 'MATTER_HAS_OPEN_ITEMS']);
    assert.match(stopped.message, /Return the original deed/);
    assert.match(stopped.message, /\$50\.00 due/);
    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { status: 'Concluded' })).code, 'MATTER_HAS_OPEN_ITEMS');
    assert.equal((await row(m.id)).status, 'Active');

    assert.equal((await close(m.id, { confirmOpenItems: true })).status, 200);
    assert.ok((await row(m.id)).closeDate);
    const log = await prisma.auditLog.findFirst({ where: { action: 'MATTER_STATUS_UPDATED', resourceId: m.id }, orderBy: { timestamp: 'desc' } });
    assert.match(JSON.stringify(log), /closedWithOpenItems/, 'the audit log keeps what was left open');

    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { status: 'Concluded', title: `Renamed ${run}` })).status, 200, 'editing a closed matter does not ask again');
    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { status: 'Active' })).status, 200);
    assert.equal((await row(m.id)).closeDate, null, 'reopening clears the closing date');
    assert.equal((await api('PUT', `/matters/${m.id}`, AT, { status: 'Concluded', confirmOpenItems: true })).status, 200);
    assert.ok((await row(m.id)).closeDate, 'the edit form sets the closing date too');
  });

  await test('In its last stage, a matter closes without a question only when the checklist is done', async () => {
    const m = await matter('Last stage');
    await prisma.workflowStage.updateMany({ where: { practiceAreaId: 'pa-civ' }, data: { isActive: false } });
    const stage = await prisma.workflowStage.create({
      data: { id: `st-${run}`, practiceAreaId: 'pa-civ', stageName: `Final ${run}`, stageCode: `FIN-${run}`, stageOrder: 900, requiredFields: ['File archived'], autoTasks: [], isActive: true } as any,
    });
    await prisma.task.deleteMany({ where: { matterId: m.id } });
    await prisma.matter.update({ where: { id: m.id }, data: { currentStageId: stage.id } });
    const r = await close(m.id);
    assert.equal(r.code, 'MATTER_HAS_OPEN_ITEMS');
    assert.match(r.message, /File archived/);
    const tick = await api('POST', `/workflows/matters/${m.id}/checklist/toggle`, AT, { stageId: stage.id, itemText: 'File archived', completed: true });
    assert.ok(tick.status < 300, tick.message);
    assert.equal((await close(m.id)).status, 200);
  });

  await test('Twelve people saving at the same moment all succeed, each with its own number', async () => {
    const ms = await Promise.all([...Array(12).keys()].map((i) => matter(`Crowd ${i}`)));
    const clients = await Promise.all([...Array(12).keys()].map((i) => newClient(`Crowd client ${i}`)));
    const intakes = await Promise.all(
      [...Array(12).keys()].map((i) =>
        api('POST', '/intakes', SA, { prospectiveClient: `Crowd intake ${i}`, email: `crowd.${i}.${run}@iso-firm.example`, phone: '801-555-0100', practiceAreaId: 'pa-civ', adverseParties: 'None', matterSummary: 'A dispute about a contract.' })
      )
    );
    assert.deepEqual(intakes.map((r) => r.status), intakes.map(() => 201), intakes.find((r) => r.status !== 201)?.message);
    assert.deepEqual([new Set(ms.map((m) => m.matterNumber)).size, new Set(clients.map((c) => c.clientNumber)).size], [12, 12]);
    const all = async (label: string, send: (m: any, i: number) => Promise<any>) => {
      const rs = await Promise.all(ms.map(send));
      assert.deepEqual(rs.map((r) => r.status), ms.map(() => 201), `${label}: ${rs.find((r) => r.status !== 201)?.message}`);
      return rs;
    };
    await all('first deposits', (m, i) => deposit(m.id, `CR-${i}`));
    const ledgers = await prisma.trustSubLedger.findMany({ where: { matterId: { in: ms.map((m) => m.id) } } });
    assert.deepEqual(ledgers.map((l: any) => Number(l.balance)), ms.map(() => 100));
    assert.equal(new Set(ledgers.map((l: any) => l.ledgerCode)).size, 12);
    assert.equal(await prisma.trustTransaction.count({ where: { sourceReference: { startsWith: 'CR-', endsWith: run } } }), 12, 'nothing posted twice');

    const invoices = (await all('invoices', (m) => invoice(m.id))).map((r) => r.data.invoice || r.data);
    await all('payments', (_m, i) => api('POST', '/billing/payments', BL, { invoiceId: invoices[i].id, amount: 50, paymentMethod: 'Check', receivedDate: today, transactionReference: `CRP-${i}-${run}` }));
    assert.deepEqual((await prisma.invoice.findMany({ where: { id: { in: invoices.map((v) => v.id) } } })).map((v: any) => Number(v.balanceDue)), ms.map(() => 0));
    await all('time entries', (m) => api('POST', '/time/entries', AT, { matterId: m.id, date: today, hours: 1, activityType: 'Drafting', description: 'Prepared papers' }));
    await all('expenses', (m) => api('POST', '/expenses', SA, { matterId: m.id, date: today, category: 'Filing Fee', amount: 10, vendorName: 'Court' }));
  });

  await test('A real repeat is still refused, not saved a second time', async () => {
    const m = await matter('Repeat');
    const rs = await Promise.all([deposit(m.id, 'RP-7'), deposit(m.id, 'RP-7')]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
    assert.equal(Number((await prisma.trustSubLedger.findUnique({ where: { matterId: m.id } }))?.balance), 100);
  });

  await test('Lists and a single matter carry the court, judge and next date of the Litigation Workspace', async () => {
    const m = await matter('Court');
    const read = async () => {
      const list = await api('GET', `/matters?limit=100&search=${m.matterNumber}`, AT);
      const one = await api('GET', `/matters/${m.id}`, AT);
      const fromList = list.data.find((x: any) => x.id === m.id).court;
      assert.deepEqual((one.data.matter || one.data).court, fromList);
      return fromList;
    };
    assert.deepEqual(await read(), { courtName: null, judge: null, nextDate: null, nextDateType: null });
    const base = `/litigation/matter/${m.id}`;
    await prisma.litigationCase.create({ data: { matterId: m.id, courtName: 'Third District Court', trialDate: new Date('2099-09-01') } });
    for (const [hearingType, hearingDate, status] of [['Old hearing', '2020-01-01', 'Scheduled'], ['Cancelled hearing', '2098-01-01', 'Cancelled'], ['Status conference', '2099-02-02', 'Scheduled']]) {
      assert.ok((await api('POST', `${base}/hearings`, AT, { hearingType, hearingDate, status, judgeName: 'Judge Lee' })).status < 300);
    }
    assert.deepEqual(await read(), { courtName: 'Third District Court', judge: 'Judge Lee', nextDate: '2099-02-02', nextDateType: 'Status conference' });
    const saved = await api('PUT', `/matters/${m.id}`, AT, { nextCourtDate: '2099-01-05' });
    assert.deepEqual([saved.status, (saved.data.matter || saved.data).court?.nextDate], [200, '2099-01-05'], 'a saved matter comes back with its new next date');
  });

  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
