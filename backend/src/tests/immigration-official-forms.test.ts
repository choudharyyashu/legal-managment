/**
 * The 20 USCIS forms and the filing package, with a made-up family matter in which petitioner and sponsor differ.
 * The real blank PDFs are filled in and read back. No database is used.
 */
import assert from 'node:assert/strict';
import PizZip from 'pizzip';
import { prisma } from '../config/database.js';
import { DocumentService } from '../modules/documents/document.service.js';
import { makeImmigrationPackage, previewImmigrationPackage, readProfile, reviewImmigrationPackage, saveProfile, SIGNERS, suggestedForms } from '../modules/documents/official-forms/immigration-package.js';
import { formFields, openForm } from '../modules/documents/official-forms/form-filler.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';
import { formSheet } from '../modules/documents/official-forms/form-sheet.js';
import { immigrationValues, missingOf } from '../modules/documents/official-forms/immigration-forms.js';
import { historyProblems, profileQuestion, tidy } from '../modules/documents/official-forms/immigration-profile.js';
import { editionProblem, OfficialFormsService } from '../modules/documents/official-forms/official-forms.service.js';
import { splitNotes } from '../modules/immigration/immigration-form-data.js';
import { ImmigrationService } from '../modules/immigration/immigration.service.js';
import { MatterService } from '../modules/matters/matter.service.js';
import { answers, firm, matter } from './fixtures/immigration-family.js';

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

// The database, replaced by what the services ask of it.
const docs: any[] = [];
const versions: any[] = [];
const audits: any[] = [];
const p = prisma as any;
const saveNotes = async ({ data }: any) => ((matter.immigrationCase.notes = data.notes), { id: 'ic1' });
(MatterService as any).getMatterByIdOrNumber = async () => matter;
p.matter.findUnique = async () => structuredClone(matter);
p.firmSetting.findUnique = async () => firm;
p.user.findUnique = async () => ({ name: 'Alex Tester' });
p.auditLog.create = async ({ data }: any) => audits.push({ timestamp: new Date(Date.now() + audits.length), ...data });
p.auditLog.findFirst = async ({ where }: any) => [...audits].reverse().find((a) => a.action === where.action) || null;
p.auditLog.count = async ({ where }: any) => audits.filter((a) => a.action === where.action && a.timestamp > where.timestamp.gt).length;
p.$transaction = async (work: any) => work({ $queryRaw: async () => [{ id: 'ic1', notes: matter.immigrationCase.notes }], immigrationCase: { update: saveNotes } });
const ours = (d: any) => /^(Official Form |Immigration Filing: )/.test(d.title);
p.document.findMany = async ({ where }: any) => docs.filter((d) => (where.NOT ? !ours(d) && !d.isPrivileged : where.OR ? ours(d) : where.title.in.includes(d.title)));
p.document.findFirst = async ({ where }: any) => docs.find((d) => d.title === where.title) || null;
(DocumentService as any).createDocument = async (i: any) => (docs.push({ id: `d${docs.length + 1}`, documentCode: `D-${docs.length + 1}`, currentVersion: 'v0', ...i }), docs[docs.length - 1]);
(DocumentService as any).uploadVersion = async (id: string, i: any, _c: any, pdf: Buffer) => {
  const d = docs.find((x) => x.id === id);
  d.currentVersion = `v${versions.filter((v) => v.id === id).length + 1}.0`;
  versions.push({ id, title: d.title, label: d.currentVersion, pdf, ...i });
  return { versionLabel: d.currentVersion };
};
const user: any = { id: 'u1', role: 'attorney', permissions: ['documents:view', 'documents:upload', 'matters:edit'] };
const clerk: any = { ...user, id: 'u2', role: 'paralegal' };

