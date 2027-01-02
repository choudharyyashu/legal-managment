/**
 * The 200-series forms of a company and Form 104, from saved records: what is printed and where, totals, more entries
 * than lines, missing data, and the change after a correction. Made-up names only; no database is used.
 * BK_FORMS_OUT=<folder> keeps the filled-in PDFs for a look.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AFFAIRS, CONTROL } from '../modules/documents/official-forms/company-affairs.js';
import { COMPANY_CREDITOR_PARTS, COMPANY_LINES, COMPANY_PROPERTY, isCompany, PROPERTY_PARTS, PROPERTY_QUESTIONS, RECENT } from '../modules/documents/official-forms/company-lines.js';
import { affairFact, COMPANY_KEYS, COMPANY_QUESTIONS } from '../modules/documents/official-forms/company-questions.js';
import { largestClaims } from '../modules/documents/official-forms/company-forms.js';
import { isAsked, longestAnswer, questionFor, questionsOf } from '../modules/documents/official-forms/bankruptcy-questions.js';
import { attachmentPdf } from '../modules/documents/official-forms/chapter13-plan.js';
import { bankruptcyData, matterFacts } from '../modules/documents/official-forms/form-facts.js';
import { fillForm, openForm } from '../modules/documents/official-forms/form-filler.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';
import { formsOfCase, formsOfCompany } from '../modules/documents/official-forms/official-forms-package.js';
import { fits, OfficialFormsService } from '../modules/documents/official-forms/official-forms.service.js';

let failed = 0;
async function test(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (err: any) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(err?.stack || err).split('\n').slice(0, 12).join('\n     ')}`);
  }
}

const firm = { firmName: 'Test Firm PLLC', primaryPhone: '(801) 555-0100', address: '10 Test Street, Salt Lake City, UT 84101' };
type Claim = [name: string, type: string, amount: number, d: Record<string, string>, more?: Record<string, unknown>];
type Entry = [schedule: string, description: string, amount: number, d: Record<string, string>];
const PRIORITY = 'Priority Unsecured Claims (100% Repaid in Plan)';
const GENERAL = 'Non-Priority General Unsecured';
const plain = { contingent: 'no', unliquidated: 'no', disputed: 'no', insider: 'no' };

function matterOf(facts: Record<string, string>, entries: Entry[], claims: Claim[], more: Record<string, unknown> = {}) {
  const details: Record<string, Record<string, string>> = {};
  const schedules = entries.map(([scheduleCode, description, valueAmount, d], i) => ((details[`s${i}`] = d), { id: `s${i}`, scheduleCode, description, valueAmount, exemptAmount: 0, statutoryExemptionLaw: null }));
  const creditors = claims.map(([creditorName, claimType, claimAmount, d, extra], i) => ((details[`c${i}`] = d), {
    id: `c${i}`, creditorName, claimType, claimAmount, accountNumber: `9000${1000 + i}`, address: `${i + 1} Main St`, city: 'Provo', state: 'UT', zip: '84601', collateralDescription: '', collateralValue: null, isNoticeOnly: false, ...extra,
  }));
  return {
    id: 'm1', matterNumber: 'T-1', clientId: 'c1', practiceAreaId: 'pa-bk',
    responsibleAttorney: { name: 'Alex Tester', email: 'alex@example.test', phone: '801-555-0101', barNumber: '00000', barState: 'UT' },
    client: { name: 'Sample Widgets LLC', clientType: 'Business', email: 'office@example.test', phone: '8015550102', address: '22 Oak Ave, Provo, UT 84601' },
    bankruptcyCase: {
      chapter: 'Chapter 11', caseNumber: '27-20001', courtDistrict: 'District of Utah', debtorType: 'Corporation / LLC', householdSize: 1, monthlyGrossIncome: null, filingDate: new Date('2027-01-05T00:00:00Z'), creditors,
      schedules: [...schedules, { id: 'answers', scheduleCode: 'ANSWERS', valueAmount: 0, description: JSON.stringify({ facts, details }) }],
      ...more,
    },
  } as any;
}
const formOf = (key: string) => OFFICIAL_FORMS.find((f) => f.key === key)!;
async function read(matter: any, key: string, copy = 0, label = '') {
  const data = matterFacts(matter, firm);
  const form = formOf(key);
  const built = OfficialFormsService.build(form, data.facts, data, copy, copy === OfficialFormsService.copiesOf(form, data) - 1);
  const { pdf, refused } = await fillForm(await OfficialFormsService.readBlank(form), built.values, built.prints);
  if (process.env.BK_FORMS_OUT) fs.writeFileSync(path.join(process.env.BK_FORMS_OUT, `${label}${key}${copy ? `_${copy}` : ''}.pdf`), pdf);
  const doc = await openForm(pdf);
  const printed: Array<{ page: number; x: number; y: number; text: string }> = [];
  const shown: Record<string, string> = {};
  for (let n = 1; n <= doc.numPages; n++) for (const a of await (await doc.getPage(n)).getAnnotations()) {
    if (a.subtype === 'FreeText') printed.push({ page: n, x: a.rect[0], y: a.rect[1], text: a.contentsObj.str });
    else if (a.fieldName && a.fieldValue && a.fieldValue !== 'Off') shown[a.fieldName] = String([a.fieldValue].flat()[0]);
  }
  await doc.destroy();
  return { ...built, refused, printed, shown, text: printed.map((p) => p.text) };
}
type Read = Awaited<ReturnType<typeof read>>;
/** The texts that stand at a place, within a few points. */
const at = (r: Read, page: number, x: number, y: number) => r.printed.filter((p) => p.page === page && Math.abs(p.x - x) < 5 && Math.abs(p.y - y) < 6).map((p) => p.text).join(' ');

