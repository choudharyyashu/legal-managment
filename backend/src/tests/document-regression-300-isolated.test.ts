/**
 * Regression test over all 300 catalog documents, on a real database, asked for in the client's review of
 * 27 December 2026: wrong dates, names, amounts and parties, conditional language and leftover demonstration data.
 *
 * Every document is made for two fictional clients whose facts are all different. A value of the other client, or of
 * the same client's other matters, must never appear, and every date and dollar amount must belong to that matter.
 * "TEST WORDING" stands where a firm's legal text would be. It is not legal text.
 *
 * Run: TEST_DATABASE_URL=... [RESULT_CSV=file.csv] [EVIDENCE_DIR=folder] tsx <this file>
 * EVIDENCE_DIR keeps the Word and PDF files of each document before and after the change, and evidence.json.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PDFParse } from 'pdf-parse';
import { startIsolated } from './isolated-harness.js';

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const long = (d: string) => day(d).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** Two complete sets of facts. No value stands in both, and none is used in two practice areas. */
const WORLDS = {
  A: {
    client: 'Avery Stonebridge', address: '9 Larkspur Way, Testville', phone: '801-555-0141', typedDate: '2026-10-09', typedAmount: 1234.5,
    court: 'Alder District Court', docket: 'ALD-1101', adverse: 'Orla Finch', task: 'Collect alder papers', taskDue: '2027-01-05', invoice: 411.1, invoiceDue: '2026-12-01', trust: 5010,
    pi: { date: '2026-02-03', place: 'Alder Street', type: 'Rear-end crash', what: 'Struck from behind at a light', agency: 'Alder Police', report: 'R-7701', insurer: 'Alder Mutual', policy: 'POL-A-500', claim: 'CLM-A-500', adjuster: 'Ada Quist', insured: 'Orla Finch', provider: 'Alder Clinic', providerAddress: '1 Alder Clinic Rd', from: '2026-02-04', to: '2026-05-01', injury: 'Neck strain', employer: 'Alder Bakery', wages: 1201, lienholder: 'Alder Hospital', lien: 3001, demand: 50001, demandDue: '2027-02-01', expense: 301, gross: 30000, pct: 33.33 },
    bk: { chapter: 'Chapter 7', number: 'BK-A-71', trustee: 'Tess Alderman', income: 4101, meeting: '2027-01-20', creditor: 'Alder Bank', claim: 901 },
    imm: { visa: 'H-1B', beneficiary: 'Ana Lima' },
    prob: { decedent: 'Abel Stonebridge', died: '2026-03-03', rep: 'Greta Stonebridge', heir: 'Milo Stonebridge', asset: 'Alder savings', value: 8001, number: 'PRB-A-31' },
    fam: { custody: 'Joint physical custody', child: 501, order: 'Alder temporary order', entered: '2026-07-01', number: 'FAM-A-11' },
    crim: { court: 'Alder Justice Court', agency: 'Alder County Attorney', statute: 'ALD-CODE-1', charge: 'Alder test charge', number: 'CR-A-21' },
    app: { court: 'Alder Court of Appeals', brief: '2027-03-01', number: 'APP-A-61' },
    evict: { property: '4 Alder Oak St', tenant: 'Tobias Hall', rent: 902, balance: 1804 },
    civ: { request: 'Alder first set', due: '2027-01-15' },
  },
  B: {
    client: 'Bianca Thornwell', address: '77 Juniper Court, Mocktown', phone: '801-555-0177', typedDate: '2026-09-17', typedAmount: 987.65,
    court: 'Birch District Court', docket: 'BIR-2202', adverse: 'Percy Vole', task: 'Gather birch files', taskDue: '2027-02-11', invoice: 622.2, invoiceDue: '2026-12-19', trust: 6020,
    pi: { date: '2026-06-21', place: 'Birch Avenue', type: 'Slip and fall', what: 'Fell on a wet floor', agency: 'Birch Sheriff', report: 'R-8802', insurer: 'Birch Casualty', policy: 'POL-B-900', claim: 'CLM-B-900', adjuster: 'Boris Penn', insured: 'Percy Vole', provider: 'Birch Medical', providerAddress: '2 Birch Medical Dr', from: '2026-06-22', to: '2026-08-14', injury: 'Wrist fracture', employer: 'Birch Garage', wages: 2302, lienholder: 'Birch Health Plan', lien: 7402, demand: 120002, demandDue: '2027-03-12', expense: 1150.25, gross: 82000, pct: 40 },
    bk: { chapter: 'Chapter 13', number: 'BK-B-82', trustee: 'Ulric Birchall', income: 6202, meeting: '2027-02-24', creditor: 'Birch Lending', claim: 1502 },
    imm: { visa: 'Family based', beneficiary: 'Luis Prado' },
    prob: { decedent: 'Edith Thornwell', died: '2026-04-14', rep: 'Hugo Thornwell', heir: 'Nora Thornwell', asset: 'Birch brokerage', value: 9102, number: 'PRB-B-42' },
    fam: { custody: 'Sole legal custody', child: 702, order: 'Birch interim order', entered: '2026-08-05', number: 'FAM-B-22' },
    crim: { court: 'Birch Municipal Court', agency: 'Birch City Prosecutor', statute: 'BIR-CODE-2', charge: 'Birch test charge', number: 'CR-B-32' },
    app: { court: 'Birch Appellate Division', brief: '2027-04-06', number: 'APP-B-72' },
    evict: { property: '8 Birch Elm Ave', tenant: 'Una Marsh', rent: 1303, balance: 2606 },
    civ: { request: 'Birch second set', due: '2027-02-26' },
  },
} as const;
type World = keyof typeof WORLDS;
const AREA_KEY: Record<string, string> = { 'pa-pi': 'pi', 'pa-bk': 'bk', 'pa-imm': 'imm', 'pa-prob': 'prob', 'pa-fam': 'fam', 'pa-crim': 'crim', 'pa-app': 'app', 'pa-evict': 'evict', 'pa-civ': 'civ' };

