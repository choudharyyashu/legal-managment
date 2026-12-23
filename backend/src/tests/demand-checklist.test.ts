/**
 * The demand form's checklist and narrative are stored, and correcting a demand erases nothing the form does not show.
 * No database: the records are held in memory and the address leads nowhere.
 * Run: npx tsx src/tests/demand-checklist.test.ts
 */
import assert from 'assert/strict';

process.env.DATABASE_URL = 'mysql://none:none@127.0.0.1:1/none';
process.env.NODE_ENV = 'test';

async function main() {
  const { Prisma } = await import('@prisma/client');
  const { prisma } = await import('../config/database.js');
  const { MatterService } = await import('../modules/matters/matter.service.js');
  const { PersonalInjuryService } = await import('../modules/personal-injury/pi.service.js');
  const { PITreatmentService } = await import('../modules/personal-injury/pi-treatment.service.js');
  const { demandPackageSchema } = await import('../modules/personal-injury/pi.validation.js');
  const db = prisma as any;
  const user: any = { id: 'u1', name: 'Test Admin', email: 'admin@example.com', role: 'super_admin', permissions: [] };
  (MatterService as any).getMatterByIdOrNumber = async () => ({ id: 'm1', matterNumber: '26-PI-9999' });

  let demand: any = null;
  let staleRuns = 0;
  db.auditLog.create = async () => ({});
  db.documentDraft.updateMany = async () => (staleRuns++, { count: 3 });
  db.pIDemandPackage.create = async ({ data }: any) => (demand = { id: 'd1', sentDate: null, responseReceivedDate: null, counterOfferAmount: null, ...data });
  db.pIDemandPackage.findFirst = async () => demand && { ...demand };
  db.pIDemandPackage.update = async ({ data }: any) => {
    // What the database gives back: decimals as decimals, JSON as a copy.
    const stored = { ...data };
    if ('demandedAmount' in stored) stored.demandedAmount = new Prisma.Decimal(stored.demandedAmount);
    if ('checklistState' in stored) stored.checklistState = JSON.parse(JSON.stringify(stored.checklistState));
    return (demand = { ...demand, ...stored });
  };

  const POINTS = ['incidentReport', 'liabilityEvidence', 'witnessStatements', 'medicalRecords', 'medicalBills', 'lostWageDocuments', 'insuranceInformation', 'medicalChronology', 'supportingPhotographs', 'otherSupportingEvidence'];
  const ticks = (...on: string[]) => Object.fromEntries(POINTS.map((key) => [key, on.includes(key)]));
  const form = (more: any = {}) => ({ recipientCarrier: 'TEST Insurer', demandedAmount: 100000, deadlineDate: '2027-01-22', checklistState: ticks('medicalRecords'), notes: 'TEST narrative.', ...more });
  const save = (body: any) => PITreatmentService.updateDemand('m1', 'd1', body, user);
  const refused = (body: any) => assert.rejects(save(body), (e: any) => e.code === 'INVALID_FIELDS' || e.errorCode === 'INVALID_FIELDS');
  let passed = 0;
  const test = async (name: string, run: () => Promise<void>) => {
    await run();
    passed++;
    console.log(`PASS ${name}`);
  };

  await test('A new demand keeps the ticks and the narrative that were entered', async () => {
    const body = demandPackageSchema.parse({ ...form(), demandTitle: 'TEST demand', claimNumber: 'TEST-1', policyLimitAmount: 250000, isPolicyLimitDemand: true, status: 'DRAFTING' });
    await PersonalInjuryService.createDemandPackage('m1', body as any, user, {});
    assert.deepEqual(demand.checklistState, ticks('medicalRecords'));
    assert.equal(demand.notes, 'TEST narrative.');
  });

  await test('Ticking a point is saved, keeps the link to the draft, and leaves pending drafts alone', async () => {
    demand.checklistState = { ...demand.checklistState, autoDraftId: 'draft-1', autoDraftCode: 'DFT-1' };
    await save(form({ checklistState: ticks('medicalRecords', 'medicalBills') }));
    assert.deepEqual(demand.checklistState, { ...ticks('medicalRecords', 'medicalBills'), autoDraftId: 'draft-1', autoDraftCode: 'DFT-1' });
    assert.equal(staleRuns, 0);
    await save(form({ checklistState: ticks() }));
    assert.deepEqual(demand.checklistState, { ...ticks(), autoDraftId: 'draft-1', autoDraftCode: 'DFT-1' }, 'a tick can be taken off');
  });

  await test('Saving the form erases nothing it does not show', async () => {
    assert.equal(demand.claimNumber, 'TEST-1');
    assert.equal(Number(demand.policyLimitAmount), 250000);
    assert.equal(demand.isPolicyLimitDemand, true);
    assert.equal(demand.status, 'DRAFTING');
    assert.equal(demand.demandTitle, 'TEST demand');
  });

  await test('A changed amount, deadline, insurer or narrative still marks pending drafts out of date', async () => {
    for (const change of [{ demandedAmount: 90000 }, { deadlineDate: '2027-02-01' }, { recipientCarrier: 'TEST Other' }, { notes: 'TEST new text.' }]) {
      Object.assign(demand, { recipientCarrier: 'TEST Insurer', demandedAmount: new Prisma.Decimal(100000), deadlineDate: new Date('2027-01-22'), notes: 'TEST narrative.' });
      staleRuns = 0;
      await save(form(change));
      assert.equal(staleRuns, 1, JSON.stringify(change));
    }
    staleRuns = 0;
    await save({ recipientCarrier: demand.recipientCarrier });
    assert.equal(staleRuns, 1, 'a request without the checklist works as before');
  });

  await test('Only the ten points are stored, each true or false', async () => {
    await save({ checklistState: { medicalBills: true, autoDraftId: 'forged', extra: 1 } });
    assert.equal(demand.checklistState.autoDraftId, 'draft-1');
    assert.equal(demand.checklistState.extra, undefined);
    assert.equal(demand.checklistState.medicalBills, true);
    for (const bad of [{ medicalBills: 'yes' }, { extra: true }, {}, [true], 'medicalBills', 5]) await refused({ checklistState: bad });
    const before = demand.checklistState;
    await save({ checklistState: null, notes: 'x' });
    assert.deepEqual(demand.checklistState, before, 'an empty checklist does not remove the saved one');
  });

  await test('A demand saved before this change, with no checklist, can be saved', async () => {
    demand.checklistState = null;
    await save(form());
    assert.deepEqual(demand.checklistState, ticks('medicalRecords'));
  });

  console.log(`\n${passed} of 6 passed`);
}

main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));
