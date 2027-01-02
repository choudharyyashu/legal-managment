/**
 * Bankruptcy forms from saved records: Chapter 7 alone, Chapter 13 with a joint debtor, both sides of the Utah median,
 * missing data, and more entries than the forms have room for. Made-up people only; no database is used.
 * BK_FORMS_OUT=<folder> keeps the filled-in PDFs for a look.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bankruptcyData, matterFacts } from '../modules/documents/official-forms/form-facts.js';
import { boxToTick, fillForm, formFields, openForm } from '../modules/documents/official-forms/form-filler.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';
import { CREDITOR_PARTS, SCHEDULE_LINES } from '../modules/documents/official-forms/bankruptcy-lines.js';
import { isAsked, longestAnswer, questionFor, QUESTIONS, questionsOf } from '../modules/documents/official-forms/bankruptcy-questions.js';
import { attachmentPdf, paidInFull, planWarnings } from '../modules/documents/official-forms/chapter13-plan.js';
import { monthlyAverage } from '../modules/documents/official-forms/bankruptcy-values.js';
import { formsOfCase, mailingMatrix } from '../modules/documents/official-forms/official-forms-package.js';
import { OfficialFormsService } from '../modules/documents/official-forms/official-forms.service.js';

let failed = 0;
async function test(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (err: any) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(err?.message || err).split('\n').slice(0, 14).join('\n     ')}`);
  }
}

const firm = { firmName: 'Test Firm PLLC', primaryPhone: '(801) 555-0100', address: '10 Test Street, Salt Lake City, UT 84101' };
type Entry = [schedule: string, description: string, amount: number, d: Record<string, string>, exempt?: number, law?: string];
type Claim = [name: string, type: string, amount: number, d: Record<string, string>, extra?: Record<string, unknown>];

function matterOf(chapter: string, facts: Record<string, string>, entries: Entry[], claims: Claim[], more: Record<string, unknown> = {}) {
  const details: Record<string, Record<string, string>> = {};
  const schedules = entries.map(([scheduleCode, description, valueAmount, d, exemptAmount = 0, statutoryExemptionLaw = null], i) => {
    details[`s${i}`] = d;
    return { id: `s${i}`, scheduleCode, description, valueAmount, exemptAmount, statutoryExemptionLaw };
  });
  const creditors = claims.map(([creditorName, claimType, claimAmount, d, extra], i) => {
    details[`c${i}`] = d;
    return { id: `c${i}`, creditorName, claimType, claimAmount, accountNumber: `9000${1000 + i}`, address: `${i + 1} Main St`, city: 'Provo', state: 'UT', zip: '84601', collateralDescription: 'Goods', collateralValue: null, isNoticeOnly: false, ...extra };
  });
  return {
    id: 'm1', matterNumber: 'T-1', clientId: 'c1', practiceAreaId: 'pa-bk',
    responsibleAttorney: { name: 'Alex Tester', email: 'alex@example.test', phone: '801-555-0101' },
    client: { name: 'Pat Sample', clientType: 'Individual', email: 'pat@example.test', phone: '8015550102', address: '22 Oak Ave, Provo, UT 84601' },
    bankruptcyCase: {
      chapter, caseNumber: '26-20001', courtDistrict: 'District of Utah', debtorType: 'Individual', householdSize: 1, monthlyGrossIncome: null, filingDate: new Date('2026-12-15T00:00:00Z'), creditors,
      schedules: [...schedules, { id: 'answers', scheduleCode: 'ANSWERS', valueAmount: 0, description: JSON.stringify({ facts, details }) }],
      ...more,
    },
  };
}
const formOf = (key: string) => OFFICIAL_FORMS.find((f) => f.key === key)!;
const dataOf = (matter: any) => matterFacts(matter, firm);

/** The form as a reader of the PDF sees it: text by field, and the meaning of the ticked boxes. */
async function read(matter: any, key: string, copy = 0) {
  const data = dataOf(matter);
  const form = formOf(key);
  const built = OfficialFormsService.build(form, data.facts, data, copy, copy === OfficialFormsService.copiesOf(form, data) - 1);
  const { pdf, refused } = await fillForm(await OfficialFormsService.readBlank(form), built.values, built.prints);
  if (process.env.BK_FORMS_OUT) fs.writeFileSync(path.join(process.env.BK_FORMS_OUT, `${matter.bankruptcyCase.label || 'case'}_${key}${copy ? `_${copy}` : ''}.pdf`), pdf);
  const doc = await openForm(pdf);
  const shown: Record<string, string> = {};
  for (const [name, boxes] of await formFields(doc)) {
    const values = boxes.map((b: any) => String([b.fieldValue].flat()[0] ?? '')).filter((v: string) => v && v !== 'Off');
    if (values.length) shown[name] = values[0];
  }
  const printed: Array<{ page: number; x: number; y: number; text: string }> = [];
  for (let n = 1; n <= doc.numPages; n++) for (const a of await (await doc.getPage(n)).getAnnotations()) if (a.subtype === 'FreeText') printed.push({ page: n, x: a.rect[0], y: a.rect[1], text: a.contentsObj.str });
  const text = printed.map((p) => p.text);
  await doc.destroy();
  return { ...built, shown, refused, text, printed };
}