const DONE = { 'complete.AB': 'yes', 'complete.D': 'yes', 'complete.EF': 'yes', 'complete.G': 'yes', 'complete.H': 'yes' };
/** An answer to every question: the first choice, or a short text of the right shape. */
const filler = (fact: string, label: string) => (/\bein$/.test(fact) ? '00-0000001' : /last4$/.test(fact) ? '4321' : /naics/.test(fact) ? '5411' : /\$|amount|value|balance|debts|assets/i.test(label) ? '1234.50' : /state$/i.test(fact) ? 'UT' : /zip$/i.test(fact) ? '84601' : /date|from$|to$|when$/i.test(fact) ? '01/02/2026' : 'Sample');
const everything = () => {
  const facts: Record<string, string> = { ...DONE, 'case.chapter': '11' };
  for (const key of COMPANY_KEYS) for (const q of questionsOf(key)) if (!facts[q.fact] && !q.long) facts[q.fact] = q.options ? (q.options.find(([v]) => v === 'yes') || q.options[0])[0] : filler(q.fact, q.label);
  return { ...facts, 'co.business': 'none', 'co.declares': 'all' };
};
const property: Entry[] = [
  ['A/B', 'Petty cash', 100.25, { line: 'co-2' }], ['A/B', 'Test Bank', 5000, { line: 'co-3', type: 'Checking', last4: '4321' }],
  ['A/B', 'Invoices', 900, { line: 'co-11a', face: '1000', doubtful: '100' }], ['A/B', '2019 Test Van', 8000, { line: 'co-47', method: 'Dealer price', book: '7000' }],
  ['A/B', 'Parcel 12-345, warehouse', 200000, { line: 'co-55', interest: 'Fee simple', method: 'Appraisal' }],
  ['G', 'Office lease, tenant', 0, { line: 'co-2', name: 'Lease Co', street: '9 Low St', city: 'Ogden', state: 'UT', zip: '84401', term: '12 months' }],
  ['H', 'Guarantor', 0, { line: 'co-2', name: 'Lee Sample', street: '4 High St', city: 'Ogden', state: 'UT', zip: '84401', creditor: 'Van Lender', onD: 'yes' }],
];
const debts: Claim[] = [
  ['Van Lender', 'Secured Claims', 12000, { ...plain, incurred: '05/2022', lien: 'Purchase money', liable: 'yes', shared: 'no' }, { collateralDescription: '2019 Test Van', collateralValue: 8000 }],
  ['Tax Office', PRIORITY, 2000, { ...plain, incurred: '2025', code: '8', basis: 'Taxes', offset: 'no', priorityAmount: '1500' }],
  ['Supply Co', GENERAL, 7000.5, { ...plain, incurred: '2026', basis: 'Trade debt', offset: 'no' }],
  ['Owner Loan', GENERAL, 90000, { ...plain, insider: 'yes', incurred: '2024', basis: 'Loan', offset: 'no' }],
  ['Collector', GENERAL, 0, { part: '2', line: '3.2' }, { isNoticeOnly: true }],
];
const company = (facts: Record<string, string> = everything(), entries = property, claims = debts, more = {}) => matterOf(facts, entries, claims, more);