const textOf = async (pdf: Buffer) => {
  const doc = await openForm(pdf);
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) out += (await (await doc.getPage(i)).getTextContent()).items.map((x: any) => x.str + (x.hasEOL ? '\n' : '')).join('') + '\n';
  await doc.destroy();
  return out;
};
/** Everything typed into a PDF form, by field. */
const typed = async (pdf: Buffer): Promise<Record<string, string>> => {
  const doc = await openForm(pdf);
  const out: Record<string, string> = {};
  for (const [name, boxes] of await formFields(doc)) {
    const on = boxes.find((b: any) => b.checkBox && b.fieldValue && b.fieldValue !== 'Off');
    const v = on ? 'X' : boxes[0].checkBox ? '' : String([boxes[0].fieldValue].flat()[0] ?? '');
    if (v) out[name] = v;
  }
  await doc.destroy();
  return out;
};
const latest = (title: string) => versions.filter((v) => v.title.includes(title) && !v.title.endsWith('(additional sheet)')).pop();
const FAMILY = ['g-28', 'i-130', 'i-130a', 'i-485', 'i-765', 'i-131', 'i-864', 'i-864a'];

async function main() {
  await test('before any answer no form is suggested; the questionnaire asks each person in both languages and never for an SSN', async () => {
    const before = await previewImmigrationPackage('m1', user);
    assert.equal(before.forms.length, 20);
    assert.ok(before.forms.every((f) => !f.suggested));
    const q = await readProfile('m1', user);
    assert.deepEqual(q.roles.map((r) => r.role), ['filing', 'petitioner', 'beneficiary', 'sponsor', 'household', 'interpreter', 'preparer', 'attorney']);
    assert.ok(q.roles.every((r) => r.labelEs && r.questions.every((x) => x.label && x.labelEs && x.groupEs && !x.fact.endsWith('.ssn'))));
  });

  await test('answers are kept apart from the notes, and a wrong one is refused', async () => {
    const q = await saveProfile('m1', answers, user);
    assert.equal(q.roles.find((r) => r.role === 'sponsor')!.person, 'Joan Sponsor');
    assert.deepEqual([splitNotes(matter.immigrationCase.notes).notes, (await saveAndRead('Call the client on Friday.')).notes], ['Call the client on Monday.', 'Call the client on Friday.']);
    assert.equal(splitNotes(matter.immigrationCase.notes).answers.facts['beneficiary.birthCity'], 'Alcalá de Henares');
    await assert.rejects(saveProfile('m1', { 'petitioner.birthDate': '02/30/1985' }, user), /date/i);
    await assert.rejects(saveProfile('m1', { 'petitioner.sex': 'other' }, user));
    await assert.rejects(saveProfile('m1', { 'nobody.name': 'x' }, user), /not asked/);
    const log = JSON.stringify(audits);
    assert.ok(log.includes('beneficiary.passport') && !log.includes('XDA123456'), 'the audit log names answers and never shows them');
  });

  await test('the forms follow the attorney’s scenario', async () => {
    const now = await previewImmigrationPackage('m1', user);
    assert.deepEqual(now.forms.filter((f) => f.suggested).map((f) => f.key), FAMILY);
    assert.ok(now.parties.some((x) => x.role === 'Sponsor' && x.name === 'Joan Sponsor (not the petitioner)'));
    const of = (change: Record<string, string>) => Object.keys(suggestedForms({ ...answers, ...change }));
    assert.deepEqual(of({ 'filing.scenario': 'petition', 'filing.relationship': 'child' }), ['g-28', 'i-130']);
    assert.ok(!of({ 'filing.scenario': 'adjustmentOnly' }).includes('i-130'));
    assert.ok(!of({ 'sponsor.householdIncome': '0' }).includes('i-864a'));
    assert.deepEqual(of({ 'filing.scenario': 'other' }), []);
  });

  await test('gaps, overlaps and contradictions are found', () => {
    assert.ok(!historyProblems(answers).some((x) => /Petitioner: .*address/.test(x)), historyProblems(answers).join('; '));
    const wrong = historyProblems({ ...answers, 'petitioner.addr2.to': '08/01/2024', 'beneficiary.addr2.to': '01/01/2024', 'petitioner.birthDate': '01/01/2025' });
    for (const say of [/Petitioner: .*overlap/, /Beneficiary.*: no address between/, /Petitioner: .*before the date of birth/]) assert.ok(wrong.some((x) => say.test(x)), `${say}: ${wrong.join('; ')}`);
  });

  let first: PizZip;
  await test('one filing: eight official forms and five papers of the firm', async () => {
    docs.push({ id: 'ev1', documentCode: 'D-EV', title: 'Marriage certificate', category: 'Primary Civil Document', currentVersion: 'v1.0' }, { id: 'ev2', title: 'Attorney notes', category: 'Evidence', isPrivileged: true });
    const shown = await previewImmigrationPackage('m1', user);
    assert.deepEqual(shown.exhibits.map((e) => e.id), ['ev1']);
    await assert.rejects(makeImmigrationPackage('m1', { forms: [] }, user, {}), /at least one/);
    await assert.rejects(makeImmigrationPackage('m1', { forms: FAMILY, exhibits: ['ev2'] }, user, {}), /not among/);
    assert.equal(versions.length, 0, 'nothing is stored when the request is refused');
    const made = await makeImmigrationPackage('m1', { forms: FAMILY, exhibits: ['ev1'] }, user, {});
    first = new PizZip(made.zip);
    const files = Object.keys(first.files).filter((f) => f.endsWith('.pdf'));
    for (const k of FAMILY) assert.ok(files.includes(`Forms/${k.toUpperCase()}_T-IMM-1.pdf`), k);
    assert.equal(files.filter((f) => f.startsWith('Firm papers')).length, 5);
  });

  await test('petitioner, beneficiary, sponsor and household member each stand in their own place', async () => {
    const all = Object.fromEntries(await Promise.all(FAMILY.map(async (k) => [k, Object.values(await typed(first.file(`Forms/${k.toUpperCase()}_T-IMM-1.pdf`)!.asNodeBuffer() as Buffer))]))) as Record<string, string[]>;
    assert.ok(all['i-864'].includes('Sponsor') && all['i-864'].includes('88 Cedar Ave') && all['i-864'].includes('Provo'));
    assert.ok(!all['i-864'].includes('Petition') && !all['i-864'].includes('Samuel'), 'the petitioner is not on the sponsor’s form');
    assert.ok(all['i-864a'].includes('Peter') && all['i-864a'].includes('Joan Sponsor'));
    for (const k of ['i-130', 'i-130a', 'i-485', 'i-765', 'i-131']) assert.ok(all[k].includes('Núñez de la Peña') && !all[k].includes('88 Cedar Ave'), k);
    assert.ok(all['i-485'].includes('Alcalá de Henares'));
  });

  await test('the papers of the firm say who signs where, what is missing, and that they are no official form', async () => {
    const paper = (name: string) => textOf(first.file(`Firm papers - not official forms/${name}_T-IMM-1.pdf`)!.asNodeBuffer() as Buffer);
    const [cover, signs, missing, index, evidence] = await Promise.all(['Cover_Letter', 'Signature_Instructions', 'Missing_Information', 'Exhibit_Index', 'Evidence_Checklist'].map(paper));
    for (const t of [cover, signs, missing, index, evidence]) assert.match(t, /not an official form/);
    assert.match(cover, /Form I-485.*edition 09\/18\/26/);
    assert.match(cover, /Exhibit A: Marriage certificate/);
    assert.match(signs, /Page 10: Sponsor, Joan Sponsor/);
    assert.match(signs, /Page 22: Interpreter, Inés Traductor/);
    assert.match(signs, /Page 6: Household member, Peter Sponsor/);
    assert.match(missing, /Social Security numbers: never saved/);
    assert.match(index, /D-EV, version v1\.0/);
  });

  await test('the review of an attorney is recorded; a paralegal cannot record one', async () => {
    await assert.rejects(reviewImmigrationPackage('m1', clerk, {}), /Only an attorney/);
    const r = await reviewImmigrationPackage('m1', user, {});
    assert.deepEqual([r!.changed, r!.files.length >= 13], [[], true]);
  });

  await test('a new address of the beneficiary reaches every form with that address and leaves the sponsor alone', async () => {
    const before = Object.fromEntries(FAMILY.map((k) => [k, latest(`Form ${OFFICIAL_FORMS.find((f) => f.key === k)!.number}:`).pdf]));
    const move = { 'beneficiary.street': '900 New Lane', 'beneficiary.city': 'Layton', 'beneficiary.state': 'UT', 'beneficiary.zip': '84040' };
    await saveProfile('m1', move, user);
    assert.ok((await previewImmigrationPackage('m1', user)).review!.changed.some((c) => /Answers were changed/.test(c)));
    await makeImmigrationPackage('m1', { forms: FAMILY, exhibits: ['ev1'] }, user, {});
    for (const k of FAMILY) {
      const v = latest(`Form ${OFFICIAL_FORMS.find((f) => f.key === k)!.number}:`);
      assert.equal(v.label, 'v2.0', k);
      const [old, now] = await Promise.all([typed(before[k]), typed(v.pdf)]);
      const changed = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((n) => old[n] !== now[n]);
      if (k === 'i-864a') assert.deepEqual(changed, [], 'Form I-864A has no address of the beneficiary');
      else assert.ok(changed.length && changed.some((n) => now[n] === '900 New Lane'), `${k}: ${changed.join()}`);
      assert.ok(changed.every((n) => ['900 New Lane', 'Layton', 'UT', '84040', undefined].includes(now[n])), `${k} changed elsewhere: ${changed.map((n) => `${n}=${now[n]}`).join()}`);
      if (k === 'i-864') assert.ok(Object.values(now).includes('88 Cedar Ave'));
    }
    const review = (await previewImmigrationPackage('m1', user)).review!;
    assert.ok(review.changed.some((c) => /I-485.*reviewed v1\.0, now v2\.0/.test(c)), review.changed.join('; '));
  });

  await test('unknown, does not apply and unanswered stay apart, and none of them is printed', async () => {
    await saveProfile('m1', { 'petitioner.parent1.city': '~unknown', 'beneficiary.passport': '~na' }, user);
    const r: any = await OfficialFormsService.fill({ matterId: 'm1', key: 'i-130' }, user);
    assert.ok(r.unknown.some((x: string) => /Petitioner, parent 1/.test(x)));
    assert.ok(r.notApplicable.some((x: string) => /assport/.test(x)));
    assert.ok(!Object.values(await typed(latest('Form I-130:').pdf)).some((v) => v.startsWith('~')));
  });

  await test('a Social Security number is in the copy handed out and nowhere else', async () => {
    const r: any = await OfficialFormsService.fill({ matterId: 'm1', key: 'i-485', answers: { 'beneficiary.ssn': '900-12-3456' } }, user);
    assert.ok(Object.values(await typed(Buffer.from(r.pdfBase64, 'base64'))).some((v) => v.replace(/\D/g, '') === '900123456'));
    assert.ok(!Object.values(await typed(latest('Form I-485:').pdf)).some((v) => v.replace(/\D/g, '').includes('900123456')));
    assert.ok(!JSON.stringify([audits, matter.immigrationCase.notes]).replace(/-/g, '').includes('900123456'));
  });

  await test('the nine other forms are made alone, each with its own party', async () => {
    for (const key of ['i-129', 'i-140', 'i-539', 'i-751', 'n-400', 'i-589', 'i-918', 'i-360', 'i-601']) {
      const r: any = await OfficialFormsService.fill({ matterId: 'm1', key }, user);
      assert.deepEqual(r.notPrinted, [], key);
      const v = Object.values(await typed(latest(`Form ${OFFICIAL_FORMS.find((f) => f.key === key)!.number}:`).pdf));
      assert.ok(v.includes('Núñez de la Peña') && !v.includes('Joan'), `${key}: ${v.slice(0, 40).join(' | ')}`);
    }
  });

  await test('every mapped field exists, is open for typing and is no signature; every signature page is in the instructions', async () => {
    for (const form of OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-imm')) {
      const sheet = await formSheet(form.key, () => OfficialFormsService.readBlank(form));
      const fields = new Map(sheet.fields.map((x) => [x.name, x]));
      const used = [...sheet.texts.map((t) => t.field), ...sheet.picks.map((x) => x.field)];
      assert.deepEqual(used.filter((n) => !fields.has(n) || /sign(ature|ed)|barcode/i.test(n.split('.').pop()!.replace(/^Pt\d+/, ''))), [], form.key);
      assert.ok(sheet.picks.every((x) => fields.get(x.field)!.kind !== 'text'), form.key);
      const told = new Set(SIGNERS[form.key].map(([, page]) => page));
      assert.deepEqual(sheet.signatures.map((s) => s.page).filter((x) => !told.has(x)), [], form.key);
    }
  });

  await test('I-539A and the two I-918 supplements: the firm’s part is printed, the agency’s part and the certification are left open', async () => {
    for (const key of ['i-539a', 'i-918supa', 'i-918supb']) {
      const r: any = await OfficialFormsService.fill({ matterId: 'm1', key }, user);
      assert.deepEqual(r.notPrinted, [], key);
    }
    const supB = Object.values(await typed(latest('Form I-918 Supp. B:').pdf));
    assert.ok(supB.includes('Núñez de la Peña') && !supB.includes('Joan'), supB.slice(0, 30).join(' | '));
    const sheet = await formSheet('i-918supb', () => OfficialFormsService.readBlank(OFFICIAL_FORMS.find((f) => f.key === 'i-918supb')!));
    // The same fields that NOT_OURS in form-sheet.ts leaves to the agency.
    const agency = sheet.fields.filter((f) => /^(?:Part2_|Pt2Line1_CertifyingAgency|Pt2Line2c_|Pt2Line3_|Pt2Line5_|StreetNumberName|AptSteFlrNumber|CityTown|P3_Line4c_Unit|Part5_|Part6_|P5_Line4_faxNumber|Pt1Line13_ApplicantSignature)/.test(f.seg));
    assert.ok(agency.length > 20, String(agency.length));
    const used = new Set([...sheet.questions.flatMap((q) => Object.values(q.fields)), ...sheet.texts.map((t) => t.field), ...sheet.picks.map((p) => p.field)]);
    assert.deepEqual(agency.filter((f) => used.has(f.name)).map((f) => f.seg), []);
  });

  await test('an edition that may no longer be filed stops the whole package before anything is stored', async () => {
    const form = OFFICIAL_FORMS.find((f) => f.key === 'i-765')! as any;
    form.superseded = { on: '2027-01-01', by: '01/01/27' };
    try {
      assert.equal(editionProblem(form, '2026-12-31'), '');
      const n = versions.length;
      await assert.rejects(makeImmigrationPackage('m1', { forms: ['i-130', 'i-765'] }, user, {}), (e: any) => e.code === 'EDITION_NOT_SUPPORTED' || /only edition 01\/01\/27/.test(e.message));
      assert.equal(versions.length, n);
    } finally {
      delete form.superseded;
    }
  });

  const sheetOf = (key: string) => formSheet(key, () => OfficialFormsService.readBlank(OFFICIAL_FORMS.find((f) => f.key === key)!));
  const ending = (values: Map<string, unknown>, end: string) => [...values].find(([k]) => k.endsWith(end))?.[1];

  await test('a student admitted for the duration of status is "D/S" on every form that asks', async () => {
    const q = profileQuestion('beneficiary.stayUntil')!;
    for (const said of ['d/s', 'DS', 'Duration of status']) assert.equal(tidy(q, said), 'D/S');
    const facts = { ...answers, 'beneficiary.stayUntil': 'D/S', 'beneficiary.statusUntil': 'D/S' };
    await saveProfile('m1', { 'beneficiary.stayUntil': 'D/S', 'beneficiary.statusUntil': 'D/S' }, user);
    await assert.rejects(saveProfile('m1', { 'beneficiary.birthDate': 'D/S' }, user), /date/i);
    for (const key of ['i-130', 'i-485', 'i-131', 'i-539']) assert.ok([...immigrationValues(await sheetOf(key), facts).values.values()].includes('D/S'), key);
  });

  await test('the apartment, suite or floor box is the one printed with that word, whatever the PDF calls it', async () => {
    let seen = 0;
    for (const form of OFFICIAL_FORMS.filter((f) => f.practiceAreaId === 'pa-imm')) {
      const sheet = await sheetOf(form.key);
      const doc = await openForm(await OfficialFormsService.readBlank(form));
      const words = new Map<number, any[]>();
      for (const pick of sheet.picks.filter((x) => x.fact.endsWith('.unitType'))) {
        const at = sheet.fields.find((x) => x.name === pick.field)!;
        if (!words.has(at.page)) words.set(at.page, (await (await doc.getPage(at.page)).getTextContent()).items);
        const [x0, y0, x1, y1] = at.rect;
        const near = words.get(at.page)!.flatMap((i) => [...i.str.matchAll(/Apt\.|Ste\.|Flr\./g)].map((m: any) => {
          const [x, y] = [i.transform[4] + (i.width * m.index) / i.str.length, i.transform[5]];
          const beside = Math.abs(y - y0 - 2) < 8 && x > x1 - 3 && x < x1 + 15;
          const away = Math.abs(x + 6 - (x0 + x1) / 2);
          return { word: m[0].slice(0, 3).toLowerCase(), rank: beside ? away : y > y0 && y < y1 + 16 && away < 14 ? 100 + away : Infinity };
        })).filter((w) => w.rank < Infinity).sort((a, b) => a.rank - b.rank)[0];
        assert.equal(near?.word, pick.is, `${form.key}, page ${at.page}, ${at.seg}`);
        seen++;
      }
      await doc.destroy();
    }
    assert.ok(seen > 150, String(seen));
  });

  await test('Form I-864 adds up the assets, and prints no "0.00000000" where nothing was added', async () => {
    const sheet = await sheetOf('i-864');
    const { 'sponsor.cash': _c, 'sponsor.realEstate': _r, 'sponsor.stocks': _s, 'sponsor.assets': _a, ...none } = answers as Record<string, string>;
    const totals = (facts: Record<string, string>) => ['P7_Line4_Total[0]', 'P7_Line9_Total[0]', 'P7_Line10_TotalValueAssets[0]'].map((l) => ending(immigrationValues(sheet, facts).values, l));
    assert.deepEqual(totals(none), ['', '', '']);
    assert.deepEqual(totals({ ...none, 'sponsor.cash': '8500' }), ['8500', '', '8500']);
    const both = { ...none, 'sponsor.cash': '8500', 'sponsor.stocks': '1000.50', 'i-864/P7_Line6_BalanceofAccounts[0]': '$2,000' };
    assert.deepEqual(totals(both), ['9500.5', '2000', '11500.5']);
    assert.deepEqual(totals({ ...both, 'sponsor.realEstate': '~unknown' }), ['', '2000', ''], 'an amount nobody knows cannot be added up');
    assert.ok(!missingOf(sheet, both).unanswered.some((l) => /Total Value of Assets/.test(l)));
  });

  await test('on Form I-485 the two boxes of a question are one yes-or-no question, and the last arrival is told apart', async () => {
    const { questions } = await sheetOf('i-485');
    const arrival = questions.find((q) => q.fact === 'i-485/Pt2Line11_CB')!;
    assert.match(arrival.label, /last arrived/);
    assert.deepEqual(arrival.options!.map(([, l]) => /admitted$|paroled$|without admission|^Other$/.exec(l)?.[0]), ['admitted', 'paroled', 'without admission', 'Other']);
    const pairs = questions.filter((q) => q.options?.length === 2 && q.fields.yes && q.fields.no);
    assert.ok(pairs.length > 80, String(pairs.length));
    const fields = new Map((await sheetOf('i-485')).fields.map((f) => [f.name, f]));
    assert.deepEqual(pairs.filter((q) => /^n/i.test(fields.get(q.fields.yes)!.box.trim()) || /^y/i.test(fields.get(q.fields.no)!.box.trim())).map((q) => q.fact), []);
  });

  await test('on Form I-129 the Yes and No of the training and new-office questions are the boxes printed beside them', async () => {
    const { questions } = await sheetOf('i-129');
    const boxes = (fact: string) => { const q = questions.find((x) => x.fact === `i-129/${fact}`)!; return [q.fields.yes, q.fields.no].map((f) => f.split('.').pop()); };
    assert.deepEqual(boxes('HSec3Line1b'), ['HSec3Line1b_Yes[0]', 'HSec3Line1b_No[0]']);
    assert.deepEqual(boxes('LSec1Line12'), ['LSec1Line12_Yes[0]', 'LSec1Line12_No[0]']);
    assert.deepEqual(boxes('LSec1Line13a'), ['LSec1Line12[1]', 'LSec1Line12[0]']);
    for (const key of ['i-129', 'i-140', 'n-400', 'i-589']) {
      const asked = (await sheetOf(key)).questions.map((q) => q.fact);
      assert.deepEqual(asked.filter((f) => /Button1|USCISOfficer/.test(f)), [], `${key} asks for a button or for the officer`);
    }
  });

  await test('an applicant alone: the spouse and the address, the number of children and the day of permanent residence are asked and printed', async () => {
    const sheet = await sheetOf('n-400');
    const open = (facts: Record<string, string>) => missingOf(sheet, facts).unanswered.filter((l) => /^Beneficiary or applicant, (current spouse|number of children|arrival).*/.test(l) && /spouse|children|status began/.test(l)).map((l) => l.split(': ').pop());
    assert.ok(open({ 'beneficiary.marital': 'married' }).includes('Family name (last name)'), 'a married applicant without a spouse is named as open');
    assert.ok(open({}).some((l) => /date this status began/.test(l!)) && open({}).some((l) => /Number of children/.test(l!)));
    const facts: Record<string, string> = {
      'beneficiary.marital': 'married', 'beneficiary.street': '5 Elm St', 'beneficiary.city': 'Ogden', 'beneficiary.state': 'UT', 'beneficiary.zip': '84401', 'beneficiary.homeSame': 'yes', 'beneficiary.children': '0', 'beneficiary.lprDate': '03/15/2021',
      'beneficiary.spouse.family': 'Placeholder', 'beneficiary.spouse.given': 'Pat', 'beneficiary.spouse.birthDate': '04/05/1985', 'beneficiary.spouse.birthCountry': 'Canada', 'beneficiary.spouse.together': 'yes',
    };
    assert.deepEqual(open(facts), []);
    const typed = async (key: string, f: Record<string, string>) => Object.fromEntries([...immigrationValues(await sheetOf(key), f).values].map(([k, v]) => [k.split('.').pop()!, v]));
    const n400 = await typed('n-400', facts);
    assert.deepEqual([n400['P2_Line6_DateBecamePermanentResident[0]'], n400['P6_Line1_TotalChildren[0]'], n400['P5_Line4a_FamilyName[0]']], ['03/15/2021', '0', 'Placeholder']);
    assert.equal((await typed('i-751', facts))['Pt4Line6_StreetNumberName[0]'], '5 Elm St');
    const apart = { ...facts, 'beneficiary.spouse.together': 'no' };
    const asked = missingOf(await sheetOf('i-751'), apart).unanswered;
    assert.ok(asked.some((l) => /^Beneficiary or applicant, current spouse: Street/.test(l)), 'an address of their own is asked for');
    assert.equal((await typed('i-751', { ...apart, 'beneficiary.spouse.street': '9 Oak Ave' }))['Pt4Line6_StreetNumberName[0]'], '9 Oak Ave');
    const i589 = await typed('i-589', facts);
    assert.equal(i589['ChildrenCheckbox[1]'], true, 'no children');
  });

  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
}

/** The notes as the case screen saves and sees them. */
async function saveAndRead(notes: string) {
  const { immigrationCases } = await import('../modules/immigration/immigration.service.js');
  (immigrationCases as any).save = async () => ({ ...matter.immigrationCase, matterId: 'm1' });
  return ImmigrationService.saveImmigrationCase('m1', { notes }, user);
}
main();
