/**
 * Utah median income, immigration fees and lien savings: the three figures the client found wrong.
 * Run on a disposable database only: it creates and removes its own client and matter.
 */
import assert from 'assert';
import { pathToFileURL } from 'url';
import path from 'path';
import { prisma } from '../config/database.js';
import { BankruptcyService } from '../modules/bankruptcy/bankruptcy.service.js';
import { compareWithUtahMedian, findUtahMedian, MEANS_TEST_STATUS, meansTestStatusFor, UTAH_MEDIAN_TABLES } from '../modules/bankruptcy/utah-median-income.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';
import { resolveApprovedLienCents } from '../modules/personal-injury/settlement-calculator.util.js';

const screen = (file: string) => import(pathToFileURL(path.resolve(process.cwd(), '../frontend/src', file)).href);

async function run() {
  // 1. Median figures
  const filed = '2026-12-15';
  assert.deepStrictEqual([1, 2, 3, 4, 5, 7].map((n) => findUtahMedian(n, filed)?.amount), [85650, 95373, 117428, 126150, 137250, 159450]);
  assert.strictEqual(findUtahMedian(1, '2026-11-30')?.amount, 87898, 'the day before the new table');
  assert.strictEqual(findUtahMedian(1, '2026-12-01')?.amount, 85650, 'the first day of the new table');
  assert.strictEqual(findUtahMedian(1, '2025-03-31'), null, 'before the stored tables');
  assert.strictEqual(findUtahMedian(1, '2027-04-01'), null, 'after the newest table must be checked again');

  const status = (monthlyGrossIncome: unknown, householdSize: unknown = 1) => meansTestStatusFor({ householdSize, monthlyGrossIncome, filingDate: filed });
  assert.strictEqual(compareWithUtahMedian({ householdSize: 1, monthlyGrossIncome: 120, filingDate: filed })?.annualizedIncome, 1440);
  assert.strictEqual(status(120), MEANS_TEST_STATUS.below, '$1,440 a year is below the median');
  assert.strictEqual(status(7137.5), MEANS_TEST_STATUS.below, 'equal to the median');
  assert.strictEqual(status(7137.51), MEANS_TEST_STATUS.above, 'just over the median');
  for (const missing of [0, null, undefined, '']) assert.strictEqual(status(missing), MEANS_TEST_STATUS.pending);
  for (const size of [0, null, '']) assert.strictEqual(status(5000, size), MEANS_TEST_STATUS.pending);

  const median = await screen('data/utahMeansTestHelper.js');
  assert.deepStrictEqual(median.UTAH_MEDIAN_TABLES, UTAH_MEDIAN_TABLES, 'the screens use the same tables');
  assert.deepStrictEqual(median.MEANS_TEST_STATUS, MEANS_TEST_STATUS);
  const stale = median.describeMeansTest({ householdSize: 1, monthlyGrossIncome: '120.00', filingDate: `${filed}T00:00:00.000Z`, meansTestStatus: 'Above Median (Form 122A-2 Rebuttal)' });
  assert.strictEqual(stale.status, MEANS_TEST_STATUS.below, 'an old saved result is not shown as the result');
  assert.match(stale.note, /\$85,650/);
  assert.match(stale.note, /saved result was/);
  assert.strictEqual(median.describeMeansTest(null).status, MEANS_TEST_STATUS.pending);
  console.log('   ✓ Median figures, threshold, missing details and old saved results');

  // 2. Immigration fees and editions
  const { USCIS_STANDARD_FORMS, describeFee, getFormByCode } = await screen('data/uscisFormCatalog.js');
  for (const form of USCIS_STANDARD_FORMS) {
    const official = OFFICIAL_FORMS.find((f) => f.number === form.code);
    if (form.agency === 'USCIS') assert.strictEqual(form.editionDate, official?.edition, `${form.code} edition`);
  }
  // Every form the program fills in is in the library, and only the court form is marked as reference.
  assert.deepStrictEqual(USCIS_STANDARD_FORMS.filter((f: any) => !f.referenceOnly).map((f: any) => f.code).sort(), OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-imm').map((f) => f.number).sort());
  assert.deepStrictEqual(USCIS_STANDARD_FORMS.filter((f: any) => f.referenceOnly).map((f: any) => f.code), ['EOIR-42B']);
  assert.strictEqual(describeFee(getFormByCode('I-130')), '$675 on paper, $625 online');
  assert.strictEqual(describeFee(getFormByCode('I-485')), '$1,440 on paper, $1,390 online');
  assert.strictEqual(describeFee(getFormByCode('G-28')), 'No fee ($0)');
  assert.strictEqual(describeFee(getFormByCode('EOIR-42B')), '$1,690 + $30 biometrics');
  console.log('   ✓ Fees and form editions');

  // 3. Lien savings
  const settlement = await screen('utils/settlementCalculations.js');
  const lien = (values: object) => settlement.lienPayoffAndSavings({ assertedAmount: '10000', verifiedAmount: '10000', negotiatedAmount: '0', finalPayoffAmount: '10000', status: 'ASSERTED', ...values });
  assert.deepStrictEqual(lien({ negotiatedAmount: '6500' }), { payoff: 6500, savings: 3500 });
  assert.deepStrictEqual(lien({ negotiatedAmount: '6500', finalPayoffAmount: '6500' }), { payoff: 6500, savings: 3500 });
  assert.deepStrictEqual(lien({}), { payoff: 10000, savings: 0 }, 'nothing negotiated yet');
  assert.deepStrictEqual(lien({ finalPayoffAmount: '0' }), { payoff: 10000, savings: 0 }, 'no payoff recorded is not a full saving');
  assert.deepStrictEqual(lien({ negotiatedAmount: '6500', status: 'Paid & Satisfaction Released' }), { payoff: 6500, savings: 3500 });
  assert.deepStrictEqual(lien({ status: 'WAIVED' }), { payoff: 0, savings: 10000 });
  assert.deepStrictEqual(lien({ status: 'DISPUTED' }), { payoff: 0, savings: 0 });
  const odd = { assertedAmount: 10000, negotiatedAmount: 6500, finalPayoffAmount: 0, status: 'NEGOTIATED' };
  assert.strictEqual(settlement.resolveApprovedLienCents(odd), resolveApprovedLienCents(odd), 'the screen and the server agree');
  console.log('   ✓ Lien payoff and savings');

  // 4. Saving: a changed income, household or filing date works the result out again
  const user: any = await prisma.user.findFirst({ where: { status: 'ACTIVE' } });
  const area = await prisma.practiceArea.findFirst({ where: { id: 'pa-bk' } });
  assert(user && area, 'the test database has a user and the bankruptcy practice area');
  const tag = `MT-${Date.now()}`;
  const client = await prisma.client.create({ data: { name: `Means Test ${tag}`, clientNumber: tag, clientType: 'Individual', email: `${tag}@example.test`, phone: '555-0100' } });
  const matter = await prisma.matter.create({ data: { title: tag, matterNumber: tag, clientId: client.id, practiceAreaId: area!.id, responsibleAttorneyId: user.id, billingType: 'Flat Fee', openDate: new Date(filed) } });
  try {
    const save = (data: object) => BankruptcyService.saveBankruptcyCase(matter.id, data, user);
    let saved = await save({ chapter: 'Chapter 7', householdSize: 1, monthlyGrossIncome: 9000, filingDate: filed });
    assert.strictEqual(saved.meansTestStatus, MEANS_TEST_STATUS.above);
    saved = await save({ monthlyGrossIncome: 120 });
    assert.strictEqual(saved.meansTestStatus, MEANS_TEST_STATUS.below, 'the lower income replaces the old result');
    saved = await save({ notes: 'No figures changed' });
    assert.strictEqual(saved.meansTestStatus, MEANS_TEST_STATUS.below);
    saved = await save({ monthlyGrossIncome: 0 });
    assert.strictEqual(saved.meansTestStatus, MEANS_TEST_STATUS.pending);
    console.log('   ✓ The saved result follows the saved figures');
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 1500)); // the document events of the saves
    await prisma.matter.delete({ where: { id: matter.id } }).catch(() => undefined);
    await prisma.client.delete({ where: { id: client.id } }).catch(() => undefined);
  }
  console.log('ALL PASSED');
}

run().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