async function main() {
  await test('only a company debtor gets the 200-series forms, and B 2030 fits both', () => {
    for (const t of ['Corporation / LLC', 'Business', 'Partnership', 'Company', 'Entity', 'LLP', 'Sample Inc.']) assert.ok(isCompany(t), t);
    for (const t of ['Individual', 'Joint', 'Married', '', null, undefined]) assert.ok(!isCompany(t), String(t));
    const bk = OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-bk');
    assert.deepEqual(bk.filter((f) => fits(f, 'Corporation')).map((f) => f.key).sort(), [...COMPANY_KEYS, 'b2030'].sort());
    assert.ok(bk.filter((f) => fits(f, 'Individual')).every((f) => !COMPANY_KEYS.includes(f.key)));
    assert.ok(OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-imm').every((f) => fits(f, undefined)));
  });

  await test('codes, facts and places are unique, and every question reaches a form', () => {
    const codes = COMPANY_PROPERTY.map((l) => l.code);
    assert.equal(new Set(codes).size, codes.length);
    const facts = COMPANY_QUESTIONS.map((q) => q.fact);
    assert.equal(new Set(facts).size, facts.length);
    for (const q of COMPANY_QUESTIONS) {
      assert.ok(Object.keys(q.forms).every((k) => COMPANY_KEYS.includes(k)), q.fact);
      // The chapter is a fact of the case, not a question.
      if (q.when && q.when[0] !== 'case.chapter') assert.ok(questionFor(q.when[0]), `${q.fact} hangs on ${q.when[0]}`);
      assert.equal(longestAnswer(q), q.long ? 8000 : 500);
    }
    const places = [
      ...AFFAIRS.flatMap((a) => [a.none, a.yes, ...a.entries.flat().flatMap((x) => [x.at, ...(x.options || []).map((o) => o[2])])]), ...CONTROL.flat().map((x) => x.at),
    ].filter(Boolean).map((p) => JSON.stringify(p!.slice(0, 3)));
    assert.equal(new Set(places).size, places.length);
    const own = [...COMPANY_PROPERTY.flatMap((l) => l.places.flatMap((p) => Object.values(p))), ...PROPERTY_PARTS.flatMap((p) => [p.no, p.yes, p.total, p.summary]), ...PROPERTY_QUESTIONS.flatMap((q) => [q.no, q.yes]), ...Object.values(RECENT).flatMap((r) => Object.values(r))].map((p) => JSON.stringify(p.slice(0, 3)));
    assert.equal(new Set(own).size, own.length);
  });

  await test('every form of a full case: nothing refused or outside the page, two texts never share a place', async () => {
    for (const key of COMPANY_KEYS) {
      const r = await read(company(), key, 0, 'full_');
      assert.deepEqual(r.refused, [], key);
      assert.ok(r.printed.length > 8, `${key}: ${r.printed.length}`);
      assert.ok(r.printed.every((p) => p.x > 30 && p.x < 590 && p.y > 25 && p.y < 770), key);
      const seen = new Map<string, string>();
      for (const p of r.printed) {
        const spot = `${p.page} ${Math.round(p.x)} ${Math.round(p.y)}`;
        assert.ok(!seen.has(spot), `${key} ${spot}: ${p.text} over ${seen.get(spot)}`);
        seen.set(spot, p.text);
      }
      assert.ok(r.text.some((t) => t.includes('Sample Widgets LLC')), key);
      assert.ok(!r.text.some((t) => /^\/s\/|signed/i.test(t)), `${key}: no signature`);
    }
  });

  await test('petition: address, chapter boxes, ranges and the attorney; the signature stays open', async () => {
    const r = await read(company(), 'b201');
    assert.equal(at(r, 1, 191, 312), '22 Oak Ave');
    assert.equal(at(r, 2, 191, 356), 'X');
    assert.equal(at(r, 4, 191, 640), 'X', '1-49 creditors');
    assert.equal(at(r, 4, 191, 559), 'X', '$100,001-$500,000 assets');
    assert.equal(at(r, 4, 191, 497), 'X', '$100,001-$500,000 liabilities');
    assert.equal(at(r, 5, 204, 654), 'Alex Tester');
    assert.ok(r.open.some((o) => /signature/.test(o)));
    const wrong = await read(company({ ...everything(), 'co.ein': '12-34' }), 'b201');
    assert.ok(wrong.open.some((o) => /Identification Number/.test(o)) && !wrong.text.includes('12-34'));
  });

  await test('schedules and summary add up, and a corrected amount changes both', async () => {
    const s = await read(company(), 'b206sum');
    assert.deepEqual([470, 437, 403, 273, 215, 180, 132].map((y) => at(s, 1, 505, y)), ['200000.00', '14000.25', '214000.25', '12000.00', '2000.00', '97000.50', '111000.50']);
    const ab = await read(company(), 'b206ab');
    assert.equal(at(ab, 8, 509, 302), '214000.25');
    assert.equal(at(ab, 1, 489, 365), '100.25');
    const changed = property.map((e): Entry => (e[1] === 'Invoices' ? [e[0], e[1], 950, e[3]] : e));
    assert.equal(at(await read(company(everything(), changed), 'b206sum'), 1, 505, 403), '214050.25');
    assert.equal(at(await read(company(everything(), changed), 'b206ab'), 8, 509, 302), '214050.25');
  });

  await test('an entry without a line and a list not confirmed keep totals and “No” boxes open', async () => {
    const loose: Entry[] = [...property, ['A/B', 'Unplaced thing', 77, {}]];
    const ab = await read(company(everything(), loose), 'b206ab');
    assert.equal(at(ab, 8, 509, 302), '');
    assert.ok(ab.open.some((o) => /Unplaced thing/.test(o)));
    assert.equal(at(await read(company(everything(), loose), 'b206sum'), 1, 505, 403), '');
    for (const key of COMPANY_KEYS) {
      const empty = await read(matterOf({}, [], [], { chapter: '' }), key);
      assert.ok(!empty.text.includes('X'), `${key} ticks a box without an answer`);
      assert.ok(empty.open.length > 0, `${key} does not say what is missing`);
    }
  });

  await test('property beyond the lines of the form goes to the attachment and counts in the total', async () => {
    const many: Entry[] = Array.from({ length: 6 }, (_, i) => ['A/B', `Van ${i + 1}`, 1000, { line: 'co-47', method: 'Dealer price' }]);
    const r = await read(company(everything(), many), 'b206ab');
    assert.equal(at(r, 5, 496, 297), '6000.00');
    assert.equal(r.attachments!.find((a) => /line 47/.test(a.title))!.rows!.length, 2);
    const long = await read(company({ ...everything(), 'co.sofa.6.1.action': 'A long description '.repeat(12).trim(), 'co.sofa.18.more': 'Second bank, 5 Low St, closed 2026' }), 'b207');
    assert.ok(long.text.some((t) => /See attachment/.test(t)) && long.attachments!.some((a) => a.text!.startsWith('A long description')) && long.attachments!.some((a) => /Second bank/.test(a.text!)));
    assert.equal(at(long, 14, 64, 83), 'X', 'additional pages are attached');
    const doc = await openForm(await attachmentPdf('Sample Widgets LLC', '27-20001', long.attachments!, '207, Statement'));
    const words = (await (await doc.getPage(1)).getTextContent()).items.map((i: any) => i.str).join(' ');
    assert.match(words, /Attachment to Official Form 207, Statement/);
  });

  await test('claims, contracts and codebtors beyond one form: each is printed once over the copies', async () => {
    const d = { ...plain, incurred: '2026', basis: 'Trade debt', offset: 'no', lien: 'Lien', liable: 'no', shared: 'no', code: '8' };
    const many = (n: number, type: string, tag: string, extra = {}): Claim[] => Array.from({ length: n }, (_, i) => [`${tag} ${String(i + 1).padStart(2, '0')}`, type, 10, d, { collateralDescription: 'Goods', collateralValue: 10, ...extra }]);
    const notices: Claim[] = Array.from({ length: 30 }, (_, i) => [`Notice ${String(i + 1).padStart(2, '0')}`, GENERAL, 0, { part: '2', line: '3.1' }, { isNoticeOnly: true }]);
    const entries: Entry[] = [...property.filter((e) => e[0] === 'A/B'), ...Array.from({ length: 14 }, (_, i): Entry => ['G', `Lease ${i + 1}`, 0, { line: 'co-2', name: `Party ${String(i + 1).padStart(2, '0')}` }]), ...Array.from({ length: 16 }, (_, i): Entry => ['H', 'Guarantor', 0, { line: 'co-2', name: `Signer ${String(i + 1).padStart(2, '0')}`, onEF: 'yes' }])];
    const m = company(everything(), entries, [...many(7, 'Secured Claims', 'Bank'), ...many(13, PRIORITY, 'Tax'), ...many(20, GENERAL, 'Shop'), ...notices]);
    for (const [key, tags] of [['b206d', { Bank: 7 }], ['b206ef', { Tax: 13, Shop: 20, Notice: 30 }], ['b206g', { Party: 14 }], ['b206h', { Signer: 16 }]] as Array<[string, Record<string, number>]>) {
      const data = matterFacts(m, firm);
      const copies = OfficialFormsService.copiesOf(formOf(key), data);
      const text: string[] = [];
      for (let c = 0; c < copies; c++) text.push(...(await read(m, key, c, 'many_')).text);
      for (const [tag, n] of Object.entries(tags)) assert.deepEqual(text.filter((t) => new RegExp(`^${tag} \\d\\d$`).test(t)).sort(), Array.from({ length: n }, (_, i) => `${tag} ${String(i + 1).padStart(2, '0')}`), `${key} ${tag}, ${copies} copies`);
    }
  });

  await test('20 largest claims: largest first, no insider, only the unsecured part of a secured claim', async () => {
    const m = company();
    assert.deepEqual(largestClaims(bankruptcyData(m.bankruptcyCase)).claims.map((c) => [c.claim.name, c.unsecured, c.deduction]), [['Supply Co', 7000.5, null], ['Van Lender', 4000, 8000], ['Tax Office', 2000, null]]);
    const r = await read(m, 'b204');
    assert.ok(r.text.includes('Supply Co') && !r.text.includes('Owner Loan') && !r.text.includes('Collector'));
    assert.ok(['12000.00', '8000.00', '4000.00'].every((t) => r.text.includes(t)));
    const unsure = largestClaims(bankruptcyData(company(everything(), property, [['Who Knows', GENERAL, 5, {}]]).bankruptcyCase));
    assert.ok(unsure.open.some((o) => /insider/.test(o)));
    const many = Array.from({ length: 25 }, (_, i): Claim => [`Shop ${i + 1}`, GENERAL, 100 + i, plain]);
    const top = await read(company(everything(), property, many), 'b204', 0, 'twenty_');
    assert.ok(top.text.includes('Shop 25') && top.text.includes('Shop 6') && !top.text.includes('Shop 5'));
  });

  await test('Form 104: 20 entries in their fields, the lien boxes each in its own place', async () => {
    const claims = Array.from({ length: 22 }, (_, i): Claim => (i % 2 ? [`Shop ${i + 1}`, GENERAL, 1000 - i, { ...plain, kind: 'student', contact: `Kim ${i}`, contactPhone: '801-555-0199' }] : [`Bank ${i + 1}`, 'Secured Claims', 2000 - i, { ...plain, disputed: 'yes', contact: 'Lou' }, { collateralDescription: 'Boat', collateralValue: 1000 }]));
    const m = matterOf(DONE, [], claims, { debtorType: 'Individual' });
    m.client = { name: 'Pat Sample', clientType: 'Individual', address: '22 Oak Ave, Provo, UT 84601' };
    const r = await read(m, 'b104', 0, 'ind_');
    assert.deepEqual(r.refused, []);
    assert.equal(r.shown['Creditors Name'], 'Bank 1');
    assert.equal(r.shown['Creditors Name_20'], 'Shop 20');
    assert.equal(r.shown['City_5'], 'Provo');
    assert.equal(r.shown['ZIP Code_12'], '84601');
    assert.equal(r.text.filter((t) => t === 'X').length, 20);
    assert.ok(!r.shown['undefined_38'], 'nothing beside the signature');
    assert.ok(r.open.some((o) => /Bank 1: contact/.test(o)));
  });

  await test('package: the forms of the chapter, and what is undecided', () => {
    const of = (m: any) => formsOfCompany(matterFacts(m, firm).facts);
    const eleven = of(company());
    assert.deepEqual(eleven.keys, ['b201', 'b201a', 'b204', 'b206sum', 'b206ab', 'b206d', 'b206ef', 'b206g', 'b206h', 'b202', 'b207', 'b2030']);
    assert.deepEqual(eleven.undecided, []);
    assert.ok(!of(company(everything(), property, debts, { chapter: 'Chapter 7' })).keys.some((k) => ['b204', 'b201a'].includes(k)));
    assert.ok(of(company(everything(), property, debts, { chapter: 'Chapter 13' })).undecided.some((u) => /cannot file under Chapter 13/.test(u)));
    const person = matterFacts(matterOf(DONE, [], debts, { debtorType: 'Individual' }), firm);
    assert.ok(formsOfCase(person.facts, person.bankruptcy!).keys.includes('b104'));
  });

  await test('details offered for an entry are the ones its form prints', () => {
    for (const l of [...COMPANY_LINES['A/B'], ...COMPANY_LINES.G, ...COMPANY_LINES.H]) assert.ok((l.parts || []).every((p) => p.key && p.label), l.code);
    for (const l of COMPANY_PROPERTY) for (const k of l.needs) assert.ok(l.parts!.some((p) => p.key === k), `${l.code} ${k}`);
    assert.deepEqual(Object.keys(COMPANY_CREDITOR_PARTS).sort(), ['notice', 'priority', 'secured', 'unsecured']);
    const facts = { [affairFact('3')]: 'yes', [affairFact('3', 0, 'reason')]: 'other' };
    assert.ok(isAsked(questionFor(affairFact('3', 0, 'otherReason'))!, facts) && !isAsked(questionFor(affairFact('3', 0, 'otherReason'))!, {}));
  });
  console.log(failed ? `${failed} failed` : 'All passed');
  process.exit(failed ? 1 : 0);
}
main();