/** Names and numbers from the firm's demonstration matters and from sample data in earlier versions. */
const DEMO = /Zylber|Kiran|Jenkins|Acme|Wasatch|Summit Bio|\bVance\b|\bReyes\b|John Doe|Jane Doe|Jane Smith|John Smith|\bDemo\b|\bSample\b|Lorem|\bTBD\b|\bXXX|123 Main|555-1234|example\.com/i;
const RAW = /\{\{|\}\}|undefined|\bnull\b|\[object|NaN|Invalid Date|GMT|CustomField|\[MISSING|\[FIRM-APPROVED/;
const LONG_DATE = /(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g;
const TEST_WORDING = 'TEST WORDING, NOT LEGAL TEXT';

/** One fact per practice area typed differently from the record. */
const WRONG_FACT: Record<string, Record<string, string>> = {
  'pa-pi': { claim_number: 'WRONG-999' }, 'pa-bk': { trustee_name: 'Wrong Trustee' }, 'pa-imm': { beneficiary_name: 'Wrong Beneficiary' },
  'pa-prob': { decedent_name: 'Wrong Decedent' }, 'pa-fam': { custody_arrangement: 'Wrong custody' }, 'pa-crim': { defendant_name: 'Wrong Defendant' },
  'pa-app': { opening_brief_deadline: '2025-01-01' }, 'pa-evict': { tenant_name: 'Wrong Tenant' }, 'pa-civ': { case_number: 'WRONG-999' },
};

async function main() {
  const t = await startIsolated({ backgroundDrafts: true });
  const { prisma, api, tokens, users, newClient, newMatter, test, finish } = t;
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { catalogRequirements, sectionsOf, specOf } = await import('../modules/documents/catalog/catalog-content.js');
  const { DraftEngine, DRAFT_MARK } = await import('../modules/documents/drafts/draft.engine.js');
  const { DraftService } = await import('../modules/documents/drafts/draft.service.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const { AutoDraftService } = await import('../modules/documents/events/auto-draft.service.js');
  const { CatalogEventRegistry, toCatalogEventKey } = await import('../modules/documents/events/catalog-event-registry.js');
  const { startKind } = await import('../modules/documents/events/catalog-start-rules.js');
  const items = Catalog.loadCatalog().items;
  const attorneyUser = await prisma.user.findUniqueOrThrow({ where: { id: users.attorney } });
  const attorney: any = { ...attorneyUser, permissions: ['documents:view', 'documents:approve'] };
  const published = await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false });
  assert.equal(published.status, 200, published.message);

  const areas = [...new Set(items.map((i) => i.practiceAreaId))];
  const matters: Record<World, Map<string, any>> = { A: new Map(), B: new Map() };

  for (const w of ['A', 'B'] as World[]) {
    const f = WORLDS[w];
    const client = await newClient(f.client);
    await prisma.client.update({ where: { id: client.id }, data: { address: f.address, phone: f.phone } });
    for (const area of areas) {
      const m = await newMatter(client.id, area, `Matter ${w} ${area}`, { responsibleAttorneyId: users.attorney });
      matters[w].set(area, m);
      const matterId = m.id;
      await prisma.matter.update({ where: { id: matterId }, data: { courtName: f.court, caseDocketNumber: f.docket } });
      await prisma.relatedParty.create({ data: { matterId, name: f.adverse, roleId: 'adverse', roleLabel: 'Adverse party' } });
      await prisma.task.create({ data: { taskCode: `T${w}-${area}`, matterId, title: f.task, assignedToUserId: users.attorney, createdByUserId: users.attorney, dueDate: day(f.taskDue) } });
      await prisma.invoice.create({ data: { invoiceNumber: `INV-${w}-${area}`, clientId: client.id, matterId, issueDate: day('2026-11-01'), dueDate: day(f.invoiceDue), totalAmount: f.invoice, balanceDue: f.invoice, status: 'Sent' } });
      await prisma.trustSubLedger.create({ data: { ledgerCode: `TL-${w}-${area}`, clientId: client.id, matterId, balance: f.trust, lastAuditDate: day('2026-11-30') } });
    }
    const id = (a: string) => matters[w].get(a).id;
    const pi = id('pa-pi');
    const p = f.pi;
    await prisma.incident.create({ data: { matterId: pi, incidentDate: day(p.date), incidentLocation: p.place, accidentType: p.type, description: p.what, policeAgency: p.agency, reportNumber: p.report } });
    await prisma.insurancePolicy.create({ data: { matterId: pi, coverageType: 'Liability', insuranceCompany: p.insurer, policyNumber: p.policy, claimNumber: p.claim, adjusterName: p.adjuster, insuredName: p.insured } });
    const provider = await prisma.medicalProvider.create({ data: { matterId: pi, providerName: p.provider, facilityAddress: p.providerAddress, treatmentStartDate: day(p.from), treatmentEndDate: day(p.to) } });
    await prisma.medicalRecordRequest.create({ data: { matterId: pi, providerId: provider.id, requestCode: `RQ-${w}`, authorizationSigned: true, authorizationDate: day(p.from) } });
    await prisma.pIDamagesRecord.create({ data: { matterId: pi, injuryCategory: p.injury, anatomicalLocation: 'Upper body', severityGrade: 'Moderate' } });
    await prisma.pIWageLossRecord.create({ data: { matterId: pi, employerName: p.employer, jobTitle: 'Worker', basePayRate: 20, startDate: day(p.from), totalLostWages: p.wages } });
    await prisma.pILien.create({ data: { matterId: pi, lienholderName: p.lienholder, category: 'Hospital', assertedAmount: p.lien, verifiedAmount: p.lien, negotiatedAmount: p.lien, finalPayoffAmount: p.lien, status: 'Negotiated' } });
    await prisma.pIDemandPackage.create({ data: { matterId: pi, demandTitle: 'Demand', recipientCarrier: p.insurer, claimNumber: p.claim, demandedAmount: p.demand, deadlineDate: day(p.demandDue) } });
    await prisma.expense.create({ data: { expenseCode: `EXP-${w}`, matterId: pi, incurredByUserId: users.attorney, date: day(p.from), category: 'Filing', amount: p.expense } });
    const made = await api('POST', `/pi/matters/${pi}/settlements`, tokens.attorney, { grossSettlementAmount: p.gross, contingencyFeePercentage: p.pct });
    assert.ok(made.status < 300, made.message);
    const settled = await prisma.pISettlementDisbursementVersion.findFirstOrThrow({ where: { settlementDisbursement: { matterId: pi } } });
    const paid = await api('POST', `/pi/matters/${pi}/settlements/${settled.id}/execute`, tokens.super_admin, {});
    assert.ok(paid.status < 300, paid.message);
    await prisma.bankruptcyCase.create({ data: { matterId: id('pa-bk'), chapter: f.bk.chapter, caseNumber: f.bk.number, trusteeName: f.bk.trustee, monthlyGrossIncome: f.bk.income, meeting341Date: day(f.bk.meeting), creditors: { create: [{ creditorName: f.bk.creditor, claimType: 'Unsecured Nonpriority', claimAmount: f.bk.claim }] } } });
    await prisma.immigrationCase.create({ data: { matterId: id('pa-imm'), visaCategory: f.imm.visa, beneficiaryName: f.imm.beneficiary, parties: { create: [{ name: f.imm.beneficiary, relationshipRole: 'Principal Beneficiary' }] } } });
    await prisma.probateCase.create({ data: { matterId: id('pa-prob'), decedentName: f.prob.decedent, dateOfDeath: day(f.prob.died), personalRepName: f.prob.rep, courtCaseNumber: f.prob.number, beneficiaries: { create: [{ name: f.prob.heir, relationship: 'Child', sharePercent: 50 }] }, assets: { create: [{ assetType: 'Account', description: f.prob.asset, estimatedValue: f.prob.value }] } } });
    await prisma.familyLawCase.create({ data: { matterId: id('pa-fam'), caseType: 'Divorce', courtDocketNumber: f.fam.number, custodyArrangement: f.fam.custody, monthlyChildSupport: f.fam.child, orders: { create: [{ orderTitle: f.fam.order, orderType: 'Temporary', entryDate: day(f.fam.entered) }] } } });
    await prisma.criminalCase.create({ data: { matterId: id('pa-crim'), defendantName: client.name, courtJurisdiction: f.crim.court, prosecutingAgency: f.crim.agency, caseDocketNumber: f.crim.number, charges: { create: [{ countNumber: 1, statuteCode: f.crim.statute, chargeTitle: f.crim.charge, severityClass: 'Infraction' }] } } });
    await prisma.appealsCase.create({ data: { matterId: id('pa-app'), appellateCourt: f.app.court, openingBriefDeadline: day(f.app.brief), appellateDocketNumber: f.app.number } });
    await prisma.evictionsCase.create({ data: { matterId: id('pa-evict'), propertyAddress: f.evict.property, tenantName: f.evict.tenant, landlordName: client.name, monthlyRent: f.evict.rent, outstandingBalance: f.evict.balance } });
    const lit = await prisma.litigationCase.create({ data: { matterId: id('pa-civ'), courtName: f.court } });
    await prisma.discoveryRequest.create({ data: { litigationCaseId: lit.id, title: f.civ.request, category: 'Interrogatories', propoundingParty: 'Plaintiff', respondingParty: 'Defendant', dueDate: day(f.civ.due) } });
  }

  const cents = (n: number) => Math.round(n * 100) / 100;
  const settlement = (w: World) => {
    const p = WORLDS[w].pi;
    const fee = cents((p.gross * p.pct) / 100);
    return { gross: p.gross, fee, costs: p.expense, liens: p.lien, net: cents(p.gross - fee - p.expense - p.lien) };
  };
  const clientName = (w: World) => `${WORLDS[w].client} ${t.run}`;

  /** What each record field must print, worked out from the facts above and not from the software. */
  const expected = (w: World, area: string): Record<string, string | string[]> => {
    const f = WORLDS[w];
    const p = f.pi;
    const s = settlement(w);
    const m = matters[w].get(area);
    return {
      'Client.name': clientName(w), 'Client.address': f.address, 'Matter.title': m.title, 'ResponsibleAttorney.name': attorneyUser.name,
      'Records.team': attorneyUser.name, 'Records.contactMethods': [f.phone, f.address], 'Court.name': f.court, 'Court.caseDocketNumber': f.docket,
      'Records.parties': [clientName(w), f.adverse], 'Records.relatedParties': f.adverse, 'Records.openTasks': [f.task, long(f.taskDue)], 'Records.openTasksOrNone': f.task,
      'Records.feeTerms': '$300.00 per hour', 'Records.openInvoices': [`INV-${w}-${area}`, usd(f.invoice), long(f.invoiceDue)],
      'TrustLedger.ledgerCode': `TL-${w}-${area}`, 'TrustLedger.balanceFormatted': usd(f.trust), 'TrustLedger.payorName': p.insurer, 'TrustLedger.depositAmountFormatted': usd(p.gross),
      'Incident.accidentDate': long(p.date), 'Incident.accidentType': p.type, 'Incident.incidentLocation': p.place, 'Records.incidentSummary': [p.type, long(p.date), p.place],
      'Incident.reportNumber': p.report, 'Incident.policeAgency': p.agency, 'Incident.description': p.what, 'Records.policeReport': [p.agency, p.report],
      'Insurance.insuredName': p.insured, 'Insurance.carrierName': p.insurer, 'Insurance.adjusterName': p.adjuster, 'Insurance.claimNumber': p.claim, 'Insurance.policyNumber': p.policy,
      'MedicalProvider.name': p.provider, 'MedicalProvider.address': p.providerAddress, 'MedicalProvider.treatmentDates': [long(p.from), long(p.to)], 'Records.providers': [p.provider, long(p.from), long(p.to)],
      'Records.authorizationStatus': long(p.from), 'Records.injuries': p.injury, 'WageLoss.employerName': p.employer, 'WageLoss.totalLostWages': usd(p.wages), 'Specials.totalLostWages': usd(p.wages),
      'Records.caseExpenses': usd(p.expense), 'Records.liens': [p.lienholder, usd(p.lien)], 'Records.lienholders': p.lienholder,
      'Demand.recipientCarrier': p.insurer, 'Demand.claimNumber': p.claim, 'Demand.demandedAmount': usd(p.demand), 'Demand.deadlineDate': long(p.demandDue),
      'Settlement.grossRecoveryFormatted': usd(s.gross), 'Settlement.attorneyFeeFormatted': usd(s.fee), 'Settlement.totalExpensesFormatted': usd(s.costs), 'Settlement.totalLiensFormatted': usd(s.liens),
      'Settlement.netClientRecoveryFormatted': usd(s.net), 'Settlement.totalAdvancesFormatted': '$0.00', 'Settlement.otherDeductionsFormatted': '$0.00', 'Records.settlementPayments': [usd(s.fee), usd(s.costs), usd(s.liens), usd(s.net)],
      'Bankruptcy.chapter': f.bk.chapter, 'Bankruptcy.trusteeName': f.bk.trustee, 'Bankruptcy.caseNumber': f.bk.number, 'Bankruptcy.debtorType': 'Individual', 'Bankruptcy.monthlyGrossIncome': usd(f.bk.income), 'Bankruptcy.meeting341Date': long(f.bk.meeting), 'Records.creditors': [f.bk.creditor, usd(f.bk.claim)],
      'Immigration.visaCategory': f.imm.visa, 'Immigration.beneficiaryName': f.imm.beneficiary, 'Records.immigrationParties': f.imm.beneficiary, 'Records.discoveryRequests': [f.civ.request, long(f.civ.due)],
      'Probate.decedentName': f.prob.decedent, 'Probate.personalRepName': f.prob.rep, 'Records.beneficiaries': f.prob.heir, 'Records.estateAssets': [f.prob.asset, usd(f.prob.value)],
      'FamilyLaw.custodyArrangement': f.fam.custody, 'FamilyLaw.courtDocketNumber': f.fam.number, 'Records.familySupport': usd(f.fam.child), 'Records.familyOrders': [f.fam.order, long(f.fam.entered)],
      'Criminal.defendantName': clientName(w), 'Criminal.courtJurisdiction': f.crim.court, 'Criminal.prosecutingAgency': f.crim.agency, 'Records.charges': [f.crim.charge, f.crim.statute],
      'Appeals.appellateCourt': f.app.court, 'Appeals.openingBriefDeadline': long(f.app.brief), 'Evictions.propertyAddress': f.evict.property, 'Records.evictionParties': [clientName(w), f.evict.tenant],
      'Evictions.monthlyRent': usd(f.evict.rent), 'Evictions.outstandingBalance': usd(f.evict.balance), 'PracticeArea.name': m.practiceArea?.name || '', 'Settlement.versionNumber': '1', 'Matter.matterNumber': m.matterNumber,
      'Records.questionnaireStatus': '', 'TrustLedger.availabilityStatus': 'Deposit recorded',
    };
  };

  const leaves = (x: any): any[] => (x && typeof x === 'object' ? Object.values(x).flatMap(leaves) : [x]);
  const isDate = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
  /** Texts that name a fact. Amounts and dates are checked on their own, against the full list of allowed ones. */
  const words = (x: any) => leaves(x).filter((v) => typeof v === 'string' && !isDate(v) && v.length > 5).map(String);
  const shared = (w: World) => { const { pi, bk, imm, prob, fam, crim, app, evict, civ, ...rest } = WORLDS[w]; return rest; };
  const own = (w: World, area: string) => ({ ...shared(w), case: (WORLDS[w] as any)[AREA_KEY[area]] });
  const foreignWords = (w: World, area: string) => {
    const mine = new Set(words(own(w, area)));
    const others = [WORLDS[w === 'A' ? 'B' : 'A'], ...Object.entries(AREA_KEY).filter(([a]) => a !== area).map(([, k]) => (WORLDS[w] as any)[k])];
    return [...new Set(others.flatMap(words))].filter((v) => !mine.has(v));
  };
  const allowedDates = (w: World, area: string) => new Set([...leaves(own(w, area)).filter(isDate).map(long)]);
  const allowedAmounts = (w: World, area: string) => {
    const s = settlement(w);
    // The trust balance after the deposit and after each payout.
    const running = [s.fee, s.costs, s.liens, s.net].reduce((b, x) => [...b, cents(b[b.length - 1] - x)], [WORLDS[w].trust + s.gross]);
    return new Set(['$0.00', '$300.00', ...leaves(own(w, area)).filter((v) => typeof v === 'number').map(usd), ...(area === 'pa-pi' ? [...Object.values(s), ...running].map(usd) : [])]);
  };

  /** Facts these forms ask for although the matter has a record of them: staff type what the record says. */
  const typedFromRecord = (w: World): Record<string, string> => ({ Lienholder: WORLDS[w].pi.lienholder, AgreedAmount: usd(WORLDS[w].pi.lien), tenant_name: WORLDS[w].evict.tenant, property_address: WORLDS[w].evict.property });
  const CONDITIONS: Record<string, object> = { 'CAT-001': { is_rescheduled: true }, 'CAT-003': { scan_incomplete: true } };
  const inputsOf = (item: any) => catalogRequirements(item).filter((r) => r.source === 'input');
  const typed = (item: any, w: World): Record<string, any> => ({
    ...CONDITIONS[item.catalogId],
    ...Object.fromEntries(inputsOf(item).map((r) => [r.key, typedFromRecord(w)[r.key] ?? (r.type === 'date' ? WORLDS[w].typedDate : r.type === 'currency' ? WORLDS[w].typedAmount : `Entry ${w}${w} for ${r.key.replace(/_/g, ' ')}`)])),
  });
  const shown = (r: any, w: World) => typedFromRecord(w)[r.key] ?? (r.type === 'date' ? long(WORLDS[w].typedDate) : r.type === 'currency' ? usd(WORLDS[w].typedAmount) : `Entry ${w}${w} for ${r.key.replace(/_/g, ' ')}`);
  const wordingOf = (item: any, w: World) => {
    const sections = Object.fromEntries(sectionsOf(item).map((s) => [s.key, `${TEST_WORDING} ${w}${w}: ${s.key}. The firm represents ${WORLDS[w].client}.`]));
    return Object.keys(sections).length ? { approvedWording: sections } : {};
  };

  const COLUMNS = ['trigger', 'facts', 'isolation', 'wordPdf', 'contradictionBlocked', 'unauthorizedBlocked', 'approval', 'changeVersion'] as const;
  const results = new Map(items.map((i) => [i.catalogId, { item: i, done: {} as Record<string, boolean>, notes: [] as string[] }]));
  /** Six at a time, so the computer and the database are not flooded. */
  const each = async (column: (typeof COLUMNS)[number], work: (item: any, say: (what: string) => void) => Promise<void>, also: (typeof COLUMNS)[number][] = [], only = items) => {
    const queue = [...only];
    let bad = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const row = results.get(item.catalogId)!;
        const problems: string[] = [];
        try { await work(item, (what) => problems.push(what)); } catch (e: any) { problems.push(`${e.message} ${JSON.stringify(e.details?.missingFields?.map((f: any) => f.description) || '')}`); }
        for (const c of [column, ...also]) row.done[c] = problems.length === 0;
        for (const p of problems) { bad++; row.notes.push(p); console.log(`PROBLEM ${item.catalogId}: ${p}`); }
      }
    }));
    assert.equal(bad, 0, `${bad} problem(s), listed above`);
  };
  const textOf = async (key: string) => DraftEngine.extractTextFromDocx(await StorageService.readFile(key)).join('\n');
  const flat = (x: string) => x.replace(/\s+/g, '');
  const pdfTextOf = async (key: string) => {
    const parser = new PDFParse({ data: new Uint8Array(await StorageService.readFile(key)) });
    try { return flat((await parser.getText()).text); } finally { await parser.destroy(); }
  };
  const matterOf = (item: any, w: World) => matters[w].get(item.practiceAreaId);

  await test("All 300: the document's own event makes its draft and a review task, and a repeat makes no second one", async () => {
    await each('trigger', async (item, say) => {
      const m = matterOf(item, 'A');
      const key = toCatalogEventKey(item.trigger);
      if (!CatalogEventRegistry.findMatchingCatalogItems(key, item.practiceAreaId).some((i) => i.catalogId === item.catalogId)) return say(`event ${key} does not reach it`);
      const first = await AutoDraftService.handleCatalogEvent(item.catalogId, { matterId: m.id }, attorney);
      if (first.errors.length) say(first.errors.join('; '));
      const again = await AutoDraftService.handleCatalogEvent(item.catalogId, { matterId: m.id }, attorney);
      if (again.draftsCreated.length) say('a repeated event made a second draft');
      const drafts = await prisma.documentDraft.findMany({ where: { matterId: m.id, template: { templateCode: item.templateCode } } });
      if (drafts.length !== 1) return say(`${drafts.length} drafts`);
      if (!(await prisma.task.findFirst({ where: { matterId: m.id, description: { contains: drafts[0].draftCode } } }))) say('no review task');
      if (drafts[0].status === 'Approved') say('approved without a person');
    });
  });

  const finished = new Map<string, string>();
  await test('All 300, two clients each: every field prints that matter\'s own fact, and nothing of any other matter', async () => {
    const unknown = new Set<string>();
    await each('facts', async (item, say) => {
      const texts: Record<string, string> = {};
      for (const w of ['A', 'B'] as World[]) {
        const m = matterOf(item, w);
        const draft = await DraftService.generateDraft({ matterId: m.id, templateId: item.templateCode, title: item.title, customOverrides: { ...typed(item, w), ...wordingOf(item, w) }, allowIncomplete: false }, attorney, {});
        const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id: draft.id } });
        if (w === 'A') finished.set(item.catalogId, draft.id);
        const text = (texts[w] = await textOf(row.docxStorageKey!));
        const pdf = await pdfTextOf(row.pdfStorageKey!);
        const at = `client ${w}: `;

        const want = expected(w, item.practiceAreaId);
        for (const r of catalogRequirements(item)) {
          if (r.source === 'input') { if (!text.includes(shown(r, w))) say(`${at}typed ${r.key} is not printed`); continue; }
          if (!(r.key in want)) { if (r.required) unknown.add(r.key); continue; }
          if (!r.required || (specOf(item).to === 'court' && r.key === 'Matter.matterNumber')) continue;
          for (const v of [want[r.key]].flat()) if (!text.includes(v)) say(`${at}${r.key} should print "${v}"`);
        }
        for (const v of foreignWords(w, item.practiceAreaId)) if (!item.title.includes(v) && (text.includes(v) || pdf.includes(flat(v)))) say(`${at}prints "${v}", a fact of another matter`);
        const today = new Set([new Date(), new Date(Date.now() - 86_400_000)].map((d) => d.toLocaleDateString('en-US', { timeZone: 'America/Denver', year: 'numeric', month: 'long', day: 'numeric' })));
        for (const d of text.match(LONG_DATE) || []) if (!allowedDates(w, item.practiceAreaId).has(d) && !today.has(d)) say(`${at}date ${d} is not on this matter`);
        for (const d of text.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b/g) || []) say(`${at}date in another format: ${d}`);
        for (const a of text.match(/\$[\d,]+(?:\.\d+)?/g) || []) if (!allowedAmounts(w, item.practiceAreaId).has(a)) say(`${at}amount ${a} is not on this matter`);
        const demo = text.match(DEMO) || text.replace(/\((CAT-143|CAT-144)\)/g, '').match(RAW);
        if (demo) say(`${at}leftover text "${demo[0]}"`);
        for (const line of text.split('\n').filter((l) => /^[\x20-\x7e]{6,60}$/.test(l))) if (!pdf.includes(flat(line))) { say(`${at}the PDF lacks "${line}"`); break; }
        if (!pdf.includes(flat(DRAFT_MARK))) say(`${at}the PDF is not marked as a draft`);
      }
      // Apart from the facts, both clients get the same document.
      const labels = (x: string) => x.split('\n').map((l) => /^([A-Z][^:]{2,60}):/.exec(l)?.[1]?.replace(/ (AA|BB)$/, '').replace(/ to .*/, '')).filter(Boolean).join('|');
      if (labels(texts.A) !== labels(texts.B)) say('the two clients got different lines');
    }, ['isolation', 'wordPdf']);
    assert.deepEqual([...unknown], [], 'record fields this test has no expected value for');
  });

  await test('All 300: text or a typed fact that contradicts the record is flagged and cannot be approved', async () => {
    await each('contradictionBlocked', async (item, say) => {
      // Client B: a settlement document is corrected in place, and client A's finished drafts are approved below.
      const m = matterOf(item, 'B');
      const sections = sectionsOf(item);
      const wrong = 'The firm represents Zed Wrongman in this case.';
      const base = { ...typed(item, 'B'), ...wordingOf(item, 'B') } as Record<string, any>;
      const inText = sections.length
        ? { ...base, approvedWording: { ...base.approvedWording, [sections[0].key]: wrong } }
        : { ...base, [inputsOf(item).find((r) => r.type === 'text')?.key || 'staff_notes']: wrong };
      for (const [what, customOverrides] of [['wrong client in the text', inText], ['wrong typed fact', { ...base, ...WRONG_FACT[item.practiceAreaId] }]] as const) {
        const v = await DraftService.validateDraft({ matterId: m.id, templateId: item.templateCode, customOverrides }, attorney);
        if (!v.missingFields.some((f) => f.reason === 'SOURCE_DATA_MISMATCH')) say(`${what} is not flagged`);
      }
      const draft = await DraftService.generateDraft({ matterId: m.id, templateId: item.templateCode, title: `${item.title} (contradiction)`, customOverrides: inText, allowIncomplete: true }, attorney, {});
      const r = await api('POST', `/documents/drafts/${draft.id}/approve`, tokens.attorney, {});
      if (r.status !== 422) say(`approval answered ${r.status} ${r.code}`);
      const after = await prisma.documentDraft.findUniqueOrThrow({ where: { id: draft.id } });
      if (after.status === 'Approved' || after.finalDocumentId) say('it was approved');
    });
  });

  await test('All 300: staff without the right cannot approve; the attorney can, and name, file and version are kept', async () => {
    await each('unauthorizedBlocked', async (item, say) => {
      const id = finished.get(item.catalogId);
      if (!id) return say('no finished draft');
      const no = await api('POST', `/documents/drafts/${id}/approve`, tokens.paralegal, {});
      if (no.status !== 403) say(`a paralegal got ${no.status}`);
    });
    await each('approval', async (item, say) => {
      const id = finished.get(item.catalogId)!;
      const before = await prisma.documentDraft.findUniqueOrThrow({ where: { id } });
      const r = await api('POST', `/documents/drafts/${id}/approve`, tokens.attorney, {});
      if (r.status !== 200) return say(`approval answered ${r.status} ${r.code} ${r.message}`);
      const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id } });
      if (row.reviewedByUserId !== users.attorney) say('the draft does not name the approver');
      const log = await prisma.auditLog.findFirst({ where: { action: 'DOCUMENT_DRAFT_APPROVED', resourceId: id } });
      if (log?.userName !== attorneyUser.name || log?.userId !== users.attorney) say(`the audit log names ${log?.userName}`);
      const version = await prisma.documentVersion.findFirst({ where: { documentId: row.finalDocumentId! } });
      if (!version?.revisionNotes?.includes(attorneyUser.name)) say('the version does not name the approver');
      if (version?.s3StorageKey !== before.docxStorageKey) say('the approved file is not the reviewed file');
      const text = await textOf(version!.s3StorageKey);
      const pdf = await pdfTextOf(row.pdfStorageKey!);
      if (pdf.includes(flat(DRAFT_MARK))) say('the approved PDF still has the draft mark');
      for (const line of text.split('\n').filter((l) => /^[\x20-\x7e]{6,60}$/.test(l))) if (!pdf.includes(flat(line))) { say(`the approved PDF lacks "${line}"`); break; }
      if (before.pdfStorageKey === row.pdfStorageKey) say("the draft's own PDF was replaced");
    });
  });

  const evidence = new Map<string, any>();
  await test('All 300: one changed input changes only the lines that print it, and the approved version stays as it was', async () => {
    const change = async (item: any, say: (what: string) => void) => {
      const m = matterOf(item, 'A');
      const old = await prisma.documentDraft.findUniqueOrThrow({ where: { id: finished.get(item.catalogId)! } });
      const approved = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: old.finalDocumentId! } });
      const before = await textOf(approved.s3StorageKey);

      const record = typedFromRecord('A');
      const inputs = inputsOf(item).filter((r) => !(r.key in record));
      const input = inputs.find((r) => r.type === 'text' && !inputs.some((x) => x !== r && shown(x, 'A').includes(shown(r, 'A')))) || inputs.find((r) => r.type === 'currency') || inputs[0];
      const changedTo: any = !input ? null : input.type === 'date' ? '2026-10-23' : input.type === 'currency' ? 2345.6 : `Corrected entry for ${input.key.replace(/_/g, ' ')}`;
      const from = input ? shown(input, 'A') : m.title;
      const to = !input ? `Corrected title ${item.practiceAreaId} ${t.run}` : input.type === 'date' ? long(changedTo) : input.type === 'currency' ? usd(changedTo) : changedTo;

      const next = await DraftService.generateDraft({ matterId: m.id, templateId: item.templateCode, title: item.title, customOverrides: { ...typed(item, 'A'), ...(input ? { [input.key]: changedTo } : {}), ...wordingOf(item, 'A') }, allowIncomplete: false }, attorney, {});
      const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id: next.id } });
      if (row.id === old.id) say('the approved draft was written over');
      const after = await textOf(row.docxStorageKey!);
      const [was, now] = [before.split('\n'), after.split('\n')];
      const changedLines = now.flatMap((line, i) => (line === was[i] ? [] : [{ before: was[i] ?? '', after: line }]));
      // The welcome letter also prints the state of the questionnaire, which was approved in the meantime.
      const byItself = (c: { before: string; after: string }) => item.catalogId === 'CAT-010' && c.before.replace('(Draft)', '(Approved)') === c.after;
      if (!changedLines.length) say(`"${from}" was changed to "${to}" and the document did not change`);
      if (was.length !== now.length) say(`${was.length} lines before, ${now.length} after`);
      for (const c of changedLines) if (!c.after.includes(to) && !byItself(c)) say(`another line changed too: "${c.before}" -> "${c.after}"`);
      // A settlement that was paid out keeps the title it was saved with.
      if (after.split('\n').some((l) => l.includes(from) && !(item.catalogId === 'CAT-143' && l.includes('Settlement Title:')))) say(`still prints the earlier "${from}"`);
      const pdf = await pdfTextOf(row.pdfStorageKey!);
      if (!pdf.includes(flat(to))) say('the new PDF lacks the change');

      const kept = await prisma.documentVersion.findUniqueOrThrow({ where: { id: approved.id } });
      const still = await prisma.documentDraft.findUniqueOrThrow({ where: { id: old.id } });
      const file = await StorageService.verifyIntegrity(kept.s3StorageKey, kept.sha256Checksum!);
      if (still.status !== 'Approved' || still.docxStorageKey !== old.docxStorageKey || !file.verified) say('the approved version was changed');

      evidence.set(item.catalogId, {
        catalogId: item.catalogId, matterNumber: m.matterNumber, otherMatterNumber: matterOf(item, 'B').matterNumber, approvedDraft: old.draftCode, newDraft: row.draftCode, sha256: kept.sha256Checksum,
        input: input?.label || 'Title of the matter (saved record)', from, to, changedLines, sections: sectionsOf(item).length,
        fromRecord: catalogRequirements(item).filter((r) => r.source !== 'input' && r.required && !['approvedWording'].includes(r.source as string)).map((r) => r.label), typed: inputsOf(item).map((r) => r.label),
      });
      if (process.env.EVIDENCE_DIR) {
        const dir = `${process.env.EVIDENCE_DIR}/documents/${item.catalogId}`;
        mkdirSync(dir, { recursive: true });
        for (const [name, key] of [['1_approved.docx', kept.s3StorageKey], ['1_approved.pdf', still.pdfStorageKey!], ['2_after_change.docx', row.docxStorageKey!], ['2_after_change.pdf', row.pdfStorageKey!]]) writeFileSync(`${dir}/${item.catalogId}_${name}`, await StorageService.readFile(key));
      }
    };
    // A document without typed facts is changed through its record: the title of the matter.
    const byRecord = items.filter((i) => !inputsOf(i).length);
    await each('changeVersion', change, [], items.filter((i) => !byRecord.includes(i)));
    for (const area of new Set(byRecord.map((i) => i.practiceAreaId))) {
      const m = matters.A.get(area);
      const r = await api('PUT', `/matters/${m.id}`, tokens.attorney, { title: `Corrected title ${area} ${t.run}` });
      assert.ok(r.status < 300, `matter title: ${r.status} ${r.message}`);
    }
    await each('changeVersion', change, [], byRecord);
  });

  await test('Conditional lines follow the facts, both ways', async () => {
    const item = (n: number) => items[n - 1];
    const make = async (n: number, matterId: string, extra: object = {}) => {
      const d = await DraftService.generateDraft({ matterId, templateId: item(n).templateCode, customOverrides: { ...typed(item(n), 'A'), ...extra }, allowIncomplete: true }, attorney, {});
      return textOf(d.docxStorageKey!);
    };
    const id = (a: string) => matters.A.get(a).id;
    const check = (text: string, has: string[], lacks: string[], what: string) => {
      for (const x of has) assert.ok(text.includes(x), `${what}: lacks "${x}"`);
      for (const x of lacks) assert.ok(!text.includes(x), `${what}: has "${x}"`);
    };
    check(await make(1, id('pa-civ')), ['This replaces the appointment'], [], 'rescheduled');
    check(await make(1, id('pa-civ'), { is_rescheduled: false, reschedule_reason: undefined }), [], ['This replaces the appointment', 'Reason for the change'], 'first booking');
    const INTAKE = ['ABOUT THE INJURY', 'ABOUT THE FAMILY', 'ABOUT THE ESTATE', 'ABOUT YOUR SITUATION'];
    for (const [area, heading] of [['pa-pi', INTAKE[0]], ['pa-fam', INTAKE[1]], ['pa-prob', INTAKE[2]], ['pa-crim', INTAKE[3]]]) {
      check(await make(2, id(area)), [heading, 'Hourly Fee Arrangement'], [...INTAKE.filter((x) => x !== heading), 'Contingency Fee', 'Flat Fee', 'not agreed yet'], `questionnaire ${area}`);
    }
    check(await make(3, id('pa-civ'), { scan_incomplete: false, unread_sources: undefined }), [], ['NOT READ', 'has not cleared'], 'complete search');
    check(await make(3, id('pa-civ'), { unresolved_conflict: true }), ['NOT READ', 'An attorney has not cleared this search.'], [], 'open conflict');
    const bare = (await newMatter(matters.A.get('pa-pi').clientId, 'pa-pi', 'Bare', { responsibleAttorneyId: users.attorney })).id;
    check(await make(96, id('pa-pi')), ['Police report: Alder Police', 'Policy number: POL-A-500'], [], 'full record');
    check(await make(96, bare), [], ['Police report', 'Policy number'], 'bare record');
    check(await make(130, id('pa-pi')), ['DAMAGES ON FILE', 'Lost wages: $1,201.00'], ['Medical bills', 'Future medical'], 'demand with wages');
    check(await make(130, bare), [], ['DAMAGES ON FILE'], 'demand without damages');
    check(await make(145, id('pa-pi')), ['PAYMENTS TO LIENHOLDERS'], [], 'settlement with a lien');
    const [full, due] = ['Our records show the judgment as paid in full.', 'Our records show a balance still owed.'];
    check(await make(300, id('pa-evict'), { outstanding_balance: 0 }), [full], [due], 'judgment paid');
    check(await make(300, id('pa-evict'), { outstanding_balance: 250 }), [due], [full], 'balance left');
    check(await make(300, id('pa-evict'), { outstanding_balance: 250, is_full_satisfaction: true, has_balance_due: false }), [due], [full], 'the figure decides, not a flag');
  });

  if (process.env.RESULT_CSV) {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kinds: Record<string, string> = { BUILT_IN: 'Own event', RECORD: 'Saved record', DATE: 'Date or interval (off until the firm sets it)', STEP: 'Step recorded by a person' };
    const head = ['Document', 'Title', 'Practice area', 'Trigger', 'How it starts', 'Draft and review task from its event', 'Facts correct (2 clients)', 'No data of another matter or demo data', 'Word and PDF agree', 'Contradiction blocked', 'Paralegal approval refused', 'Attorney approval, name, file and version kept', 'One changed input, earlier version kept', 'Needs firm wording before live use', 'Result', 'Notes'];
    const rows = [...results.values()].map(({ item, done, notes }) => {
      const ok = COLUMNS.every((c) => done[c]);
      return [item.catalogId, item.title, item.isGlobal ? 'All practice areas' : item.practiceArea, item.trigger, kinds[startKind(item.catalogId)], ...COLUMNS.map((c) => (done[c] ? 'Pass' : 'FAIL')), sectionsOf(item).length ? 'Yes' : 'No', ok ? 'Pass' : 'FAIL', notes.join(' | ')];
    });
    writeFileSync(process.env.RESULT_CSV, '\ufeff' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n');
    console.log(`RESULT ${rows.filter((r) => r[14] === 'Pass').length} of ${rows.length} documents passed every check`);
  }
  if (process.env.EVIDENCE_DIR) {
    const rows = [...results.values()].map(({ item, done, notes }) => ({ ...evidence.get(item.catalogId), catalogId: item.catalogId, done, notes }));
    writeFileSync(`${process.env.EVIDENCE_DIR}/evidence.json`, JSON.stringify(rows, null, 1));
  }
  await finish();
}

main().catch((e) => { console.error(e); process.exit(1); });
