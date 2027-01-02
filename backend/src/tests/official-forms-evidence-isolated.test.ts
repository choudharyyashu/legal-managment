/**
 * Evidence for the client's 300-row sheet: the official forms (CAT-159 to CAT-171 and CAT-194 to CAT-210) and the three
 * documents with a demonstration of their own (CAT-096, CAT-143, CAT-158). Real database, real HTTP API, made-up people.
 * Every form is made twice: before and after a change of one saved fact.
 *
 * Run: TEST_DATABASE_URL=... EVIDENCE_DIR=folder tsx <this file>
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import PizZip from 'pizzip';
import { PDFParse } from 'pdf-parse';
import { answers as family, firm as testFirm } from './fixtures/immigration-family.js';
import { answersOf, singleCases } from './fixtures/immigration-single-forms.js';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const { prisma, api, tokens, users, test, finish } = await startIsolated();
  const { formFields, openForm } = await import('../modules/documents/official-forms/form-filler.js');
  const { OFFICIAL_FORMS } = await import('../modules/documents/official-forms/form-library.js');
  const { formSheet } = await import('../modules/documents/official-forms/form-sheet.js');
  const { OfficialFormsService } = await import('../modules/documents/official-forms/official-forms.service.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const { DraftEngine } = await import('../modules/documents/drafts/draft.engine.js');
  const T = tokens.attorney, SA = tokens.super_admin;
  const out: any[] = [];
  const keep = (path: string, file: Buffer | string) => {
    if (!process.env.EVIDENCE_DIR) return;
    const full = `${process.env.EVIDENCE_DIR}/${path}`;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, file);
  };
  const must = (what: string, r: any) => {
    if (r.status >= 300) throw new Error(`${what}: ${r.status} ${r.message} ${JSON.stringify(r.body?.error?.details || '')}`);
    return r.data;
  };
  await prisma.user.update({ where: { id: users.attorney }, data: { name: 'Alex Sampleton', phone: '801-555-0150' } as any });
  const settings = await prisma.firmSetting.findFirst();
  const firm: any = { ...testFirm, firmName: 'Sample Law Office PLLC (fictional)' };
  if (settings) await prisma.firmSetting.update({ where: { id: settings.id }, data: firm });
  else await prisma.firmSetting.create({ data: firm });
  must('catalog', await api('POST', '/documents/automations/publish-content', SA, { dryRun: false }));
  const person = async (name: string, address: string, phone: string, area: string, title: string) => {
    const email = name.normalize('NFKD').toLowerCase().replace(/[^a-z]+/g, '.') + '@example.test';
    const c = must('client', await api('POST', '/clients', SA, { name, type: 'Individual', email, phone, address, primaryContact: name, assignedAttorneyId: users.attorney }));
    const m = must('matter', await api('POST', '/matters', SA, { title: `FICTIONAL: ${title}`, clientId: (c.client || c).id, practiceAreaId: area, responsibleAttorneyId: users.attorney, billingType: 'Hourly', hourlyRate: 250 }));
    return m.matter || m;
  };
  /** Everything typed or ticked in a PDF form, by field; for a form without fields, the lines of its text. */
  const printed = async (pdf: Buffer, flat = false): Promise<Record<string, string>> => {
    const doc = await openForm(pdf);
    const values: Record<string, string> = {};
    for (const [name, boxes] of await formFields(doc)) {
      const ticked = boxes.findIndex((b: any) => b.fieldValue && b.fieldValue !== 'Off' && (b.checkBox ? b.fieldValue === b.exportValue || boxes.length === 1 : b.radioButton && b.fieldValue === b.buttonValue));
      const v = ticked >= 0 ? `ticked box ${ticked + 1}` : boxes[0].checkBox || boxes[0].radioButton ? '' : String([boxes[0].fieldValue].flat()[0] ?? '');
      if (v) values[name] = v;
    }
    const fields = Object.keys(values).length;
    // The program writes on a form without fields by means of free-text notes; the index is plain text.
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      if (flat) (await page.getAnnotations()).filter((x: any) => x.subtype === 'FreeText').forEach((x: any, n: number) => { values[`page ${i} entry ${n + 1}`] = x.contentsObj?.str || ''; });
      else if (!fields) (await page.getTextContent()).items.forEach((x: any, n: number) => { if (x.str?.trim()) values[`page ${i} text ${n + 1}`] = x.str; });
    }
    await doc.destroy();
    return values;
  };
  const unzip = (r: any) => {
    assert.equal(r.status < 300, true, `package: ${r.status} ${r.message}`);
    const zip = new PizZip(r.body);
    return Object.fromEntries(Object.keys(zip.files).filter((f) => !zip.files[f].dir).map((f) => [f, zip.file(f)!.asNodeBuffer()]));
  };
  const changedValues = (a: Record<string, string>, b: Record<string, string>) => {
    if (Object.keys(a).some((k) => k.startsWith('page '))) {
      const [x, y] = [Object.values(a), Object.values(b)];
      return { gone: x.filter((v) => !y.includes(v)), now: y.filter((v) => !x.includes(v)) };
    }
    const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => a[n] !== b[n]);
    return { gone: names.map((n) => a[n]).filter(Boolean), now: names.map((n) => b[n]).filter(Boolean) };
  };
  /** Both versions are in the document store and the first is still the file it was. */
  const versionsOf = async (matterId: string, number: string) => {
    const d = await prisma.document.findFirst({ where: { matterId, title: { startsWith: `Official Form ${number}:` }, NOT: { title: { contains: '(' } } }, include: { versions: { orderBy: { uploadedAt: 'asc' } } } })
      || await prisma.document.findFirst({ where: { matterId, title: { startsWith: `Official Form ${number}:` } }, include: { versions: { orderBy: { uploadedAt: 'asc' } } } });
    if (!d) return null;
    for (const v of d.versions) assert.ok((await StorageService.verifyIntegrity(v.s3StorageKey, v.sha256Checksum!)).verified, `${number} ${v.versionLabel} is not the stored file`);
    return { document: d.documentCode, versions: d.versions.map((v) => ({ label: v.versionLabel, sha256: v.sha256Checksum })) };
  };
  /** A question the form does not have, and a form of the other practice, are refused and nothing is stored. */
  const refusals = async (matterId: string, key: string) => {
    const n = await prisma.documentVersion.count();
    const a = await api('POST', `/documents/official-forms/${matterId}/${key}`, T, { answers: { 'not.a.question': 'x' } });
    const b = await api('POST', `/documents/official-forms/${matterId}/${key.startsWith('b') ? 'i-130' : 'b101'}`, T, {});
    assert.ok(a.status >= 400 && a.status < 500 && b.status >= 400 && b.status < 500, `${key}: ${a.status} ${b.status}`);
    assert.equal(await prisma.documentVersion.count(), n, `${key}: a refused request stored a file`);
    return `Unknown answer refused (${a.status} ${a.code}); form of another practice area refused (${b.status} ${b.code}); nothing stored`;
  };
  const formOf = (key: string) => OFFICIAL_FORMS.find((f) => f.key === key)!;

  type E = [string, string, number, Record<string, string>, number?, string?];
  type C = [string, string, number, string, [string, string, string, string], Record<string, string>, any?];
  const yesAll = Object.fromEntries(['AB', 'D', 'EF', 'G', 'H', 'I', 'J'].map((k) => [`complete.${k}`, 'yes']));
  const no = (...k: string[]) => Object.fromEntries(k.map((x) => [x, 'no']));
  const sofaNo = no(...[2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29].map((n) => `sofa.${n}`));
  const common = {
    ...yesAll, ...sofaNo, ...no('prior.filed', 'related.pending', 'sole.owner', 'hazard.any', 'preparer.paid', 'exemptions.large', 'community.state', 'income.change', 'expenses.change', 'expenses.others', 'fee.shared', 'military.veteran', 'military.reserve'),
    'venue.reason': 'days', 'fee.court': 'full', 'counseling.status': 'certificate', 'debts.kind': 'consumer', 'exemptions.set': 'state', 'cmi.complete': 'yes', 'sofa.16': 'yes',
    'sofa.16name': 'Sample Law Office PLLC', 'sofa.16street': '10 Test Street, Suite 200', 'sofa.16city': 'Salt Lake City', 'sofa.16state': 'UT', 'sofa.16zip': '84101', 'sofa.16date': '12/10/2026', 'fee.paidBy': 'debtor', 'fee.toBePaidBy': 'debtor',
  };
  const bk = async (m: any, base: any, facts: any, items: E[], claims: C[]) => {
    const p = `/bankruptcy/matter/${m.id}`;
    must('case', await api('POST', p, T, base));
    const details: any = {};
    for (const [scheduleCode, description, valueAmount, d, exemptAmount, statutoryExemptionLaw] of items) {
      const s = must(description, await api('POST', `${p}/schedules`, T, { scheduleCode, description, valueAmount, ...(exemptAmount ? { exemptAmount, statutoryExemptionLaw } : {}) }));
      details[(s.scheduleItem || s).id] = d;
    }
    for (const [creditorName, claimType, claimAmount, accountNumber, [address, city, state, zip], d, extra] of claims) {
      const c = must(creditorName, await api('POST', `${p}/creditors`, T, { creditorName, claimType, claimAmount, accountNumber, address, city, state, zip, ...extra }));
      details[(c.creditor || c).id] = d;
    }
    must('answers', await api('PUT', `${p}/form-data`, T, { facts: { ...common, ...facts }, details }));
  };
  const U = (s: string) => `Utah Code § ${s}`;
  const D1 = { who: 'd1' }, B = { who: 'both' };
  const un = (who: any, incurred: string, kind = 'other') => ({ ...who, incurred, kind, community: 'no', contingent: 'no', unliquidated: 'no', disputed: 'no', offset: 'no' });
  const sec = (who: any, incurred: string, more: any) => ({ ...who, incurred, kind: 'agreement', community: 'no', contingent: 'no', unliquidated: 'no', disputed: 'no', ...more });
  const made: any = {};

  // 1. Chapter 7
  const m7 = made.ch7 = await person('Tessa Samplewood', '140 Example Lane, Provo, UT 84601', '801-555-0111', 'pa-bk', 'Samplewood, Chapter 7');
  await bk(m7, { chapter: 'Chapter 7', courtDistrict: 'District of Utah', debtorType: 'Individual', filingDate: '2027-01-29', householdSize: 1, monthlyGrossIncome: 3900 }, {
    'household.filing': 'single', 'debtor.ssn4': '0000', 'rent.rents': 'yes', 'rent.judgment': 'no', 'assets.available': 'no', 'dependents.any': 'no',
    'job1.status': 'yes', 'job1.occupation': 'Library assistant', 'job1.employer': 'Example City Library', 'job1.street': '55 Sample Center St', 'job1.city': 'Provo', 'job1.state': 'UT', 'job1.zip': '84601',
    'cmi1.wages': '3900; 3900; 3900; 3900; 3900; 3900',
    'sofa.income1.y0': '3600', 'sofa.source1.y0': 'wages', 'sofa.income1.y1': '46800', 'sofa.source1.y1': 'wages', 'sofa.income1.y2': '44100', 'sofa.source1.y2': 'wages',
    'sofa.16amount': '1500', 'fee.agreed': '1500', 'fee.received': '1500', 'fee.otherServices': 'None', 'fee.excluded': 'Adversary proceedings and contested motions',
  }, [
    ['A/B', 'Fair condition', 7800, { line: '3', make: 'Testmobile', model: 'Sedan', year: '2018', mileage: '82000', community: 'no', ...D1 }, 2600, U('78B-5-506(3)')],
    ['A/B', 'Bed, sofa, table, kitchen items', 1400, { line: '6' }, 1400, U('78B-5-505')],
    ['A/B', 'Television, laptop and phone', 650, { line: '7' }],
    ['A/B', 'Everyday clothing', 300, { line: '11' }, 300, U('78B-5-505')],
    ['A/B', 'Cash in wallet', 40, { line: '16' }],
    ['A/B', 'Sample Credit Union, checking', 385.2, { line: '17-checking' }], ['A/B', 'Sample Credit Union, savings', 110, { line: '17-savings' }],
    ['A/B', 'Example City 401(k)', 6200, { line: '21-401k' }, 6200, U('78B-5-505')],
    ['A/B', 'Landlord, security deposit', 900, { line: '22-rental' }],
    ['H', 'Brother signed the car loan', 0, { line: '3', name: 'Milo Samplewood', street: '4 Codebtor Street', city: 'Ogden', state: 'UT', zip: '84401', lineD: '2.1' }],
    ['G', 'Apartment lease, ends 08/31/2027', 0, { line: '2', name: 'Placeholder Apartments LLC', street: '12 Landlord Way', city: 'Provo', state: 'UT', zip: '84601', vehicleOrGoods: 'no' }],
    ['I', 'Example City Library', 3900, { line: '2', ...D1 }], ['I', 'Taxes, Medicare and Social Security', 720, { line: '5a', ...D1 }], ['I', 'Health insurance', 180, { line: '5e', ...D1 }], ['I', '401(k) contribution', 120, { line: '5c', ...D1 }],
    ...([['4', 'Rent', 1150], ['4b', 'Renter’s insurance', 18], ['6a', 'Electricity and gas', 135], ['6b', 'Water and garbage', 45], ['6c', 'Phone and Internet', 125], ['7', 'Food and supplies', 480], ['9', 'Clothing and laundry', 70], ['10', 'Personal care', 45], ['11', 'Medical and dental', 90], ['12', 'Gas and car maintenance', 210], ['13', 'Recreation', 60], ['15c', 'Vehicle insurance', 115], ['17a', 'Car payment', 190]] as any[]).map(([line, t, v]) => ['J', t, v, { line, household: 'main' }] as E),
  ], [
    ['Example Auto Finance', 'Secured Claims', 5200, '000000004411', ['PO Box 100', 'Salt Lake City', 'UT', '84101'], sec(D1, '03/2023', { intention: 'reaffirm', exempt: 'yes' }), { collateralDescription: '2018 Testmobile Sedan', collateralValue: 7800 }],
    ['Sample Bank Card Services', 'Non-Priority General Unsecured', 8640.25, '000000007702', ['PO Box 200', 'Ogden', 'UT', '84401'], un(D1, '2021 to 2026')],
    ['Mock Department Store Card', 'Non-Priority General Unsecured', 2315.8, '000000001188', ['77 Retail Road', 'Provo', 'UT', '84601'], un(D1, '2022 to 2026')],
    ['Placeholder Regional Clinic', 'Non-Priority General Unsecured', 6120, '000000003350', ['9 Health Drive', 'Orem', 'UT', '84057'], un(D1, '05/2025')],
    ['Fictional Student Loan Servicer', 'Non-Priority General Unsecured', 11450, '000000009025', ['PO Box 300', 'Salt Lake City', 'UT', '84101'], un(D1, '08/2014', 'student')],
    ['Sample State Tax Office', 'Priority Unsecured', 430, '000000000625', ['1 Revenue Plaza', 'Salt Lake City', 'UT', '84134'], un(D1, '2025 tax year', 'taxes')],
  ]);

  // 2. Chapter 13
  const m13 = made.ch13 = await person('Nolan Testerman', '318 Placeholder Drive, Ogden, UT 84401', '801-555-0122', 'pa-bk', 'Testerman, Chapter 13');
  await bk(m13, { chapter: 'Chapter 13', courtDistrict: 'District of Utah', debtorType: 'Joint', filingDate: '2027-01-29', householdSize: 4, monthlyGrossIncome: 9100 }, {
    'household.filing': 'joint', 'debtor2.given': 'Priya', 'debtor2.middle': 'Ann', 'debtor2.family': 'Testerman', 'debtor.ssn4': '0000', 'debtor2.ssn4': '0000', 'debtor2.separate': 'no', 'venue2.reason': 'days', 'counseling2.status': 'certificate',
    'rent.rents': 'no', 'dependents.any': 'yes', 'dependents.list': 'daughter, 9, yes; son, 6, yes',
    'job1.status': 'yes', 'job1.occupation': 'Warehouse lead', 'job1.employer': 'Mock Freight Inc.', 'job1.street': '700 Depot Road', 'job1.city': 'Ogden', 'job1.state': 'UT', 'job1.zip': '84401',
    'job2.status': 'yes', 'job2.occupation': 'Dental assistant', 'job2.employer': 'Example Dental Group', 'job2.street': '21 Molar Street', 'job2.city': 'Ogden', 'job2.state': 'UT', 'job2.zip': '84403',
    'cmi1.wages': '5200; 5200; 5200; 5200; 5200; 5200', 'cmi2.wages': '3900; 3900; 3900; 3900; 3900; 3900',
    'sofa.6': 'yes', 'sofa.income1.y0': '4800', 'sofa.source1.y0': 'wages', 'sofa.income2.y0': '3600', 'sofa.source2.y0': 'wages', 'sofa.income1.y1': '62400', 'sofa.source1.y1': 'wages', 'sofa.income2.y1': '46800', 'sofa.source2.y1': 'wages', 'sofa.income1.y2': '59800', 'sofa.source1.y2': 'wages', 'sofa.income2.y2': '31200', 'sofa.source2.y2': 'wages',
    'sofa.16amount': '1000', 'fee.agreed': '4500', 'fee.received': '1000', 'fee.otherServices': 'None', 'fee.excluded': 'Adversary proceedings and appeals',
    'plan.amended': 'no', 'plan.payments': 'payroll', 'plan.refunds': 'supply', 'plan.additional': 'none', 'plan.unsecured': 'percent', 'plan.liquidation': '0', 'plan.vesting': 'discharge', 'plan.taxReturns': 'yes', 'plan.provisions': 'no',
  }, [
    ['A/B', 'Parcel 00-000-0000 (fictional)', 315000, { line: '1', street: '318 Placeholder Drive', city: 'Ogden', state: 'UT', zip: '84401', county: 'Weber', kind: 'single', nature: 'fee simple, joint tenancy', community: 'no', ...B }, 77000, U('78B-5-503')],
    ['A/B', 'Good condition', 11000, { line: '3', make: 'Testmobile', model: 'Minivan', year: '2021', mileage: '61000', community: 'no', ...B }],
    ['A/B', 'Older commuter car, runs', 2400, { line: '3', make: 'Mockmotor', model: 'Hatchback', year: '2010', mileage: '148000', community: 'no', ...D1 }, 2400, U('78B-5-506(3)')],
    ['A/B', 'Furniture and appliances', 3200, { line: '6' }, 3200, U('78B-5-505')], ['A/B', 'Two televisions, computer, phones', 900, { line: '7' }], ['A/B', 'Family clothing', 800, { line: '11' }, 800, U('78B-5-505')],
    ['A/B', 'Example Community Bank, joint checking', 742.35, { line: '17-checking' }], ['A/B', 'Example Community Bank, savings', 205, { line: '17-savings' }], ['A/B', 'Mock Freight 401(k)', 14300, { line: '21-401k' }, 14300, U('78B-5-505')],
    ['I', 'Mock Freight Inc.', 5200, { line: '2', who: 'd1' }], ['I', 'Example Dental Group', 3900, { line: '2', who: 'd2' }], ['I', 'Payroll taxes', 910, { line: '5a', who: 'd1' }], ['I', 'Payroll taxes', 640, { line: '5a', who: 'd2' }], ['I', 'Family health insurance', 460, { line: '5e', who: 'd1' }],
    ...([['4', 'First mortgage payment', 1650], ['4c', 'Home maintenance', 120], ['6a', 'Electricity and gas', 240], ['6b', 'Water, sewer, garbage', 95], ['6c', 'Phones and Internet', 210], ['7', 'Food and household supplies', 1250], ['8', 'After-school care', 780], ['9', 'Clothing and laundry', 180], ['10', 'Personal care', 110], ['11', 'Medical and dental', 260], ['12', 'Gas and car maintenance', 520], ['13', 'Recreation', 150], ['14', 'Donations', 100], ['15a', 'Life insurance', 75], ['15c', 'Vehicle insurance', 240], ['21', 'School fees', 110]] as any[]).map(([line, t, v]) => ['J', t, v, { line, household: 'main' }] as E),
  ], [
    ['Example Home Mortgage Co', 'Secured Claims', 238000, '000000005501', ['PO Box 400', 'Salt Lake City', 'UT', '84101'], sec(B, '06/2019', { exempt: 'yes', plan: 'maintain', planInstallment: '1650', planPayer: 'debtor', planArrears: '5400', planRate: '0', planMonthly: '150' }), { collateralDescription: 'House, 318 Placeholder Drive, Ogden', collateralValue: 315000 }],
    ['Mock Auto Credit', 'Secured Claims', 14500, '000000006612', ['PO Box 500', 'Ogden', 'UT', '84401'], sec(B, '02/2022', { exempt: 'no', plan: 'value', planSenior: '0', planRate: '7.5', planMonthly: '345' }), { collateralDescription: '2021 Testmobile Minivan', collateralValue: 11000 }],
    ['Sample Federal Tax Agency', 'Priority Unsecured', 3200, '000000000731', ['PO Box 600', 'Ogden', 'UT', '84201'], un(B, '2024 tax year', 'taxes')],
    ['Sample Bank Card Services', 'Non-Priority General Unsecured', 6800, '000000008123', ['PO Box 200', 'Ogden', 'UT', '84401'], un(B, '2020 to 2026')],
    ['Placeholder Regional Hospital', 'Non-Priority General Unsecured', 4200, '000000003391', ['9 Health Drive', 'Ogden', 'UT', '84403'], un({ who: 'd2' }, '11/2025')],
    ['Fictional Personal Loans LLC', 'Non-Priority General Unsecured', 5000, '000000002277', ['45 Lending Ave', 'Layton', 'UT', '84041'], un(D1, '04/2024')],
  ]);
  const carPaid = 12306.08;
  made.plan = must('plan', await api('PUT', `/bankruptcy/matter/${m13.id}/chapter-13-plan`, T, { planMonths: 36, priorityDebt: 3200, securedArrears: 5400 + carPaid, attorneyFeeBalance: 3500, unsecuredDebt: 19500, unsecuredDividendPct: 10, trusteeFeePct: 10, status: 'Draft' }));


  // ---- CAT-159 to CAT-171 ----
  const bkPath = (m: any) => `/bankruptcy/matter/${m.id}`;
  const pack = async (m: any, body: object = {}) => unzip(await api('POST', `/documents/official-forms/${m.id}/package`, T, body));
  const entry = async (m: any, kind: 'creditors' | 'schedules', match: (x: any) => boolean) => {
    const rows = await api('GET', `${bkPath(m)}/${kind}`, T);
    const list: any[] = [rows.data].flat().flatMap((x: any) => (Array.isArray(x) ? x : x?.creditors || x?.schedules || x?.scheduleItems || x?.items || [x]));
    const hit = list.filter(match);
    assert.equal(hit.length, 1, `${kind}: ${hit.length} entries match`);
    return hit[0];
  };
  const change = async (m: any, kind: 'creditors' | 'schedules', match: (x: any) => boolean, body: object) => must(`change ${kind}`, await api('PATCH', `${bkPath(m)}/${kind}/${(await entry(m, kind, match)).id}`, T, body));
  const detail = async (m: any, kind: 'creditors' | 'schedules', match: (x: any) => boolean, more: object) => {
    const id = (await entry(m, kind, match)).id;
    const saved = must('form data', await api('GET', `${bkPath(m)}/form-data`, T));
    must('detail', await api('PUT', `${bkPath(m)}/form-data`, T, { facts: {}, details: { [id]: { ...(saved.details?.[id] || {}), ...more } } }));
  };
  const fact = async (m: any, facts: object) => must('fact', await api('PUT', `${bkPath(m)}/form-data`, T, { facts, details: {} }));
  const packs: Record<string, [Record<string, Buffer>, Record<string, Buffer>]> = {};
  await test('The Chapter 7 and Chapter 13 packages are made from the saved cases, before and after the changes', async () => {
    const [a7, a13] = [await pack(m7), await pack(m13)];
    await api('PUT', `/clients/${m7.clientId}`, SA, { address: '142 Example Lane, Provo, UT 84601' }).then((r) => must('address', r));
    await change(m7, 'schedules', (x) => x.description === 'Television, laptop and phone', { valueAmount: 725 });
    await change(m7, 'schedules', (x) => x.description === 'Everyday clothing', { exemptAmount: 275 });
    await change(m7, 'creditors', (x) => x.creditorName === 'Example Auto Finance', { claimAmount: 5350 });
    await change(m7, 'creditors', (x) => x.creditorName === 'Sample Bank Card Services', { claimAmount: 8790.25 });
    await detail(m7, 'schedules', (x) => x.scheduleCode === 'G', { street: '14 Landlord Way' });
    await detail(m7, 'schedules', (x) => x.scheduleCode === 'H', { street: '6 Codebtor Street' });
    await fact(m7, { 'cmi1.wages': '4000; 4000; 4000; 4000; 4000; 4000', 'sofa.income1.y0': '3700' });
    await change(m7, 'schedules', (x) => x.scheduleCode === 'I' && x.description === 'Example City Library', { valueAmount: 4000 });
    await change(m7, 'schedules', (x) => x.scheduleCode === 'J' && x.description === 'Food and supplies', { valueAmount: 510 });
    await detail(m7, 'creditors', (x) => x.creditorName === 'Example Auto Finance', { intention: 'surrender' });
    await change(m13, 'creditors', (x) => x.creditorName === 'Mock Auto Credit', { claimAmount: 14900 });
    packs.ch7 = [a7, await pack(m7)];
    packs.ch13 = [a13, await pack(m13)];
    for (const [k, two] of Object.entries(packs)) two.forEach((files, i) => Object.entries(files).forEach(([f, b]) => keep(`official-forms/${k}_${i ? '2_after_change' : '1_first'}/${f.replace(/ - not for the public file/, '')}`, b)));
  });
  const BK: Array<[string, string, string, string, string]> = [
    ['CAT-159', 'b101', 'ch7', 'Street address of the debtor: 140 Example Lane to 142 Example Lane', '142'],
    ['CAT-160', 'b106ab', 'ch7', 'Value of the electronics: $650 to $725', '725.00'],
    ['CAT-161', 'b106c', 'ch7', 'Exemption claimed on clothing: $300 to $275', '275.00'],
    ['CAT-162', 'b106d', 'ch7', 'Claim of Example Auto Finance: $5,200 to $5,350', '5350.00'],
    ['CAT-163', 'b106ef', 'ch7', 'Claim of Sample Bank Card Services: $8,640.25 to $8,790.25', '8790.25'],
    ['CAT-164', 'b106g', 'ch7', 'Address of the landlord: 12 Landlord Way to 14 Landlord Way', '14 Landlord Way'],
    ['CAT-165', 'b106h', 'ch7', 'Address of the codebtor: 4 Codebtor Street to 6 Codebtor Street', '6 Codebtor Street'],
    ['CAT-166', 'b106i', 'ch7', 'Monthly pay: $3,900 to $4,000', '4000.00'],
    ['CAT-167', 'b106j', 'ch7', 'Food and supplies: $480 to $510', '510.00'],
    ['CAT-168', 'b107', 'ch7', 'Income of this year: $3,600 to $3,700', '3700'],
    ['CAT-169', 'b108', 'ch7', 'Intention for the car: reaffirm to surrender', 'ticked'],
    ['CAT-170', 'b122a-1', 'ch7', 'Wages of each of the six months: $3,900 to $4,000', '4000.00'],
    ['CAT-171', 'b113', 'ch13', 'Claim of Mock Auto Credit: $14,500 to $14,900', '14900.00'],
  ];
  for (const [cat, key, which, what, expect] of BK) {
    await test(`${cat} ${formOf(key).number}: the saved case is printed and the change reaches the form`, async () => {
      const m = which === 'ch7' ? m7 : m13;
      const name = `Forms/${key.toUpperCase()}_${m.matterNumber}.pdf`;
      const [one, two] = packs[which].map((files) => files[name]);
      assert.ok(one && two, name);
      const [a, b] = [await printed(one, formOf(key).flat), await printed(two, formOf(key).flat)];
      const diff = changedValues(a, b);
      const plain = (v: string) => v.replace(/[$, ]/g, '');
      if (!diff.now.some((v) => plain(v).includes(plain(expect)))) throw new Error(`expected ${expect}; changed: ${JSON.stringify(diff).slice(0, 600)}`);
      const pv = must('preview', await api('GET', `/documents/official-forms/${m.id}/package`, T)).forms.find((f: any) => f.key === key);
      const v = await versionsOf(m.id, formOf(key).number);
      assert.ok(v && v.versions.length >= 2, 'two stored versions');
      const clean = (b: Record<string, string>) => assert.ok(!Object.entries(b).some(([n, x]) => /sign(ature|ed)/i.test(n) && !x.startsWith('ticked') && !/date/i.test(n)), 'a signature field is filled');
      clean(b);
      out.push({ cat, key, matter: m.matterNumber, which, what, filled: Object.keys(b).length, changed: diff.now.length, gone: diff.gone.slice(0, 8), now: diff.now.slice(0, 8), open: pv?.open || [], stored: v, refused: await refusals(m.id, key),
        files: [`official-forms/${which}_1_first/${name}`, `official-forms/${which}_2_after_change/${name}`] });
    });
  }
  await test('CAT-170: both sides of the Utah median, and no result while the income is missing', async () => {
    const at = async (facts: object) => {
      await fact(m7, facts);
      const files = await pack(m7);
      return { keys: Object.keys(files), index: (await printed(files['Index.pdf'])), files };
    };
    const text = (x: Record<string, string>) => Object.values(x).join(' ');
    const low = await at({ 'cmi1.wages': '120; 120; 120; 120; 120; 120' });
    assert.match(text(low.index), /1440\.00 a year against \$85650\.00/);
    const high = await at({ 'cmi1.wages': '7200; 7200; 7200; 7200; 7200; 7200' });
    assert.match(text(high.index), /86400\.00 a year against \$85650\.00/);
    assert.ok(high.keys.some((k) => /B122A-2/.test(k)) && !low.keys.some((k) => /B122A-2/.test(k)), 'Form 122A-2 belongs to the case above the median only');
    const none = await at({ 'cmi1.wages': '', 'cmi.complete': '' });
    assert.match(text(none.index), /not compared/);
    for (const [n, x] of [['below_120_a_month', low], ['above_7200_a_month', high]] as const) for (const [f, b] of Object.entries(x.files)) if (/B122|Index/.test(f)) keep(`official-forms/CAT-170_${n}/${f.split('/').pop()}`, b);
    out.find((o) => o.cat === 'CAT-170')!.extra = '$120 a month = $1,440 a year, below $85,650; $7,200 a month = $86,400 a year, above it, and Form 122A-2 joins the package; with the income missing no comparison is made';
    await fact(m7, { 'cmi1.wages': '4000; 4000; 4000; 4000; 4000; 4000', 'cmi.complete': 'yes' });
  });

  // ---- CAT-158 ----
  await test('CAT-158: the mailing matrix drops a repeated address, follows a correction and holds no account number', async () => {
    const add = (creditorName: string, address: string, more: object = {}) => api('POST', `${bkPath(m7)}/creditors`, T, { creditorName, claimType: 'Non-Priority General Unsecured', claimAmount: 50, accountNumber: '999988887777', address, city: 'Ogden', state: 'UT', zip: '84401', ...more }).then((r) => must('creditor', r));
    const matrix = async () => must('matrix', await api('GET', `${bkPath(m7)}/mailing-matrix`, T));
    const before = await matrix();
    await add('Sample Bank Card Services', 'PO Box 200');
    await add('Attorney for Sample Bank (notice only)', '8 Notice Street');
    await add('No Address Lender', '', { city: '', state: '', zip: '' }).catch(() => undefined);
    const first = await matrix();
    assert.equal(first.listed, before.listed + 1, 'the repeated creditor is listed once, the notice party is added');
    await change(m7, 'creditors', (x) => /notice only/.test(x.creditorName), { address: '9 Notice Street' });
    const second = await matrix();
    assert.ok(first.text.includes('8 NOTICE STREET') && !second.text.includes('8 NOTICE STREET') && second.text.includes('9 NOTICE STREET'));
    for (const c of await prisma.bankruptcyCreditor.findMany({ where: { bankruptcyCase: { matterId: m7.id } } })) if (c.accountNumber) assert.ok(!second.text.includes(c.accountNumber.slice(-4)) , `account ${c.creditorName}`);
    assert.ok(second.text.split('\r\n').every((l: string) => l.length <= 40));
    keep('special/CAT-158_creditor_matrix_1_first.txt', first.text);
    keep('special/CAT-158_creditor_matrix_2_after_change.txt', second.text);
    out.push({ cat: 'CAT-158', matter: m7.matterNumber, listed: second.listed, problems: second.problems });
  });

  // ---- CAT-194 to CAT-210 ----
  const FAMILY = ['g-28', 'i-130', 'i-130a', 'i-485', 'i-765', 'i-131', 'i-864', 'i-864a'];
  const immigrant = async (beneficiary: string, petitioner: string, visaCategory: string, title: string) => {
    const m = await person(petitioner, '5 Elm St, Ogden, UT 84401', '801-555-0103', 'pa-imm', title);
    const p = `/immigration/matter/${m.id}`;
    must('case', await api('POST', p, T, { visaCategory, beneficiaryName: beneficiary, beneficiaryDob: '1990-02-03', alienRegistrationNum: 'A000000012', countryOfCitizenship: 'Spain', countryOfBirth: 'Spain', classOfAdmission: 'B2', currentImmigrationStatus: 'B-2 visitor', i94Number: '000000000A1' }));
    const add = (name: string, relationshipRole: string, address: string, phone: string, more: object = {}) => api('POST', `${p}/parties`, T, { name, relationshipRole, address, phone, ...more }).then((r) => must('party', r));
    await add(petitioner, 'Petitioner', '5 Elm St, Ogden, UT 84401', '801-555-0103', { email: 'petitioner@example.test' });
    await add(beneficiary, 'Principal Beneficiary', '5 Elm St, Ogden, UT 84401', '801-555-0104', { email: 'beneficiary@example.test', entryDate: '2024-05-06' });
    return { m, add };
  };
  const answer = (m: any, answers: Record<string, string>) => api('PUT', `/documents/official-forms/${m.id}/profile`, T, { answers }).then((r) => must('answers', r));
  const fam = await immigrant('Núñez de la Peña, María José', 'Samuel Petition', 'Family-Based (AOS)', 'Petition, marriage-based adjustment');
  await fam.add('Joan Sponsor', 'Joint Sponsor', '88 Cedar Ave, Provo, UT 84601', '801-555-0105', { email: 'joan@example.test' });
  await fam.add('Peter Sponsor', 'Household Member', '88 Cedar Ave, Provo, UT 84601', '801-555-0106');
  await answer(fam.m, family);
  let sets: Record<string, Buffer>[] = [];
  await test('The family filing is made, and again after a new address of the beneficiary and a new income of the household member', async () => {
    // The questions only one form asks, answered on that form.
    const own: Record<string, string> = JSON.parse(readFileSync(new URL('./fixtures/immigration-form-answers.json', import.meta.url), 'utf8'));
    for (const key of new Set(Object.keys(own).map((k) => k.split('/')[0]))) must(key, await api('POST', `/documents/official-forms/${fam.m.id}/${key}`, T, { answers: Object.fromEntries(Object.entries(own).filter(([k]) => k.startsWith(`${key}/`))) }));
    sets = [await pack(fam.m, { forms: FAMILY })];
    await answer(fam.m, { 'beneficiary.street': '900 New Lane', 'beneficiary.city': 'Layton', 'beneficiary.state': 'UT', 'beneficiary.zip': '84040' });
    sets.push(await pack(fam.m, { forms: FAMILY }));
    await answer(fam.m, { 'household.income': '31500' });
    sets.push(await pack(fam.m, { forms: FAMILY }));
    sets.forEach((files, i) => Object.entries(files).forEach(([f, b]) => keep(`official-forms/family_${['1_first', '2_new_address', '3_new_income'][i]}/${f}`, b)));
  });
  const record = async (cat: string, key: string, m: any, one: Buffer, two: Buffer, what: string, expect: string, files: string[], roles: string[]) => {
    const [a, b] = [await printed(one), await printed(two)];
    const diff = changedValues(a, b);
    assert.ok(diff.now.some((v) => v.replace(/,/g, '').includes(expect)), `expected ${expect}; changed: ${JSON.stringify(diff).slice(0, 500)}`);
    for (const r of roles) assert.ok(Object.values(b).some((v) => v.includes(r)), `${r} is not on the form`);
    assert.ok(!Object.keys(b).some((n) => /signature/i.test(n) && !/date/i.test(n) && !b[n].startsWith('ticked')), 'a signature field is filled');
    const pv = must('preview', await api('GET', `/documents/official-forms/${m.id}/${key}`, T));
    const open = must('open', await api('GET', `/documents/official-forms/${m.id}/package?forms=${key}`, T)).forms.find((f: any) => f.key === key)?.open;
    const v = await versionsOf(m.id, formOf(key).number);
    assert.ok(v && v.versions.length >= 2, 'two stored versions');
    out.push({ cat, key, matter: m.matterNumber, what, filled: Object.keys(b).length, changed: diff.now.length, gone: diff.gone.slice(0, 8), now: diff.now.slice(0, 8), roles, open, preview: Object.fromEntries(Object.entries(pv).map(([k, x]) => [k, Array.isArray(x) ? x.length : typeof x === 'object' ? '' : x])), stored: v, refused: await refusals(m.id, key), files });
  };
  for (const key of FAMILY) {
    const cat = formOf(key).catalogId;
    await test(`${cat} ${formOf(key).number}: right people, and the change reaches the form`, async () => {
      const f = `Forms/${key.toUpperCase()}_${fam.m.matterNumber}.pdf`;
      const own = key === 'i-864a';
      const roles: Record<string, string[]> = { 'i-130': ['Petition', 'Núñez de la Peña'], 'i-864': ['Sponsor', 'Joan', 'Núñez de la Peña'], 'i-864a': ['Peter', 'Joan'], 'g-28': ['Sampleton', 'Núñez de la Peña'] };
      await record(cat, key, fam.m, sets[own ? 1 : 0][f], sets[own ? 2 : 1][f], own ? 'Income of the household member: $30,000 to $31,500' : 'Address of the beneficiary: 5 Elm St, Ogden to 900 New Lane, Layton', own ? '31500' : '900 New Lane',
        own ? [`official-forms/family_2_new_address/${f}`, `official-forms/family_3_new_income/${f}`] : [`official-forms/family_1_first/${f}`, `official-forms/family_2_new_address/${f}`], roles[key] || ['Núñez de la Peña']);
    });
  }
  const ALONE: Array<[string, string, string]> = [
    ['i-129', 'Arroyo, Elisa', 'H-1B'], ['i-140', 'Baranda, Lucas', 'EB-2'], ['i-539', 'Castell, Noa', 'B-2 extension'], ['i-751', 'Duarte, Iria', 'Conditional residence'], ['n-400', 'Escala, Martín', 'Naturalization'],
    ['i-589', 'Ferrer, Abril', 'Asylum'], ['i-918', 'Galán, Olalla', 'U visa'], ['i-360', 'Huertas, Inés', 'Special immigrant'], ['i-601', 'Iborra, Saúl', 'Waiver'],
  ];
  for (const [key, name, visa] of ALONE) {
    const cat = formOf(key).catalogId;
    await test(`${cat} ${formOf(key).number}: a made-up case of its own, every question answered or marked as not applicable`, async () => {
      const { m } = await immigrant(name, `${['i-129', 'i-140'].includes(key) ? 'Ramona' : 'Pascal'} ${name.split(',')[0]}-${['i-129', 'i-140'].includes(key) ? 'Employer' : 'Relative'}`, visa, `${name.split(',')[0]}, ${formOf(key).number}`);
      const shared = Object.fromEntries(Object.entries(family).filter(([k]) => !/^(sponsor|household|filing|beneficiary\.other)/.test(k)));
      await answer(m, { ...shared, ...singleCases[key].profile });
      const { questions } = await formSheet(key, () => OfficialFormsService.readBlank(formOf(key)));
      const mine = answersOf(key, questions);
      assert.deepEqual(mine.unknown, [], 'the case names a question the form does not have');
      const fill = async (answers: Record<string, string> = {}) => {
        const r = must('fill', await api('POST', `/documents/official-forms/${m.id}/${key}`, T, { answers }));
        const v = (await prisma.documentVersion.findMany({ where: { document: { matterId: m.id, title: { startsWith: `Official Form ${formOf(key).number}:` } } }, orderBy: { uploadedAt: 'desc' } }))[0];
        return { pdf: await StorageService.readFile(v.s3StorageKey), r };
      };
      const one = await fill(mine.answers);
      // Read back from the finished PDF: what was answered is there, and what does not apply is empty.
      const page = await printed(one.pdf);
      const plain = (v: string) => v.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
      const wrong: string[] = [];
      for (const q of questions) {
        const given = mine.answers[q.fact];
        if (given === undefined) continue;
        const short = q.fact.slice(key.length + 1);
        if (given === '~na') { for (const f of Object.values(q.fields)) if (page[f]) wrong.push(`${short}: should be empty, shows ${page[f]}`); continue; }
        if (q.fields['']) { const shown = page[q.fields['']] || ''; if (plain(shown) !== plain(given)) wrong.push(`${short}: ${given} / ${shown}`); continue; }
        for (const [value, f] of Object.entries(q.fields)) if (!!page[f] !== (value === given)) wrong.push(`${short}: box ${value} is ${page[f] || 'empty'}, the answer is ${given}`);
      }
      assert.deepEqual(wrong, [], `${wrong.length} of ${questions.length}`);
      await answer(m, { 'beneficiary.street': '901 Changed Road', 'beneficiary.homeSame': 'yes' });
      const two = await fill();
      const [fact, to] = singleCases[key].change;
      const three = await fill({ [`${key}/${fact}`]: to });
      // Nothing is open but numbers that are never saved and the dates beside a signature.
      const bySigner = new Set(questions.filter((q) => mine.left.includes(q.fact.slice(key.length + 1)) || q.private).map((q) => `${q.group}, page ${q.page}: ${q.label}`));
      assert.deepEqual(three.r.missing.filter((l: string) => !bySigner.has(l) && !/Social Security/.test(l)), []);
      const own = changedValues(await printed(two.pdf), await printed(three.pdf));
      assert.ok(own.now.some((v) => plain(v) === plain(to)), `${fact}: ${JSON.stringify(own).slice(0, 300)}`);
      const dir = `official-forms/${cat}_${key.toUpperCase()}`;
      const files = ['1_first', '2_after_address_change', '3_after_answer_change'].map((x) => `${dir}/${key.toUpperCase()}_${m.matterNumber}_${x}.pdf`);
      keep(files[0], one.pdf); keep(files[1], two.pdf); keep(files[2], three.pdf);
      await record(cat, key, m, one.pdf, two.pdf, 'Address of the applicant or beneficiary: 5 Elm St to 901 Changed Road', '901 Changed Road', files, [name.split(',')[0]]);
      Object.assign(out[out.length - 1], {
        caseType: visa, questions: questions.length, answered: mine.given.length, notApplicable: mine.notApplicable.length, leftForSigning: mine.left,
        filledLast: Object.keys(await printed(three.pdf)).length, ownChange: { question: questions.find((q) => q.fact === `${key}/${fact}`)?.label, now: to },
        missing: three.r.missing, notPrinted: three.r.notPrinted,
      });
    });
  }

  // ---- CAT-096 and CAT-143 ----
  const docText = async (key: string) => DraftEngine.extractTextFromDocx(await StorageService.readFile(key)).join('\n');
  const pdfText = async (key: string) => { const p = new PDFParse({ data: new Uint8Array(await StorageService.readFile(key)) }); try { return (await p.getText()).text.replace(/\s+/g, ' '); } finally { await p.destroy(); } };
  const draft = async (matterId: string, templateId: string, customOverrides: object = {}) => {
    const r = must(templateId, await api('POST', '/documents/drafts/generate', T, { matterId, templateId, allowIncomplete: true, customOverrides }));
    return prisma.documentDraft.findUniqueOrThrow({ where: { id: (r.draft || r).id } });
  };
  const keepDraft = async (d: any, name: string) => { keep(`special/${name}.docx`, await StorageService.readFile(d.docxStorageKey)); keep(`special/${name}.pdf`, await StorageService.readFile(d.pdfStorageKey)); };
  await test('CAT-096: a wrong accident date is stopped; December 15, 2026 stands in both sections; the earlier version stays', async () => {
    const m = await person('Ellen Fictional', '1 Test Way, Ogden, UT 84401', '801-555-0166', 'pa-pi', 'Fictional v. Madeup Transport');
    const incident = await prisma.incident.create({ data: { matterId: m.id, incidentDate: new Date('2026-12-14T00:00:00Z'), accidentType: 'Motor vehicle', incidentLocation: 'I-15' } });
    await prisma.insurancePolicy.create({ data: { matterId: m.id, coverageType: 'Liability', insuranceCompany: 'Placeholder Mutual', insuredName: 'Madeup Transport LLC', claimNumber: 'CLM-0001', adjusterName: 'Sam Adjuster', status: 'Active' } as any });
    const words = (d: string) => ({ approvedWording: { statement_of_representation: `TEST WORDING: the firm represents Ellen Fictional regarding the ${d} motor vehicle collision.`, contact_with_the_client: 'TEST WORDING: contact our office only.', preservation_and_disclosure_requests: 'TEST WORDING: preserve all evidence.' } });
    const first = await draft(m.id, 'CAT-096', words('December 14, 2026'));
    assert.equal((await api('POST', `/documents/drafts/${first.id}/approve`, T, {})).status, 200);
    await prisma.incident.update({ where: { id: incident.id }, data: { incidentDate: new Date('2026-12-15T00:00:00Z') } });
    const wrong = await draft(m.id, 'CAT-096', words('December 14, 2026'));
    const no = await api('POST', `/documents/drafts/${wrong.id}/approve`, T, {});
    assert.equal(no.status, 422, no.message);
    const right = await draft(m.id, 'CAT-096', words('December 15, 2026'));
    for (const t of [await docText(right.docxStorageKey!), await pdfText(right.pdfStorageKey!)]) {
      assert.ok((t.match(/December 15, 2026/g) || []).length >= 2, 'both sections');
      assert.ok(!t.includes('December 14, 2026'));
    }
    const kept = await prisma.documentDraft.findUniqueOrThrow({ where: { id: first.id } });
    const final = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: kept.finalDocumentId! } });
    assert.ok((await docText(final.s3StorageKey)).includes('December 14, 2026') && (await StorageService.verifyIntegrity(final.s3StorageKey, final.sha256Checksum!)).verified);
    assert.equal((await api('POST', `/documents/drafts/${right.id}/approve`, T, {})).status, 200);
    await keepDraft(kept, 'CAT-096_1_earlier_approved_version'); await keepDraft(wrong, 'CAT-096_2_conflicting_date_refused'); await keepDraft(await prisma.documentDraft.findUniqueOrThrow({ where: { id: right.id } }), 'CAT-096_3_corrected');
    out.push({ cat: 'CAT-096', matter: m.matterNumber, refusal: `${no.status} ${no.code}: ${no.message}` });
  });
  await test('CAT-143: the client gets $60,000, $60,500 and $60,375 as the saved lien and expense change, and the payees add up', async () => {
    const m = await person('Ellen Fictional Two', '1 Test Way, Ogden, UT 84401', '801-555-0167', 'pa-pi', 'Fictional settlement');
    const lien = must('lien', await api('POST', `/pi/matters/${m.id}/liens`, T, { lienholderName: 'Placeholder Hospital', category: 'Hospital', assertedAmount: 10000, verifiedAmount: 10000, negotiatedAmount: 7000, finalPayoffAmount: 7000, status: 'Negotiated' }));
    const cost = (amount: number, n: number) => prisma.expense.create({ data: { expenseCode: `EV-${n}-${m.matterNumber}`, matterId: m.id, incurredByUserId: users.attorney, date: new Date('2026-11-02T00:00:00Z'), category: 'Filing', amount } });
    await cost(3000, 1);
    const steps: any[] = [];
    const figures = async (net: number, lienAmount: number, costs: number, n: number, what: string) => {
      must('settlement', await api('POST', `/pi/matters/${m.id}/settlements`, T, { grossSettlementAmount: 100000, contingencyFeePercentage: 30 }));
      const v = await prisma.pISettlementDisbursementVersion.findFirstOrThrow({ where: { settlementDisbursement: { matterId: m.id } }, orderBy: { versionNumber: 'desc' } });
      assert.equal(Number(v.netClientRecovery), net);
      assert.equal(30000 + costs + lienAmount + net, 100000, 'the payees add up to the gross');
      const d = await draft(m.id, 'CAT-143');
      const usd = (x: number) => x.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
      for (const t of [await docText(d.docxStorageKey!), await pdfText(d.pdfStorageKey!)]) for (const x of [100000, 30000, costs, lienAmount, net]) assert.ok(t.includes(usd(x)), `${what}: ${usd(x)}`);
      await keepDraft(d, `CAT-143_${n}_net_${net}`);
      steps.push({ version: v.versionNumber, what, net, draft: d.draftCode });
    };
    await figures(60000, 7000, 3000, 1, 'lien $7,000, expenses $3,000');
    must('lien', await api('PATCH', `/pi/matters/${m.id}/liens/${(lien.lien || lien).id}`, T, { negotiatedAmount: 6500, finalPayoffAmount: 6500 }));
    await figures(60500, 6500, 3000, 2, 'lien $6,500');
    await cost(125, 2);
    await figures(60375, 6500, 3125, 3, 'one more expense of $125');
    assert.deepEqual((await prisma.pISettlementDisbursementVersion.findMany({ where: { settlementDisbursement: { matterId: m.id } }, orderBy: { versionNumber: 'asc' } })).map((v) => Number(v.netClientRecovery)), [60000, 60500, 60375], 'every version is kept');
    out.push({ cat: 'CAT-143', matter: m.matterNumber, steps });
  });

  keep('official-forms.json', JSON.stringify(out, null, 1));
  await finish();
}

main().catch((e) => { console.error(e); process.exit(1); });
