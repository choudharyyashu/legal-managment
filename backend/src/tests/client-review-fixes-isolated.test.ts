/**
 * The defects in the client's review of 27 December 2026, on a real isolated MySQL database over HTTP.
 * Run: TEST_DATABASE_URL=... tsx <this file>. The catalog templates must be imported in that database.
 */
import assert from 'node:assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, users, newClient, newMatter, test, finish, run } = await startIsolated();
  const { attorney: AT, billing: BL, super_admin: SA, paralegal: PL } = tokens;
  await api('POST', '/documents/automations/publish-content', SA, { dryRun: false });
  const elena = await newClient('Elena Zylber');

  const letter = async (day: string, date = '2026-12-15') => {
    const m = await newMatter(elena.id, 'pa-pi', 'Zylber v Kiran');
    await prisma.incident.create({ data: { matterId: m.id, incidentDate: new Date(`${date}T00:00:00Z`), accidentType: 'Motor vehicle', incidentLocation: 'I-15' } });
    await prisma.insurancePolicy.create({
      data: { matterId: m.id, coverageType: 'Liability', insuranceCompany: 'Acme Mutual', insuredName: 'Kiran Apex Transport LLC', claimNumber: 'CLM-8841', adjusterName: 'Sarah Jenkins', status: 'Active' } as any,
    });
    const customOverrides = {
      approvedWording: {
        statement_of_representation: `Heugly & Bludworth represents Elena Zylber regarding the ${day} motor vehicle collision.`,
        contact_with_the_client: 'Please contact our office only.',
        preservation_and_disclosure_requests: 'Please preserve all evidence.',
      },
    };
    const r = await api('POST', '/documents/drafts/generate', AT, { matterId: m.id, templateId: 'CAT-096', allowIncomplete: true, customOverrides });
    assert.equal(r.status, 201, r.message);
    return { m, draft: r.data.draft || r.data };
  };
  const approve = (id: string, token = AT) => api('POST', `/documents/drafts/${id}/approve`, token, {});

  await test('A letter whose body names another accident date is flagged and cannot be approved', async () => {
    const { draft } = await letter('October 15, 2026');
    const flag = draft.missingFieldsFlags.find((f: any) => f.reason === 'SOURCE_DATA_MISMATCH');
    assert.match(flag?.description || '', /October 15, 2026.*December 15, 2026/);
    const r = await approve(draft.id);
    assert.equal(r.status, 422, r.message);
    assert.equal((await prisma.documentDraft.findUniqueOrThrow({ where: { id: draft.id } })).status !== 'Approved', true);
  });

  await test('A draft made before the check existed is stopped by its file', async () => {
    const { draft } = await letter('October 15, 2026');
    // As the older drafts are stored: no flag, nothing known about the typed text
    await prisma.documentDraft.update({ where: { id: draft.id }, data: { missingFieldsFlags: [], status: 'Draft' } });
    const r = await approve(draft.id);
    assert.equal(r.code, 'DOCUMENT_CONTRADICTS_RECORD', r.message);
    assert.match(r.message, /October 15, 2026/);
  });

  await test('The right date is approved; the approver is named, and only permitted roles may approve', async () => {
    const { draft } = await letter('December 15, 2026');
    assert.deepEqual(draft.missingFieldsFlags, []);
    assert.equal((await approve(draft.id, PL)).status, 403);
    assert.equal((await approve(draft.id, BL)).status, 403);
    const r = await approve(draft.id);
    assert.equal(r.status, 200, r.message);
    const name = (await prisma.user.findUniqueOrThrow({ where: { id: users.attorney } })).name;
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'DOCUMENT_DRAFT_APPROVED', resourceId: draft.id } });
    assert.equal(log.userName, name);
    assert.equal(log.userId, users.attorney);
    const version = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: (log.details as any).finalDocumentId } });
    assert.match(version.revisionNotes || '', new RegExp(`by ${name} \\(attorney\\)`));
    assert.equal(await prisma.auditLog.count({ where: { userName: 'SYSTEM', userId: { not: null } } }), 0);
  });

  const month = new Date().toISOString().slice(0, 7);
  const status = async (balance: number, m = month) => {
    const r = await api('GET', `/reconciliation/status?reconciliationMonth=${m}&bankStatementBalance=${balance}&depositsInTransit=0&outstandingChecks=0`, BL);
    assert.equal(r.status, 200, r.message);
    return r.data;
  };
  const certify = (body: object, token = BL) => api('POST', '/reconciliation', token, { reconciliationMonth: month, ...body });
  const clear = (transactionId: string, cleared = true, m = month) =>
    api('PUT', '/reconciliation/clearance', BL, { reconciliationMonth: m, transactionId, cleared });

  await test('Pending trust items count until they are cleared, a typed 0 is refused, and only then can the month be certified', async () => {
    assert.equal((await status(0)).items.length, 0, 'this test needs a database without trust transactions');
    const m = await newMatter(elena.id, 'pa-civ', 'Trust');
    for (const [kind, amount, ref] of [['deposits', 305000, 'D'], ['disbursements', 300000, 'W']] as const) {
      const r = await api('POST', `/trust/${kind}`, BL, { matterId: m.id, amount, sourceReference: `${ref}-1-${run}`, purpose: 'Refund to client' });
      assert.equal(r.status, 201, r.message);
    }
    const s = await status(5000);
    assert.deepEqual([s.depositsInTransit, s.outstandingChecks, s.adjustedBankBalance, s.reconciliationVariance], [305000, 300000, 10000, 5000]);
    assert.equal(s.isBalanced, false);
    assert.equal(s.outstandingItemCount, 2);

    assert.equal((await certify({ bankStatementBalance: 5000, depositsInTransit: 0, outstandingChecks: 0 })).code, 'RECONCILIATION_OUTSTANDING_MISMATCH');
    assert.equal((await certify({ bankStatementBalance: 5000 })).code, 'RECONCILIATION_UNBALANCED');

    const [deposit, payment] = s.items;
    assert.equal((await clear(deposit.id)).status, 200);
    const half = await status(305000);
    assert.deepEqual([half.outstandingChecks, half.reconciliationVariance, half.isBalanced], [300000, 0, true], 'an unpaid check explains the higher bank balance');
    assert.equal((await clear(payment.id)).status, 200);
    const all = await status(5000);
    assert.deepEqual([all.depositsInTransit, all.outstandingChecks, all.isBalanced], [0, 0, true]);
    assert.equal((await clear(payment.id, false)).status, 200);
    assert.equal((await status(5000)).isBalanced, false, 'unticking puts it back');
    await clear(payment.id);

    const done = await certify({ bankStatementBalance: 5000, depositsInTransit: 0, outstandingChecks: 0 });
    assert.equal(done.status, 201, done.message);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'THREE_WAY_RECONCILIATION_AUDITED' }, orderBy: { timestamp: 'desc' } });
    assert.equal((log.details as any).clearedCount, 2);
    assert.notEqual(log.userName, 'SYSTEM');
  });

  await test('An item left open carries into the next month; a cleared one does not; a pending deposit cannot be ticked', async () => {
    const [y, mo] = month.split('-').map(Number);
    const next = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
    const m = await newMatter(elena.id, 'pa-civ', 'Trust two');
    const r = await api('POST', '/trust/deposits', BL, { matterId: m.id, amount: 700, sourceReference: `P-1-${run}`, purpose: 'Retainer', clearanceStatus: 'PENDING' });
    assert.equal(r.status, 201, r.message);
    const id = r.data.transaction.id;
    const s = await status(5000, next);
    assert.deepEqual(s.items.map((i: any) => i.id), [id]);
    assert.equal(s.depositsInTransit, 700);
    assert.equal((await clear(id)).code, 'DEPOSIT_STILL_PENDING');
    assert.equal((await api('POST', `/trust/transactions/${id}/clear`, SA, {})).status < 300, true);
    assert.equal((await clear(id, true, next)).status, 200);
    assert.equal((await status(5000)).depositsInTransit, 700, 'cleared next month, so still open at the end of this one');
    assert.equal((await status(5700, next)).isBalanced, true);
  });

  await finish();
}
main().catch((e) => { console.error(e); process.exit(1); });