const COMPLETE = { 'complete.AB': 'yes', 'complete.D': 'yes', 'complete.EF': 'yes', 'complete.G': 'yes', 'complete.H': 'yes', 'complete.I': 'yes', 'complete.J': 'yes' };
const property: Entry[] = [
  ['A/B', 'Parcel 12-345', 300000, { line: '1', street: '22 Oak Ave', city: 'Provo', state: 'UT', zip: '84601', county: 'Utah', kind: 'single', nature: 'fee simple', who: 'd1' }, 40000, 'Law typed by the firm'],
  ['A/B', 'Good condition', 9000, { line: '3', make: 'Test', model: 'Car', year: '2019', mileage: '60000', who: 'd1' }],
  ['A/B', 'Sofa and beds', 800, { line: '6' }, 800, 'Law typed by the firm'],
  ['A/B', 'Test Bank', 250.5, { line: '17-checking' }],
  ['I', 'Test Employer', 4000, { line: '2' }], ['I', 'Payroll taxes', 700, { line: '5a' }],
  ['J', 'Rent', 1200, { line: '4' }], ['J', 'Food', 500.25, { line: '7' }],
  ['G', 'Car lease', 0, { line: '2', name: 'Lease Co', street: '9 Low St', city: 'Ogden', state: 'UT', zip: '84401', vehicleOrGoods: 'yes' }],
  ['H', 'Brother signed', 0, { line: '3', name: 'Lee Sample', street: '4 High St', city: 'Ogden', state: 'UT', zip: '84401', lineD: '2.1' }],
];
const debts: Claim[] = [
  ['Auto Lender', 'Secured Claims', 12000, { kind: 'agreement', who: 'd1', incurred: '2020', intention: 'reaffirm', exempt: 'no' }, { collateralDescription: '2019 Test Car', collateralValue: 9000 }],
  ['Card Co', 'Non-Priority General Unsecured', 3000, { kind: 'other', who: 'd1' }],
  ['School Loans', 'Non-Priority General Unsecured', 5000, { kind: 'student', who: 'd1', disputed: 'yes' }],
  ['Tax Office', 'Priority Unsecured Claims (100% Repaid in Plan)', 2000, { kind: 'taxes', who: 'd1', priorityAmount: '1500' }],
];
const seven = (facts: Record<string, string> = {}, more: Record<string, unknown> = {}) =>
  matterOf('Chapter 7', { 'household.filing': 'single', 'debts.kind': 'consumer', 'cmi.complete': 'yes', 'cmi1.wages': '120', ...COMPLETE, ...facts }, property, debts, { label: 'ch7', ...more });
const thirteen = (facts: Record<string, string> = {}, more: Record<string, unknown> = {}) =>
  matterOf('Chapter 13', {
    'household.filing': 'joint', 'debtor2.given': 'Robin', 'debtor2.family': 'Sample', 'debts.kind': 'consumer', 'cmi.complete': 'yes', 'cmi1.wages': '4000; 4100; 4200; 4300; 4400; 4500', 'cmi2.wages': '6000', ...COMPLETE, ...facts,
  }, [...property, ['I', 'Second Employer', 6000, { line: '2', who: 'd2' }]], debts, { label: 'ch13', householdSize: 2, ...more });

