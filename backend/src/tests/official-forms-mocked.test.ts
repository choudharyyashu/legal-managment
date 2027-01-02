/**
 * Official forms: fills in the real blank PDFs with made-up data and reads them back. No database is used.
 * OFFICIAL_FORMS_OUT=<folder> also keeps the filled-in files for a look.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../config/database.js';
import { DocumentService } from '../modules/documents/document.service.js';
import { matterFacts, splitAddress, splitName } from '../modules/documents/official-forms/form-facts.js';
import { fillForm, formFields, openForm } from '../modules/documents/official-forms/form-filler.js';
import { OFFICIAL_FORMS } from '../modules/documents/official-forms/form-library.js';
import { OfficialFormsService } from '../modules/documents/official-forms/official-forms.service.js';
import { labelFor } from '../modules/documents/official-forms/immigration-forms.js';
import { MatterService } from '../modules/matters/matter.service.js';

let failed = 0;
async function test(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (err: any) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(err?.message || err).split('\n').slice(0, 12).join('\n     ')}`);
  }
}

const firm = { firmName: 'Test Firm PLLC', primaryPhone: '(801) 555-0100', address: '10 Test Street, Salt Lake City, UT 84101' };
const attorney = { name: 'Alex Tester', email: 'alex@example.test', phone: '801-555-0101' };
const base = { id: 'm1', matterNumber: 'T-1', clientId: 'c1', responsibleAttorney: attorney };
const creditor = (n: number, claimType: string, extra: any = {}) => ({
  creditorName: `${claimType} ${n}`, claimType, accountNumber: '4111-2222-3333-987' + n, claimAmount: 1000 + n, address: `${n} Main St`, city: 'Provo', state: 'UT', zip: '84601', collateralDescription: null, collateralValue: null, isNoticeOnly: false, ...extra,
});
const bankruptcy: any = {
  ...base, practiceAreaId: 'pa-bk',
  client: { name: 'Pat Sample', clientType: 'Individual', email: 'pat@example.test', phone: '8015550102', address: '22 Oak Ave, Provo, UT 84601' },
  bankruptcyCase: {
    chapter: 'Chapter 13', caseNumber: '26-20001', courtDistrict: 'District of Utah', debtorType: 'Individual',
    creditors: [
      creditor(1, 'Secured', { claimAmount: 9000, collateralDescription: '2019 Test Car', collateralValue: 7500 }),
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => creditor(n, 'Non-Priority General Unsecured')),
      creditor(8, 'Priority Tax'), creditor(9, 'Priority Tax', { isNoticeOnly: true }),
    ],
    schedules: [
      { scheduleCode: 'A/B', description: 'Household goods', valueAmount: 800, exemptAmount: 800, statutoryExemptionLaw: 'Law typed by the firm' },
      { scheduleCode: 'C', description: 'Household goods', valueAmount: 800, exemptAmount: 800, statutoryExemptionLaw: 'Law typed by the firm' },
      { scheduleCode: 'I', description: 'Wages', valueAmount: 4000, exemptAmount: 0 },
      { scheduleCode: 'G', description: 'Apartment lease', valueAmount: 0, exemptAmount: 0 },
    ],
  },
};
const immigration: any = {
  ...base, practiceAreaId: 'pa-imm',
  client: { name: 'Sam Petition', clientType: 'Individual', email: 'sam@example.test', phone: '8015550103', address: '5 Elm St, Ogden, UT 84401' },
  immigrationCase: {
    beneficiaryName: 'Lee Benefit', beneficiaryDob: new Date('1990-02-03T00:00:00Z'), alienRegistrationNum: 'A12345678', usCISOnlineAccountNum: '1234-5678-9012',
    countryOfCitizenship: 'Canada', countryOfBirth: 'Canada', classOfAdmission: 'B2', currentImmigrationStatus: 'B-2 visitor', i94Number: '123456789A1',
    parties: [
      { name: 'Sam Petition', relationshipRole: 'Petitioner', citizenship: 'United States' },
      { name: 'Lee Benefit', relationshipRole: 'Beneficiary', address: '7 Pine Rd, Ogden, UT 84401', phone: '801 555 0104', email: 'lee@example.test', entryDate: new Date('2024-05-06T00:00:00Z') },
      { name: 'Chris House', relationshipRole: 'Household Member', address: '7 Pine Rd, Ogden, UT 84401' },
    ],
  },
};
const dataOf = (area: string) => matterFacts(area === 'pa-bk' ? bankruptcy : immigration, firm);

async function main() {
  const wanted = OFFICIAL_FORMS.map((f) => f.key);

  await test('59 forms; each file is the checked one and shows the edition in the list', async () => {
    assert.equal(new Set(wanted).size, 59);
    for (const form of OFFICIAL_FORMS) {
      const doc = await openForm(await OfficialFormsService.readBlank(form));
      const text = (await (await doc.getPage(1)).getTextContent()).items.map((i: any) => i.str).join('').replace(/\s+/g, '');
      assert.ok(text.includes(form.edition), `${form.number}: ${form.edition} is not printed on page 1`);
      await doc.destroy();
    }
  });

  await test('every field in the list exists once, is open for typing and is no signature', async () => {
    const problems: string[] = [];
    for (const form of OFFICIAL_FORMS) {
      const doc = await openForm(await OfficialFormsService.readBlank(form));
      const fields = await formFields(doc);
      const text = [...Object.values(form.fields).flat(), ...(form.rows || []).flatMap((r) => r.slots.flatMap((s) => Object.entries(s).filter(([k]) => k !== 'hasExempt').map(([, v]) => v)))];
      const ticks = [...(form.checks || []).map((c) => c.field), ...(form.rows || []).flatMap((r) => r.slots.map((s) => s.hasExempt).filter(Boolean))];
      if (new Set([...text, ...ticks]).size !== text.length + ticks.length) problems.push(`${form.key}: a field is used twice`);
      for (const n of text) if (!['Tx', 'Ch'].includes(fields.get(n)?.[0].fieldType)) problems.push(`${form.key}: ${n} is no text field`);
      for (const n of ticks) if (!fields.get(n)?.[0].checkBox) problems.push(`${form.key}: ${n} is no tick box`);
      for (const n of [...text, ...ticks]) if (/sign|barcode/i.test(n)) problems.push(`${form.key}: ${n}`);
      await doc.destroy();
    }
    assert.deepEqual(problems, []);
  });

  await test('each form is filled in and reads back the same; every other field, page and the protection stay as they were', async () => {
    // The forms of a company are filled in company-official-forms.test.ts, with a company case.
    for (const form of OFFICIAL_FORMS.filter((f) => f.debtor !== 'company')) {
      const data = dataOf(form.practiceAreaId);
      if (data.facts['beneficiary.name']) await OfficialFormsService.addAnswers(form, immigration, data);
      const blank = await OfficialFormsService.readBlank(form);
      const { values, prints } = OfficialFormsService.build(form, data.facts, data);
      const { pdf, filled, refused } = await fillForm(blank, values, prints);
      assert.deepEqual(refused, [], form.key);
      // I-539A and Supplement A take their answers only from the questions of the form, so the test fixture leaves them empty.
      assert.ok(filled.length + prints.length >= 3 || ['i-539a', 'i-918supa'].includes(form.key), `${form.key}: ${filled.length}`);
      if (process.env.OFFICIAL_FORMS_OUT) fs.writeFileSync(path.join(process.env.OFFICIAL_FORMS_OUT, `${form.key}.pdf`), pdf);
      const [before, after] = [await openForm(blank), await openForm(pdf)];
      const [old, now] = [await formFields(before), await formFields(after)];
      assert.equal(after.numPages, before.numPages);
      assert.deepEqual(await after.getPermissions(), await before.getPermissions());
      assert.equal(now.size, old.size);
      for (const [name, boxes] of now) {
        // One name can stand for several tick boxes: the one that is ticked shows its own meaning.
        const ticked = boxes.find((b: any) => b.checkBox && b.fieldValue && b.fieldValue !== 'Off');
        const value = [(ticked || boxes[0]).fieldValue].flat()[0] ?? '';
        const given = values.get(name);
        if (typeof given === 'object' && 'tick' in given) {
          assert.ok(ticked, `${form.key} ${name} is not ticked`);
          continue;
        }
        const expected = given !== undefined ? (typeof given === 'object' ? given.text : given) : [old.get(name)![0].fieldValue].flat()[0] ?? '';
        if (expected === true) assert.equal(value, boxes[0].exportValue, `${form.key} ${name}`);
        // A list can show one text and hold a shorter one.
        else if ((boxes[0].options || []).some((o: any) => String(o.displayValue).trim() === String(expected).trim() && String(o.exportValue).trim() === String(value).trim())) continue;
        // Form I-601 writes its own state codes with a space in front.
        else assert.equal(String(value).trim(), String(expected).trim(), `${form.key} ${name}`);
      }
      await before.destroy();
      await after.destroy();
    }
  });

  await test('unclear names and addresses are not split', () => {
    assert.deepEqual(splitName('Lee Benefit'), { given: 'Lee', family: 'Benefit', middle: '' });
    assert.deepEqual(splitName('Garcia Lopez, Ana Maria'), { family: 'Garcia Lopez', given: 'Ana', middle: 'Maria' });
    for (const n of ['Ana Garcia Lopez', 'Cher', '', 'A, B, C']) assert.equal(splitName(n), null, n);
    assert.deepEqual(splitAddress('1 Main St, Apt 4\nProvo, ut 84601-1234'), { street: '1 Main St, Apt 4', city: 'Provo', state: 'UT', zip: '84601' });
    for (const a of ['Provo', '1 Main St Provo UT', '12 Rue X, Paris, France']) assert.equal(splitAddress(a), null, a);
  });

  await test('each person keeps their own data', () => {
    const { facts, people } = matterFacts(immigration, firm);
    assert.equal(facts['beneficiary.alienNumber'], '012345678');
    assert.equal(facts['beneficiary.birthDate'], '02/03/1990');
    assert.equal(facts['beneficiary.email'], 'lee@example.test');
    assert.equal(facts['petitioner.email'], 'sam@example.test');
    for (const p of ['alienNumber', 'birthDate', 'birthCountry']) assert.equal(facts[`petitioner.${p}`], undefined, p);
    assert.match(people.sponsor, /Sam Petition/);
    assert.equal(facts['client.alienNumber'], undefined);

    const other = matterFacts({ ...immigration, immigrationCase: { ...immigration.immigrationCase, beneficiaryName: 'Someone Else' } }, firm);
    assert.equal(other.facts['beneficiary.name'], 'Someone Else');
    assert.equal(other.facts['beneficiary.email'], undefined, 'contact data of another person');
    const company = matterFacts({ ...immigration, client: { ...immigration.client, name: 'Sam Petition', clientType: 'Business' } }, firm);
    assert.equal(company.facts['petitioner.company'], 'Sam Petition');
    assert.equal(company.facts['petitioner.family'], undefined);
    assert.equal(company.facts['sponsor.name'], undefined);
    const alone = matterFacts({ ...immigration, immigrationCase: { ...immigration.immigrationCase, beneficiaryName: null, parties: [] } }, firm);
    assert.equal(alone.facts['beneficiary.name'], 'Sam Petition');
    assert.equal(alone.people.petitioner, undefined);
  });

  await test('creditors: right schedule, last four digits, unsecured part, and what does not fit', () => {
    const data = matterFacts(bankruptcy, firm);
    assert.deepEqual([data.rows.secured.length, data.rows.priority.length, data.rows.unsecured.length, data.rows.notice.length], [1, 1, 7, 1]);
    assert.equal(data.rows.secured[0].account, '9871');
    assert.equal(data.rows.secured[0].unsecured, '1500.00');
    assert.equal(data.rows.exemptions.length, 1);
    assert.equal(data.rows.exemptions[0].law, 'Law typed by the firm');
    assert.equal(OfficialFormsService.copiesOf(OFFICIAL_FORMS.find((f) => f.key === 'b106ef')!, data), 2, 'the seventh claim goes on a second copy');
    const income = OfficialFormsService.build(OFFICIAL_FORMS.find((f) => f.key === 'b106i')!, data.facts, data);
    assert.ok(income.open.some((o) => /Wages: \$4000\.00/.test(o)), income.open.join('; '));
  });

  await test('a value the form cannot take is reported, not cut', async () => {
    const form = OFFICIAL_FORMS.find((f) => f.key === 'i-130')!;
    const r = await fillForm(await OfficialFormsService.readBlank(form), new Map<string, string | true>([['form1[0].#subform[1].Pt2Line10_ZipCode[0]', '1234567'], ['form1[0].#subform[1].Pt2Line10_State[0]', 'ZZ'], ['nothing', 'x']]));
    assert.deepEqual([r.filled.length, r.refused.length], [0, 3]);
  });

  // The service with its database replaced
  const saved: any[] = [];
  const versions: any[] = [];
  const audits: any[] = [];
  let current = immigration;
  let mayOpen = true;
  const p = prisma as any;
  (MatterService as any).getMatterByIdOrNumber = async () => {
    if (!mayOpen) throw new Error('walled off');
    return current;
  };
  p.matter.findUnique = async () => current;
  p.firmSetting.findUnique = async () => firm;
  p.auditLog.create = async (a: any) => audits.push(a.data);
  p.document.findMany = async () => saved;
  p.bankruptcyCase = { findFirst: async () => (current?.bankruptcyCase ? { debtorType: current.bankruptcyCase.debtorType } : null) };
  p.document.findFirst = async ({ where }: any) => saved.find((d) => d.title === where.title) || null;
  (DocumentService as any).createDocument = async (i: any) => (saved.push({ id: `d${saved.length + 1}`, ...i }), saved[saved.length - 1]);
  (DocumentService as any).uploadVersion = async (id: string, i: any, _c: any, pdf: Buffer) => (versions.push({ id, ...i, pdf }), { versionLabel: `v${versions.filter((v) => v.id === id).length}.0` });
  const CITY = labelFor('beneficiary.birthCity');
  p.user.findUnique = async () => ({ name: 'Alex Tester' });
  const user: any = { id: 'u1', role: 'attorney', permissions: ['documents:view', 'documents:upload'] };

  await test('service: typed answers are printed, a second run is a new version, and the audit log has no answers', async () => {
    const shown = await OfficialFormsService.preview('m1', 'i-765', user);
    assert.equal(shown.facts.find((f) => f.fact === 'beneficiary.birthCity')!.value, '');
    const first = await OfficialFormsService.fill({ matterId: 'm1', key: 'i-765', answers: { 'beneficiary.birthCity': 'Secretville', 'beneficiary.email': '' } }, user);
    const second = await OfficialFormsService.fill({ matterId: 'm1', key: 'i-765' }, user);
    assert.deepEqual([saved.length, first.versionLabel, second.versionLabel], [1, 'v1.0', 'v2.0']);
    assert.ok(second.missing.includes(CITY) && !first.missing.includes(CITY));
    const doc = await openForm(versions[0].pdf);
    const fields = await formFields(doc);
    assert.equal(fields.get('form1[0].Page3[0].Line18a_CityTownOfBirth[0]')![0].fieldValue, 'Secretville');
    assert.equal(fields.get('form1[0].Page4[0].Pt3Line5_Email[0]')![0].fieldValue || '', '');
    await doc.destroy();
    const log = JSON.stringify(audits.filter((a) => a.action === 'OFFICIAL_FORM_FILLED'));
    assert.ok(log.includes('beneficiary.birthCity') && !log.includes('Secretville'));
  });

  await test('service: other practice area, unknown fact, company debtor and a closed matter are refused', async () => {
    const no = (key: string, answers?: any) => OfficialFormsService.fill({ matterId: 'm1', key, answers }, user);
    await assert.rejects(no('b101'), /practice area/);
    await assert.rejects(no('i-765', { 'case.number': '1' }), /is not asked/);
    current = { ...bankruptcy, bankruptcyCase: { ...bankruptcy.bankruptcyCase, debtorType: 'Corporation' } };
    await assert.rejects(no('b101'), /individuals/);
    assert.deepEqual((await OfficialFormsService.list('m1', user)).forms.map((f) => f.key).sort(), ['b201', 'b201a', 'b202', 'b204', 'b206ab', 'b206d', 'b206ef', 'b206g', 'b206h', 'b206sum', 'b207', 'b2030'].sort().map((k) => k));
    current = { ...base, practiceAreaId: 'pa-pi', client: {} };
    assert.equal((await OfficialFormsService.list('m1', user)).forms.length, 0);
    mayOpen = false;
    await assert.rejects(OfficialFormsService.list('m1', user), /walled off/);
    await assert.rejects(OfficialFormsService.preview('m1', 'i-765', user), /walled off/);
    await assert.rejects(no('i-765'), /walled off/);
    assert.equal(versions.length, 2);
  });

  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
}
main();
