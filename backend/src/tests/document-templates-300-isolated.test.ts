/**
 * All 300 catalog documents, finished with fictional data, on a real database: the DOCX and the PDF of each one are
 * made and read back. "TEST WORDING" stands where a firm's legal text would be; it is not legal text and is stored
 * only in the test database. Run: TEST_DATABASE_URL=... tsx <this file>
 */
import assert from 'assert/strict';
import { createHash } from 'crypto';
import { PDFParse } from 'pdf-parse';
import PizZip from 'pizzip';
import { startIsolated } from './isolated-harness.js';

const TEST_WORDING = 'TEST WORDING, NOT LEGAL TEXT';

async function main() {
  const t = await startIsolated();
  const { prisma, api, tokens, users, newClient, newMatter, test, finish } = t;
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { catalogRequirements, sectionsOf, specOf } = await import('../modules/documents/catalog/catalog-content.js');
  const { CATALOG_SPECS } = await import('../modules/documents/catalog/catalog-specs.js');
  const { DraftEngine, DRAFT_MARK } = await import('../modules/documents/drafts/draft.engine.js');
  const { DraftService } = await import('../modules/documents/drafts/draft.service.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const items = Catalog.loadCatalog().items;
  const attorney: any = { ...(await prisma.user.findUniqueOrThrow({ where: { id: users.attorney } })), permissions: ['documents:view', 'documents:approve'] };

  await test('The catalog has 300 documents with unique codes, each with a complete specification', async () => {
    assert.equal(items.length, 300);
    assert.equal(new Set(items.map((i) => i.templateCode)).size, 300);
    assert.deepEqual(items.map((i) => i.catalogId), Array.from({ length: 300 }, (_, n) => `CAT-${String(n + 1).padStart(3, '0')}`));
    assert.deepEqual(Object.keys(CATALOG_SPECS).sort(), items.map((i) => i.catalogId).sort());
    for (const item of items) {
      const spec = specOf(item);
      assert.ok(spec.purpose.length > 15 && spec.purpose.endsWith('.'), item.catalogId);
      if (spec.to === 'other') assert.ok(spec.recipient, item.catalogId);
      const phrases = item.fields.split(',').map((p) => p.trim().toLowerCase());
      for (const s of sectionsOf(item)) for (const r of s.replaces) assert.ok(phrases.includes(r), `${item.catalogId}: ${r}`);
      assert.ok(catalogRequirements(item).every((r) => r.label && r.key), item.catalogId);
    }
    assert.equal(items.filter((i) => Catalog.contentStatus(i) === 'NEEDS_FIRM_WORDING').length, 286);
  });

  await test('The API returns all 300, filters them, and shows what each one needs', async () => {
    const get = async (q: string) => (await api('GET', `/documents/automations?limit=300&${q}`, tokens.paralegal)).data;
    const all = await get('');
    assert.equal(all.items.length, 300);
    assert.ok(all.items.every((i: any) => i.purpose && i.kind && i.recipient && i.attorneyReview));
    const summary = (await api('GET', '/documents/automations/summary', tokens.paralegal)).data;
    assert.deepEqual(summary.contentStatus, { BUILT: 14, NEEDS_FIRM_WORDING: 286 });
    for (const [list, param, name] of [[summary.categories, 'category', 'category'], [summary.kinds, 'kind', 'kind'], [summary.practiceAreas, 'practiceArea', 'practiceArea']] as const) {
      let total = 0;
      for (const row of list) {
        const got = await get(`${param}=${encodeURIComponent(row[name])}`);
        assert.equal(got.filteredCount, row.count, `${param} ${row[name]}`);
        total += row.count;
      }
      assert.equal(total, 300);
    }
    const one = (await api('GET', '/documents/automations/CAT-145', tokens.paralegal)).data;
    assert.deepEqual(one.sections.map((s: any) => s.key), ['approval_of_the_settlement', 'authorization_to_pay_out_the_funds', 'statement_that_the_client_understands']);
    assert.deepEqual(one.signatures, ['Client']);
    assert.equal(one.attorneyReview.status, 'AWAITING_WORDING');
    // Seven documents have only text that an attorney writes in each draft: their template has nothing to approve.
    const perDraft = await get('reviewStatus=PER_DRAFT');
    assert.deepEqual(perDraft.items.map((i: any) => i.catalogId), ['CAT-087', 'CAT-118', 'CAT-147', 'CAT-181', 'CAT-217', 'CAT-260', 'CAT-290']);
    assert.equal((await get('reviewStatus=NOT_NEEDED')).filteredCount, 14);
    assert.equal((await get('reviewStatus=AWAITING_WORDING')).filteredCount, 279);
    assert.equal((await api('GET', '/documents/automations/CAT-999', tokens.paralegal)).status, 404);
    const pack = (await api('GET', '/documents/automations/review-package', tokens.attorney)).data;
    assert.equal(pack.total, 286);
    assert.ok(pack.documents.every((d: any) => d.sections.length && d.approvalDate === null && d.reviewer === null));
  });

  await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false });
  const client = await newClient('Dana Reyes');
  await prisma.client.update({ where: { id: client.id }, data: { address: '9 Fictional Way, Testville' } });
  const areas = [...new Set(items.map((i) => i.practiceAreaId))];
  const matters = new Map<string, any>();
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  for (const area of areas) {
    const m = await newMatter(client.id, area, `Fictional ${area}`, { responsibleAttorneyId: users.attorney });
    matters.set(area, m);
    const matterId = m.id;
    await prisma.matter.update({ where: { id: matterId }, data: { courtName: 'Fictional District Court', caseDocketNumber: 'TEST-1' } });
    await prisma.relatedParty.create({ data: { matterId, name: 'Orla Finch', roleId: 'adverse', roleLabel: 'Adverse party' } });
    await prisma.task.create({ data: { taskCode: `T-${area}`, matterId, title: 'Collect papers', assignedToUserId: users.attorney, createdByUserId: users.attorney, dueDate: day('2027-01-05') } });
    await prisma.invoice.create({ data: { invoiceNumber: `INV-${area}`, clientId: client.id, matterId, issueDate: day('2026-11-01'), dueDate: day('2026-12-01'), totalAmount: 400, balanceDue: 400, status: 'Sent' } });
    await prisma.trustSubLedger.create({ data: { ledgerCode: `TL-${area}`, clientId: client.id, matterId, balance: 5000, lastAuditDate: day('2026-11-30') } });
  }
  const id = (a: string) => matters.get(a).id;
  const pi = id('pa-pi');
  await prisma.incident.create({ data: { matterId: pi, incidentDate: day('2026-02-03'), incidentLocation: 'Main St', accidentType: 'Rear-end crash', description: 'Struck from behind', policeAgency: 'Testville PD', reportNumber: 'R-77' } });
  await prisma.insurancePolicy.create({ data: { matterId: pi, coverageType: 'Liability', insuranceCompany: 'Fictional Mutual', policyNumber: 'P-5', claimNumber: 'CL-5', adjusterName: 'Ada Quist', insuredName: 'Orla Finch' } });
  const provider = await prisma.medicalProvider.create({ data: { matterId: pi, providerName: 'Test Clinic', facilityAddress: '1 Clinic Rd', treatmentStartDate: day('2026-02-04'), treatmentEndDate: day('2026-05-01') } });
  await prisma.medicalRecordRequest.create({ data: { matterId: pi, providerId: provider.id, requestCode: 'RQ-1', authorizationSigned: true, authorizationDate: day('2026-02-10') } });
  await prisma.pIDamagesRecord.create({ data: { matterId: pi, injuryCategory: 'Neck strain', anatomicalLocation: 'Neck', severityGrade: 'Moderate' } });
  await prisma.pIWageLossRecord.create({ data: { matterId: pi, employerName: 'Test Bakery', jobTitle: 'Baker', basePayRate: 20, startDate: day('2026-02-04'), totalLostWages: 1200 } });
  await prisma.pILien.create({ data: { matterId: pi, lienholderName: 'Test Hospital', category: 'Hospital', assertedAmount: 3000, verifiedAmount: 3000, negotiatedAmount: 3000, finalPayoffAmount: 3000, status: 'Negotiated' } });
  await prisma.pIDemandPackage.create({ data: { matterId: pi, demandTitle: 'Demand', recipientCarrier: 'Fictional Mutual', claimNumber: 'CL-5', demandedAmount: 50000, deadlineDate: day('2027-02-01') } });
  await prisma.expense.create({ data: { expenseCode: 'EXP-T1', matterId: pi, incurredByUserId: users.attorney, date: day('2026-06-01'), category: 'Filing', amount: 300 } });
  const made = await api('POST', `/pi/matters/${pi}/settlements`, tokens.attorney, { grossSettlementAmount: 30000, contingencyFeePercentage: 33.33 });
  assert.ok([200, 201].includes(made.status), made.message);
  const dep = await api('POST', '/trust/deposits', tokens.super_admin, { matterId: pi, amount: 30000, sourceReference: 'CHK-1', purpose: 'Settlement deposit' });
  const settled = await prisma.pISettlementDisbursementVersion.findFirstOrThrow({ where: { settlementDisbursement: { matterId: pi } } });
  const paid = await api('POST', `/pi/matters/${pi}/settlements/${settled.id}/execute`, tokens.super_admin, { settlementDepositIds: [dep.data.transaction.id] });
  assert.ok([200, 201].includes(paid.status), paid.message);
  await prisma.bankruptcyCase.create({ data: { matterId: id('pa-bk'), chapter: 'Chapter 7', caseNumber: 'BK-1', trusteeName: 'Tess Trustee', monthlyGrossIncome: 4100, meeting341Date: day('2027-01-20'), creditors: { create: [{ creditorName: 'Test Bank', claimType: 'Unsecured Nonpriority', claimAmount: 900 }] } } });
  await prisma.immigrationCase.create({ data: { matterId: id('pa-imm'), visaCategory: 'H-1B', beneficiaryName: 'Ana Lima', parties: { create: [{ name: 'Ana Lima', relationshipRole: 'Principal Beneficiary' }] } } });
  await prisma.probateCase.create({ data: { matterId: id('pa-prob'), decedentName: 'Abel Reyes', dateOfDeath: day('2026-03-03'), personalRepName: 'Dana Reyes', beneficiaries: { create: [{ name: 'Milo Reyes', relationship: 'Child', sharePercent: 50 }] }, assets: { create: [{ assetType: 'Bank Account', description: 'Savings', estimatedValue: 8000 }] } } });
  await prisma.familyLawCase.create({ data: { matterId: id('pa-fam'), caseType: 'Divorce', courtDocketNumber: 'FAM-1', custodyArrangement: 'Joint', monthlyChildSupport: 500, orders: { create: [{ orderTitle: 'Temporary order', orderType: 'Temporary', entryDate: day('2026-07-01') }] } } });
  await prisma.criminalCase.create({ data: { matterId: id('pa-crim'), defendantName: 'Dana Reyes', courtJurisdiction: 'Fictional Justice Court', prosecutingAgency: 'Test County', charges: { create: [{ countNumber: 1, statuteCode: 'TEST-CODE', chargeTitle: 'Test charge', severityClass: 'Infraction' }] } } });
  await prisma.appealsCase.create({ data: { matterId: id('pa-app'), appellateCourt: 'Fictional Court of Appeals', openingBriefDeadline: day('2027-03-01') } });
  await prisma.evictionsCase.create({ data: { matterId: id('pa-evict'), propertyAddress: '4 Oak St', tenantName: 'T. Hall', landlordName: 'Dana Reyes', monthlyRent: 900, outstandingBalance: 1800 } });
  const lit = await prisma.litigationCase.create({ data: { matterId: id('pa-civ'), courtName: 'Fictional District Court' } });
  await prisma.discoveryRequest.create({ data: { litigationCaseId: lit.id, title: 'First set', category: 'Interrogatories', propoundingParty: 'Plaintiff', respondingParty: 'Defendant', dueDate: day('2027-01-15') } });

  // Two documents have lines that are printed only when the event that starts them says so.
  const CONDITIONS: Record<string, object> = { 'CAT-001': { is_rescheduled: true }, 'CAT-003': { scan_incomplete: true } };
  // A typed fact must be the record's own, or the draft is stopped.
  const ON_RECORD: Record<string, string> = { Lienholder: 'Test Hospital', tenant_name: 'T. Hall', property_address: '4 Oak St' };
  const typed = (item: any) => ({
    ...CONDITIONS[item.catalogId],
    ...Object.fromEntries(
      catalogRequirements(item)
        .filter((r) => r.source === 'input')
        .map((r) => [r.key, ON_RECORD[r.key] ? ON_RECORD[r.key] : r.type === 'date' ? '2026-10-09' : r.type === 'currency' ? 1234.5 : `Entry for ${r.key.replace(/_/g, ' ')}`])
    ),
  });
  const shown = (r: any) => (ON_RECORD[r.key] ? ON_RECORD[r.key] : r.type === 'date' ? 'October 9, 2026' : r.type === 'currency' ? '$1,234.50' : `Entry for ${r.key.replace(/_/g, ' ')}`);
  const RAW = /\{\{|\}\}|undefined|\bnull\b|\[object|NaN|Invalid Date|GMT|CustomField|\[MISSING|\[FIRM-APPROVED|CAT-\d{3}/;
  const tally = { facts: 0, wordingBlocked: 0, docx: 0, pdf: 0, rebuilt: 0 };
  /** Six at a time, so the computer and the database are not flooded. */
  const each = async (work: (item: any, problems: string[]) => Promise<void>) => {
    const queue = [...items];
    const problems: string[] = [];
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
          try {
            await work(item, problems);
          } catch (e: any) {
            problems.push(`${item.catalogId}: ${e.message} ${JSON.stringify(e.details?.missingFields?.map((f: any) => f.placeholderTag) || '')}`);
          }
        }
      })
    );
    problems.forEach((p) => console.log(`PROBLEM ${p}`));
    assert.equal(problems.length, 0, `${problems.length} document problem(s), listed above`);
  };

  await test('All 300: with records and typed facts complete, only firm wording is still missing', async () => {
    await each(async (item, problems) => {
      const v = await DraftService.validateDraft({ matterId: id(item.practiceAreaId), templateId: item.templateCode, customOverrides: typed(item) }, attorney);
      const open = v.missingFields.filter((f) => f.reason === 'APPROVED_WORDING_REQUIRED').length;
      if (v.missingFields.length !== open) problems.push(`${item.catalogId}: ${v.missingFields.filter((f) => f.reason !== 'APPROVED_WORDING_REQUIRED').map((f) => f.placeholderTag)}`);
      else tally.facts++;
      if (open !== sectionsOf(item).length) problems.push(`${item.catalogId}: ${open} sections open`);
      const bare = await DraftService.validateDraft({ matterId: id(item.practiceAreaId), templateId: item.templateCode }, attorney);
      const needsTyping = catalogRequirements(item).some((r) => r.source === 'input' && r.required);
      if (needsTyping && !bare.missingFields.some((f) => f.reason === 'MISSING_DATA')) problems.push(`${item.catalogId}: missing facts not reported`);
      if (open) {
        const refused = await DraftService.generateDraft({ matterId: id(item.practiceAreaId), templateId: item.templateCode, customOverrides: typed(item), allowIncomplete: false }, attorney, {}).catch((e) => e);
        if (refused?.code !== 'MISSING_REQUIRED_LEGAL_DATA') problems.push(`${item.catalogId}: made without wording`);
        else tally.wordingBlocked++;
      }
    });
    assert.equal(tally.wordingBlocked, 286);
  });

  await test('All 300: the finished DOCX and PDF hold the right facts and nothing raw, internal or invented', async () => {
    await each(async (item, problems) => {
      const say = (what: string) => problems.push(`${item.catalogId}: ${what}`);
      const inputs = typed(item);
      const wording = Object.fromEntries(sectionsOf(item).map((s) => [s.key, `${TEST_WORDING}: ${s.key}`]));
      const draft = await DraftService.generateDraft(
        { matterId: id(item.practiceAreaId), templateId: item.templateCode, title: item.title, customOverrides: { ...inputs, ...(Object.keys(wording).length ? { approvedWording: wording } : {}) }, allowIncomplete: false },
        attorney,
        {}
      );
      if (draft.reviewState !== 'TECHNICALLY_GENERATED') say(`state ${draft.reviewState}`);
      const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id: draft.id } });
      const docx = await StorageService.readFile(row.docxStorageKey!);
      const text = DraftEngine.extractTextFromDocx(docx).join('\n');
      // CAT-143 and CAT-144 have the firm's earlier layout, which names their own code.
      const bad = text.replace(/\((CAT-143|CAT-144)\)/g, '').match(RAW);
      if (bad) say(`prints ${bad[0]}: ${text.slice(Math.max(0, bad.index! - 60), bad.index! + 60)}`);
      if (!text.includes(`Dana Reyes ${t.run}`)) say('client name');
      if (!text.includes(`Isolated attorney ${t.run}`)) say('attorney name');
      for (const r of catalogRequirements(item)) if (r.source === 'input' && !text.includes(shown(r))) say(`does not print ${r.key}`);
      for (const w of Object.values(wording)) if (!text.includes(w)) say('wording not printed');
      if (specOf(item).to === 'court' && text.includes(matters.get(item.practiceAreaId).matterNumber)) say("prints the firm's own matter number on a court paper");
      tally.docx++;

      const pdf = await StorageService.readFile(row.pdfStorageKey!);
      const parser = new PDFParse({ data: new Uint8Array(pdf) });
      const flat = (x: string) => x.replace(/\s+/g, '');
      const pdfText = flat((await parser.getText()).text);
      await parser.destroy();
      if (!pdfText.includes(flat(DRAFT_MARK))) say('PDF not marked as a draft');
      // The date the PDF was made is the firm's date, the same one the document carries.
      const dated = text.match(/(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g) || [];
      const made = pdfText.match(/Generated:([A-Z][a-z]+\d{1,2},\d{4})/)?.[1];
      if (!made || !dated.some((x) => flat(x) === made)) say(`PDF made on ${made}, document dated ${dated[0]}`);
      // Headings are bold and stay with the text below them.
      const xml = new PizZip(docx).file('word/document.xml')!.asText();
      if (/>SIGNATURES<\/w:t><\/w:r><\/w:p><w:p><w:r>/.test(xml)) say('the signature heading can stand alone at the end of a page');
      for (const s of sectionsOf(item)) {
        if (!xml.includes(`<w:p><w:pPr><w:keepNext/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${s.title.toUpperCase().replace(/&/g, '&amp;').replace(/'/g, '&apos;')}</w:t>`)) say(`heading ${s.title}`);
      }
      for (const line of text.split('\n').filter((l) => /^[\x20-\x7e]{6,60}$/.test(l))) {
        if (!pdfText.includes(flat(line))) { say(`PDF lacks "${line}"`); break; }
      }
      tally.pdf++;

      if (item.number % 25 === 0) {
        const again = await (DraftService as any).ensureDraftDocxBuffer({ ...draft, docxStorageKey: null }, attorney);
        if (createHash('sha256').update(again).digest('hex') !== createHash('sha256').update(docx).digest('hex')) say('a rebuilt file differs');
        tally.rebuilt++;
      }
    });
    assert.equal(tally.docx, 300);
    assert.equal(tally.pdf, 300);
  });

  await test('Optional and conditional lines appear only when their record exists', async () => {
    const plain = await DraftService.generateDraft({ matterId: id('pa-civ'), templateId: 'CAT-003', customOverrides: { ...typed(items[2]), scan_incomplete: false, unread_sources: undefined }, allowIncomplete: true }, attorney, {});
    const plainText = DraftEngine.extractTextFromDocx(await StorageService.readFile(plain.docxStorageKey!)).join('\n');
    assert.ok(!plainText.includes('NOT READ'));
    const bare = await newMatter(client.id, 'pa-pi', 'Bare', { responsibleAttorneyId: users.attorney });
    const textFor = async (matterId: string) => {
      const d = await DraftService.generateDraft({ matterId, templateId: 'CAT-096', allowIncomplete: true }, attorney, {});
      return DraftEngine.extractTextFromDocx(await StorageService.readFile(d.docxStorageKey!)).join('\n');
    };
    const [full, empty] = [await textFor(pi), await textFor(bare.id)];
    for (const line of ['Police report: Testville PD', 'Policy number: P-5', 'Location: Main St']) assert.ok(full.includes(line), line);
    for (const label of ['Police report', 'Policy number', 'Location']) assert.ok(!empty.includes(label), label);
    assert.match(empty, /Claim number: \[MISSING: insurance claim number\]/);
  });

  console.log(`TALLY ${JSON.stringify(tally)}`);
  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