/** A plan that uses every part of Form 113. */
const planCase = (facts: Record<string, string> = {}) => {
  const who = { who: 'both', kind: 'agreement' };
  const m = matterOf('Chapter 13', {
    'household.filing': 'joint', 'debtor2.given': 'Robin', 'debtor2.family': 'Sample', 'cmi.complete': 'yes', 'cmi1.wages': '6000', 'cmi2.wages': '6000', ...COMPLETE,
    'plan.payments': 'payroll', 'plan.refunds': 'supply', 'plan.additional': 'none', 'plan.unsecured': 'percent+remaining', 'plan.liquidation': '350', 'plan.vesting': 'discharge', 'plan.taxReturns': 'yes', 'plan.provisions': 'no', ...facts,
  }, [['G', 'Car lease', 0, { line: '2', name: 'Lease Co', plan: 'assume', planInstallment: '250', planPayer: 'debtor', planArrears: '0', planTreatment: 'No arrearage' }]], [
    ['Home Bank', 'Secured Claims', 210000, { ...who, plan: 'maintain', planInstallment: '1500', planPayer: 'debtor', planArrears: '3000', planMonthly: '100' }, { collateralDescription: 'House, 22 Oak Ave', collateralValue: 300000 }],
    ['Auto Lender', 'Secured Claims', 12000, { ...who, plan: 'value', planSenior: '0', planRate: '6', planMonthly: '300' }, { collateralDescription: '2019 Test Car', collateralValue: 9000 }],
    ['Truck Lender', 'Secured Claims', 20000, { ...who, plan: 'full', planRate: '5.25', planMonthly: '420', planPayer: 'trustee' }, { collateralDescription: '2026 Test Truck', collateralValue: 19000 }],
    ['Judgment Co', 'Secured Claims', 5000, { ...who, kind: 'judgment', plan: 'avoid', planSenior: '0', planExemption: '7000', planLien: 'Judgment 03/02/2025, recorded 03/09/2025, book 12 page 34', planRate: '6', planMonthly: '50' }, { collateralDescription: 'Cabin lot', collateralValue: 8000 }],
    ['Boat Lender', 'Secured Claims', 4000, { ...who, plan: 'surrender' }, { collateralDescription: 'Test boat', collateralValue: 3000 }],
    ['Tax Office', 'Priority Unsecured', 2000, { kind: 'taxes' }],
    ['Support Agency', 'Priority Unsecured', 1500, { kind: 'support', planLess: '900' }],
    ['School Loans', 'Non-Priority General Unsecured', 5000, { kind: 'student', plan: 'maintain', planInstallment: '60', planPayer: 'debtor', planArrears: '120' }],
    ['Cosigned Loan', 'Non-Priority General Unsecured', 1000, { kind: 'other', plan: 'separate', planBasis: 'Cosigned by a relative; paid in full', planAmount: '1000' }],
    ['Card Co', 'Non-Priority General Unsecured', 3000, { kind: 'other' }],
  ], {
    label: 'plan', householdSize: 2,
    chapter13Plan: { planMonths: 60, priorityDebt: 2900, securedArrears: 36000, attorneyFeeBalance: 2500, unsecuredDebt: 10000, unsecuredDividendPct: 5, trusteeFeePct: 10, monthlyPayment: 700 },
  });
  return m;
};

async function main() {
  await test('every field and every tick box named for the bankruptcy forms exists', async () => {
    const problems: string[] = [];
    for (const form of OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-bk' && !f.flat)) {
      const doc = await openForm(await OfficialFormsService.readBlank(form));
      const fields = await formFields(doc);
      for (const q of questionsOf(form.key)) {
        const target = q.forms[form.key];
        const choice = typeof target === 'object' && !Array.isArray(target);
        if (choice) for (const k of Object.keys(target)) if (!q.options?.some(([v]) => v === k)) problems.push(`${form.key} ${q.fact}: no option ${k}`);
        for (const t of (choice ? Object.values(target) : [target]).flat(2)) {
          const [name, wanted, onPage] = t.split('|');
          const boxes = fields.get(name);
          if (!boxes) problems.push(`${form.key} ${q.fact}: no field ${name}`);
          else if (choice && wanted && !boxToTick(boxes, [wanted], Number(onPage) || undefined)) problems.push(`${form.key} ${q.fact}: ${name} has no single box ${wanted}`);
          else if (choice && !wanted && (boxes.length > 1 || !boxes[0].checkBox)) problems.push(`${form.key} ${q.fact}: ${name} is no single tick box`);
          else if (!choice && boxes[0].fieldType !== 'Tx') problems.push(`${form.key} ${q.fact}: ${name} takes no text`);
        }
      }
      await doc.destroy();
    }
    assert.deepEqual(problems, []);
    assert.equal(new Set(QUESTIONS.map((q) => q.fact)).size, QUESTIONS.length);
  });

  await test('an entry on every line of every schedule is printed, and the totals count each once', async () => {
    const who = ['d1', 'd2', 'both', 'other'];
    const entries: Entry[] = [];
    let n = 0;
    for (const [schedule, lines] of Object.entries(SCHEDULE_LINES)) {
      for (const line of lines) {
        for (let i = 0; i < Math.max(1, Math.min(line.slots?.length || 1, 4)); i++) {
          n++;
          const d: Record<string, string> = { line: line.code };
          for (const part of line.parts || []) d[part.key] = part.key === 'who' && part.options!.length === 4 ? who[i % 4] : part.options ? part.options[i % part.options.length][0] : part.key === 'entire' ? '99999' : part.key === 'state' ? 'UT' : part.key === 'zip' ? '84601' : part.key === 'year' ? '2020' : `${part.key} ${n}`;
          entries.push([schedule, `${line.code} #${i + 1}`, 100 + n, d]);
        }
      }
    }
    const matter = matterOf('Chapter 13', { 'household.filing': 'joint', 'debtor2.given': 'Robin', 'debtor2.family': 'Sample', 'debtor2.separate': 'yes', ...COMPLETE }, entries, [], { label: 'all' });
    const unplaced: string[] = [];
    for (const key of ['b106ab', 'b106g', 'b106h', 'b106i', 'b106j', 'b106j-2']) {
      const r = await read(matter, key);
      unplaced.push(...r.refused.map((x) => `${key} ${x.field}: ${x.reason}`));
      if (key !== 'b106ab') continue;
      const all = entries.filter((e) => e[0] === 'A/B');
      assert.equal(r.shown.undefined_167, all.reduce((a, e) => a + e[2], 0).toFixed(2));
      const printed = Object.values(r.shown).join(' | ');
      for (const e of all) if (e[3].line !== '24') assert.ok(printed.includes(e[1]) || e[3].line === '16', `${e[1]} is not on Schedule A/B`);
      assert.deepEqual(r.open.filter((o) => /No room/.test(o)), []);
    }
    assert.deepEqual(unplaced, []);
  });

  await test('Chapter 7: schedules, totals, petition and intention agree', async () => {
    const ab = await read(seven(), 'b106ab');
    assert.deepEqual([ab.shown.undefined_13, ab.shown.undefined_26, ab.shown['15 amount'], ab.shown.undefined_124, ab.shown.undefined_166, ab.shown.undefined_167], ['300000.00', '9000.00', '800.00', '250.50', '10050.50', '310050.50']);
    assert.equal(ab.shown['6 check'], 'yes');
    assert.equal(ab.shown['7 check'], 'no');
    assert.equal(ab.shown['Who has interest in property 4'], 'Debtor 1');
    const sum = await read(seven(), 'b106sum');
    const s = sum.shown;
    assert.deepEqual([s['1a'], s['1b'], s['1c'], s['2'], s['3a'], s['3b'], s['3c'], s['4'], s['5']], ['300000.00', '10050.50', '310050.50', '12000.00', '2000.00', '8000.00', '22000.00', '3300.00', '1700.25']);
    assert.deepEqual([s['8'], s['9a'], s['9b'], s['9d'], s['9g']], ['120.00', '0.00', '2000.00', '5000.00', '7000.00']);
    const i = (await read(seven(), 'b106i')).shown;
    assert.deepEqual([i['Amount 4 Debtor 1'], i['Amount 6 Debtor 1'], i['Amount 7 Debtor 1'], i['Amount 12'], i['Amount 4 Debtor 2']], ['4000.00', '700.00', '3300.00', '3300.00', undefined]);
    const j = (await read(seven(), 'b106j')).shown;
    assert.deepEqual([j['22c'], j['23a'], j['23c'], j['8']], ['1700.25', '3300.00', '1599.75', '0.00']);
    const ef = (await read(seven(), 'b106ef')).shown;
    assert.deepEqual([ef.undefined_2, ef.undefined_3, ef.Total_6e, ef.Total_6f, ef.Total_6i, ef.Total_6j], ['1500.00', '500.00', '2000.00', '5000.00', '3000.00', '8000.00']);
    const b = (await read(seven(), 'b101')).shown;
    assert.ok(b['Chapter 7'] && b['149'] && b['100001500000'] && b['050000_2'] && !b['Chapter 13']);
    const intent = (await read(seven(), 'b108')).shown;
    assert.deepEqual([intent['check1 1a'], intent['check2 1a'], intent['Lessors Name 2a']], ['retain and reaffirmation', 'no', 'Lease Co']);
    for (const key of ['b106c', 'b106d', 'b106g', 'b106h', 'b106dec', 'b107', 'b121', 'b2030', 'b101a', 'b101b', 'b103a', 'b103b', 'b122a-1supp', 'b122a-2']) assert.deepEqual((await read(seven(), key)).refused, [], key);
  });

  await test('Schedule C names a house or a car by what it is, and gives the line of Schedule A/B', async () => {
    const items = property.map((e) => (e[1] === 'Good condition' ? [...e.slice(0, 4), 3000, 'Law typed by the firm'] : e)) as typeof property;
    const { shown } = await read(matterOf('Chapter 7', COMPLETE, items, debts), 'b106c');
    assert.deepEqual([1, 2, 3].map((n) => shown[n === 1 ? 'description' : `description_${n}`]), ['22 Oak Ave, Provo', '2019 Test Car', 'Sofa and beds']);
    assert.deepEqual([shown['Schedule AB'], shown['Schedule AB_2'], shown['Line from']], ['1.1', '3.1', '6']);
    const fields = [...(await formFields(await openForm(await OfficialFormsService.readBlank(formOf('b106c')))))].map(([name, [box]]) => ({ name, page: box.page, rect: box.rect }));
    for (const slot of formOf('b106c').rows![0].slots) {
      const [name, line] = [slot.description, slot.line].map((n) => fields.find((f) => f.name === n)!);
      assert.ok(name.page === line.page && name.rect[1] - line.rect[1] > 10 && name.rect[1] - line.rect[1] < 30, `${slot.line} stands under ${slot.description}`);
    }
  });

  await test('the Utah median of December 15, 2026: below, above, exactly at it, and no answer while data is missing', async () => {
    const low = await read(seven(), 'b122a-1');
    assert.deepEqual([low.shown['12B'], low.shown['13C'], low.shown['14a'], low.shown.CheckBox1], ['1440.00', '85650.00', '12b less or equal to 13', 'No Abuse']);
    const high = await read(seven({ 'cmi1.wages': '9000' }), 'b122a-1');
    assert.deepEqual([high.shown['12B'], high.shown['14a'], high.shown.CheckBox1], ['108000.00', '12b more than 13', 'Presumption of abuse applies']);
    const at = await read(seven({ 'cmi1.wages': '7137.50' }), 'b122a-1');
    assert.deepEqual([at.shown['12B'], at.shown.CheckBox1], ['85650.00', 'No Abuse']);
    for (const [facts, more] of [
      [{ 'cmi.complete': '' }, {}], [{ 'household.filing': '' }, {}], [{ 'cmi1.wages': '4000; 4100' }, {}], [{ 'cmi1.wages': 'about 4000' }, {}],
      [{}, { householdSize: null }],
    ] as any[]) {
      const r = await read(seven(facts, more), 'b122a-1');
      assert.deepEqual([r.shown['14a'], r.shown.CheckBox1, r.shown['13C']], [undefined, undefined, undefined], JSON.stringify([facts, more]));
      assert.ok(r.open.length);
    }
    assert.ok((await read(seven({}, { filingDate: null }), 'b122a-1')).open.some((o) => /median of today/.test(o)));
    assert.equal(monthlyAverage('4000; 4100; 4200; 4300; 4400; 4500'), 4250);
    assert.equal(monthlyAverage('1;2'), null);
  });

  await test('Chapter 13 with a joint debtor: both columns, commitment period and the second debtor', async () => {
    const c = await read(thirteen(), 'b122c-1');
    assert.deepEqual([c.shown.undefined, c.shown.undefined_11, c.shown.undefined_32, c.shown.undefined_40, c.shown['Debtor 2']], ['4250.00', '6000.00', '10250.00', '123000.00', 'Robin Sample']);
    assert.deepEqual([c.shown.check17, c.shown.check2, c.shown.check13], ['17b', '4', '2']);
    const low = await read(thirteen({ 'cmi1.wages': '1000', 'cmi2.wages': '' }), 'b122c-1');
    assert.deepEqual([low.shown.check17, low.shown.check2], ['17a', '3']);
    const two = await read(thirteen({ 'debtor2.ssn4': '4321' }), 'b101');
    assert.deepEqual([two.shown['First name_2'], two.shown['Last name_2'], two.shown.xx_2, two.shown.undefined_6], ['Robin', 'Sample', '4', '1']);
    const i = (await read(thirteen(), 'b106i')).shown;
    assert.deepEqual([i['Amount 4 Debtor 2'], i['Amount 10'], i['Amount 12']], ['6000.00', '9300.00', '9300.00']);
    const d = (await read(thirteen({ 'debtor2.separate': 'yes' }), 'b106j')).shown;
    assert.equal(d.check1a, 'yes');
  });

  await test('the spouse of a debtor who files alone counts, less the marital adjustment', async () => {
    const facts = { 'household.filing': 'together', 'cmi1.wages': '3000', 'cmi2.wages': '6000', 'marital.aPurpose': 'Own debts', 'marital.aAmount': '1000' };
    const r = await read(thirteen(facts), 'b122c-1');
    assert.deepEqual([r.shown.undefined_32, r.shown.undefined_37, r.shown.undefined_38, r.shown.check13], ['9000.00', '1000.00', '8000.00', '3']);
    const apart = await read(seven({ ...facts, 'household.filing': 'separated' }), 'b122a-1');
    assert.equal(apart.shown.Quest11, '3000.00', 'the income of a spouse who lives apart is not counted in Chapter 7');
  });

  await test('an unplaced entry keeps the totals open, and nothing is answered “No” before the list is confirmed', async () => {
    const r = await read(matterOf('Chapter 7', {}, [['A/B', 'Something', 500, {}], ['I', 'Wages', 4000, {}]], []), 'b106ab');
    assert.ok(r.open.some((o) => o.startsWith('Something: $500.00')));
    assert.deepEqual([r.shown.undefined_167, r.shown['7 check']], [undefined, undefined]);
    const s = await read(matterOf('Chapter 7', {}, [['I', 'Wages', 4000, {}]], []), 'b106sum');
    assert.deepEqual(['1c', '3c', '4', '5', '9g'].map((k) => s.shown[k]), [undefined, undefined, undefined, undefined, undefined]);
  });

  await test('claims that do not fit go on continuation copies; each is printed once and the total stands on the last', async () => {
    const many: Claim[] = Array.from({ length: 14 }, (_, i) => [`Card ${String(i + 1).padStart(2, '0')}`, 'Non-Priority General Unsecured', 100 + i, { kind: 'other', who: 'd1' }]);
    const secured: Claim[] = Array.from({ length: 7 }, (_, i) => [`Lien ${i + 1}`, 'Secured Claims', 1000 + i, { kind: 'agreement', who: 'd1' }]);
    const matter = matterOf('Chapter 7', {}, [], [...many, ...secured], { label: 'many' });
    const data = dataOf(matter);
    for (const [key, prefix, count, totalField, total] of [['b106ef', 'Card', 14, 'Total_6j', '1491.00'], ['b106d', 'Lien', 7, 'undefined_24', '7021.00']] as const) {
      const copies = OfficialFormsService.copiesOf(formOf(key), data);
      const seen: string[] = [];
      for (let c = 0; c < copies; c++) {
        const r = await read(matter, key, c);
        seen.push(...Object.entries(r.shown).filter(([k, v]) => k.startsWith('Creditors Name') && v.startsWith(prefix)).map(([, v]) => v));
        assert.equal(r.shown[totalField], c === copies - 1 ? total : undefined, `${key} copy ${c}`);
      }
      assert.equal(copies, key === 'b106ef' ? 4 : 2);
      assert.deepEqual([seen.length, new Set(seen).size], [count, count], key);
    }
  });

  await test('the package holds the forms of the chapter and names what is undecided', () => {
    const of = (m: any) => formsOfCase(dataOf(m).facts, dataOf(m).bankruptcy!);
    const a = of(seven({ 'fee.court': 'full' }));
    assert.deepEqual(a.keys, ['b101', 'b106sum', 'b106ab', 'b106c', 'b106d', 'b106ef', 'b106g', 'b106h', 'b106i', 'b106j', 'b106dec', 'b107', 'b108', 'b122a-1', 'b2030', 'b121']);
    assert.deepEqual(a.undecided, []);
    assert.ok(of(seven({ 'cmi1.wages': '9000' })).keys.includes('b122a-2'));
    assert.ok(of(seven({ 'fee.court': 'waiver', 'rent.judgment': 'yes', 'debts.kind': 'business' })).keys.filter((k) => ['b103b', 'b101a', 'b122a-1supp'].includes(k)).length === 3);
    const b = of(thirteen({ 'debtor2.separate': 'yes', 'fee.court': 'installments' }));
    assert.ok(['b106j-2', 'b103a', 'b122c-1', 'b122c-2', 'b113'].every((k) => b.keys.includes(k)) && !b.keys.includes('b108') && !b.keys.includes('b122a-1'));
    assert.ok(of(thirteen({ 'cmi.complete': '' })).undecided.some((u) => /122C-2/.test(u)));
    assert.ok(of(matterOf('Chapter 11', {}, [], [])).keys.includes('b122b'));
  });

  await test('mailing matrix: each address once, five short plain lines, and an incomplete address is reported', () => {
    const c = (creditorName: string, more: any = {}) => ({ creditorName, address: '1 Main St', city: 'Provo', state: 'UT', zip: '84601', ...more });
    const m = mailingMatrix([c('Card Co'), c('CARD CO.'), c('Crédit “Ünion” of a Very Long Name for the Second Line'), c('No Address', { address: null }), c('One Line', { address: 'PO Box 5\nOgden, UT 84401', city: null, state: null, zip: null })]);
    assert.equal(m.listed, 3);
    const blocks = m.text.trim().split('\r\n\r\n');
    for (const b of blocks) assert.ok(b.split('\r\n').length <= 5 && b.split('\r\n').every((l) => l.length <= 40 && /^[\x20-\x7e]+$/.test(l)), b);
    assert.ok(m.text.includes('PO BOX 5\r\nOGDEN, UT 84401'));
    assert.match(m.problems.join(), /No Address/);
  });

  await test('heading and amounts are printed on the forms the court publishes without fields', async () => {
    const r = await read(thirteen({ 'fee.agreed': '3500', 'fee.received': '1,000', 'fee.paidBy': 'debtor', 'fee.shared': 'no' }), 'b2030');
    for (const t of ['Pat Sample and Robin Sample', '26-20001', '13', '3500.00', '1000.00', '2500.00']) assert.ok(r.text.includes(t), t);
    assert.ok((await read(seven({ 'landlord.name': 'Land Lord' }), 'b101a')).text.includes('Land Lord'));
  });

  await test('Form 122B: both columns with a joint debtor, one column otherwise, nothing added up before the list is confirmed', async () => {
    const facts = {
      'household.filing': 'joint', 'debtor2.given': 'Robin', 'debtor2.family': 'Sample', 'ch11.small': 'no', 'cmi.complete': 'yes', 'cmi1.wages': '5000', 'cmi1.businessGross': '3000', 'cmi1.businessCosts': '1200',
      'cmi1.other': '250', 'cmi.otherSource': 'Book royalty', 'cmi2.wages': '4100;4100;4100;4300;4300;4300', 'cmi2.pension': '900', 'cmi1.socialSecurity': '300',
    };
    const eleven = (more: Record<string, string> = {}) => read(matterOf('Chapter 11', { ...facts, ...more }, [], []), 'b122b');
    const at = (r: Awaited<ReturnType<typeof eleven>>, page: number, y: number) => r.printed.filter((p) => p.page === page && Math.abs(p.y - y) < 6).sort((a, b) => a.x - b.x).map((p) => p.text);
    const both = await eleven();
    assert.deepEqual(at(both, 1, 308), ['5000.00', '4200.00']);
    assert.deepEqual(at(both, 1, 145), ['1800.00', '0.00', '1800.00', '0.00']);
    assert.deepEqual(at(both, 2, 365), ['Book royalty', '250.00', '0.00']);
    assert.deepEqual(at(both, 2, 271), ['7050.00', '5100.00', '12150.00']);
    assert.deepEqual(at(both, 2, 579), ['300.00']);
    assert.ok(both.printed.some((p) => p.text === 'X' && Math.abs(p.y - 461) < 4));
    // The income of a spouse who does not file is not on this form, and the median is not asked.
    const alone = await eleven({ 'household.filing': 'together' });
    assert.deepEqual(at(alone, 2, 271), ['7050.00', '7050.00']);
    assert.deepEqual(at(alone, 1, 308), ['5000.00']);
    const open = await eleven({ 'cmi.complete': '' });
    assert.deepEqual(at(open, 2, 271), []);
    assert.ok(open.open.some((o) => /not confirmed as complete/.test(o)));
    const keys = (small: string) => { const d = dataOf(matterOf('Chapter 11', { 'ch11.small': small }, [], [])); return formsOfCase(d.facts, d.bankruptcy!).keys; };
    assert.ok(keys('no').includes('b122b') && !keys('v').includes('b122b'));
  });

  await test('Chapter 13 plan: every part is printed, and the exhibit adds up', async () => {
    const r = await read(planCase(), 'b113');
    const on = (page: number) => r.printed.filter((p) => p.page === page).map((p) => p.text);
    const has = (page: number, ...want: string[]) => want.forEach((w) => assert.ok(on(page).includes(w), `page ${page}: ${w} in ${on(page).join(' | ')}`));
    const ticked = (page: number, x: number, y: number) => r.printed.some((p) => p.page === page && p.text === 'X' && Math.abs(p.x - x) < 4 && Math.abs(p.y - y) < 4);
    has(1, 'Pat Sample', 'Robin Sample', 'Utah', '26-20001', '700.00', 'month', '60');
    has(2, 'Pat Sample and Robin Sample', '42000.00', 'Home Bank', '1500.00', '3000.00');
    // 12,000 owed, goods worth 9,000, nothing senior: 9,000 secured at 6% and 300 a month.
    has(3, 'Auto Lender', '12000.00', '9000.00', '0.00', '6', '300.00', '9775.66', 'Truck Lender');
    has(4, 'Judgment Co', '5000.00', '7000.00', '12000.00', '8000.00', '4000.00', '1000.00', 'Boat Lender');
    has(5, '10', '4200.00', '2500.00', '2000.00', '5', 'X');
    has(7, 'Lease Co');
    assert.ok(ticked(1, 450, 256) && ticked(1, 450, 228) && ticked(1, 450, 199), 'boxes of Part 1');
    assert.ok(!ticked(1, 510, 256) && ticked(4, 211, 297) && !ticked(4, 211, 333), 'a part of the lien is avoided');
    assert.ok(on(7).join(' ').includes('attachment') && r.attachments!.some((a) => /8\.1/.test(a.title) && /incorporated by reference/.test(a.text!) && /60 months/.test(a.text!) && /retains its lien/.test(a.text!)));
    const last = on(9);
    assert.equal(last.length, 11, last.join());
    assert.equal(last.slice(0, 10).reduce((n, x) => n + Math.round(Number(x) * 100), 0), Math.round(Number(last[10]) * 100));
    assert.ok(r.open.some((o) => /Local Form 2083-2/.test(o)) && !r.open.some((o) => /^Exhibit/.test(o)), r.open.join('\n'));
  });

  await test('Chapter 13 plan: one changed balance changes the row, the exhibit and the warnings', async () => {
    const before = await read(planCase(), 'b113');
    const changed = planCase();
    changed.bankruptcyCase.creditors.find((c) => c.creditorName === 'Truck Lender')!.claimAmount = 21000;
    const after = await read(changed, 'b113');
    const at = (r: typeof before, page: number) => r.printed.filter((p) => p.page === page).map((p) => p.text);
    assert.ok(at(before, 3).includes('20000.00') && at(after, 3).includes('21000.00'));
    assert.notDeepEqual(at(before, 9), at(after, 9));
    assert.deepEqual([1, 2, 4, 5, 6, 7, 8].map((p) => at(before, p)), [1, 2, 4, 5, 6, 7, 8].map((p) => at(after, p)));
    const warned = (m: any) => planWarnings(bankruptcyData(m.bankruptcyCase)).join();
    assert.notEqual(warned(planCase()), warned(changed));
  });

  await test('Chapter 13 plan: missing terms stay empty and are named; “None” needs a complete list', async () => {
    const r = await read(thirteen({ 'complete.EF': '' }), 'b113');
    assert.ok(r.text.includes('Pat Sample') && !r.text.includes('0.00'));
    assert.equal(r.printed.filter((p) => p.page === 9).length, 0);
    for (const o of [/Save the Chapter 13 plan/, /Auto Lender: choose its place/, /Car lease|Lease Co/, /§ 2\.2/, /§ 5\.1/, /§ 7\.1/, /Exhibit: lines/]) assert.ok(r.open.some((x) => o.test(x)), String(o));
    // Only the priority claim that is saved is ticked.
    assert.deepEqual(r.printed.filter((p) => p.page >= 2 && p.page <= 6 && p.text === 'X').map((p) => [p.page, Math.round((p.y - 1) / 10)]), [[5, 52]]);
  });

  await test('Chapter 13 plan: more claims than rows go to an attachment, and nothing leaves its column', async () => {
    const many = planCase();
    const extra = many.bankruptcyCase.creditors.find((c) => c.creditorName === 'Auto Lender')!;
    const answers = many.bankruptcyCase.schedules.find((s: any) => s.scheduleCode === 'ANSWERS')!;
    const saved = JSON.parse(answers.description);
    for (const i of [1, 2, 3]) {
      many.bankruptcyCase.creditors.push({ ...extra, id: `x${i}`, creditorName: `Additional Finance Company of the Mountain West Number ${i}` });
      saved.details[`x${i}`] = saved.details[extra.id];
    }
    answers.description = JSON.stringify(saved);
    const r = await read(many, 'b113');
    assert.equal(r.attachments!.find((a) => /3\.2/.test(a.title))!.rows!.length, 2);
    assert.ok(r.text.some((t) => /^2 more: see the attachment/.test(t)));
    const pdf = await attachmentPdf('Pat Sample', '26-20001', r.attachments!);
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    if (process.env.BK_FORMS_OUT) fs.writeFileSync(path.join(process.env.BK_FORMS_OUT, 'plan_attachment.pdf'), pdf);
  });

  await test('only the free texts of the plan may be long', () => {
    assert.deepEqual(['plan.provisionsText', 'plan.additionalText', 'plan.liquidation'].map((k) => longestAnswer(questionFor(k))), [8000, 8000, 500]);
  });

  await test('interest on a claim paid by the plan', () => {
    assert.equal(paidInFull(1200, 0, 100, 60), 1200);
    assert.equal(paidInFull(1200, 0, null, 60), 1200);
    assert.equal(paidInFull(1000, 12, 1010, 60), 1010);
    assert.equal(paidInFull(1000, 12, 10, 60), null, 'only the interest is paid');
    assert.equal(paidInFull(6001, 0, 100, 60), null, 'longer than the plan');
    assert.equal(paidInFull(1000, 6, null, 60), null);
  });

  await test('a question behind another answer is not printed after that answer changes', () => {
    const q = QUESTIONS.find((x) => x.fact === 'sole.name')!;
    assert.deepEqual([isAsked(q, { 'sole.owner': 'yes' }), isAsked(q, { 'sole.owner': 'no' })], [true, false]);
    assert.ok(Object.values(CREDITOR_PARTS).every((parts) => new Set(parts.map((p) => p.key)).size === parts.length));
  });

  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
}
main();
