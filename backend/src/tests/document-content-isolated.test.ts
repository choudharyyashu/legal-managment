/**
 * The 300 catalog documents on a real database: content, missing data, approval blocking, inputs, wording, dates,
 * PDF, publication of new versions and automatic drafting. Run: TEST_DATABASE_URL=... tsx <this file>
 */
import assert from 'assert/strict';
import { startIsolated } from './isolated-harness.js';

async function main() {
  const t = await startIsolated({ backgroundDrafts: true });
  const { prisma, api, tokens, users, newClient, newMatter, test, finish } = t;
  const { AutomationCatalogService: Catalog } = await import('../modules/documents/catalog/automation-catalog.service.js');
  const { DraftEngine } = await import('../modules/documents/drafts/draft.engine.js');
  const { DraftService } = await import('../modules/documents/drafts/draft.service.js');
  const { StorageService } = await import('../modules/documents/storage/storage.service.js');
  const items = Catalog.loadCatalog().items;
  const atty = tokens.attorney;
  const textOf = async (id: string) => {
    const d = await prisma.documentDraft.findUniqueOrThrow({ where: { id } });
    return DraftEngine.extractTextFromDocx(await StorageService.readFile(d.docxStorageKey!)).join('\n');
  };
  const trigger = (cat: string, matterId: string, customOverrides: object = {}, token = atty) =>
    api('POST', `/documents/automations/${cat}/trigger`, token, { matterId, customOverrides });
  const waitFor = async <T>(what: string, find: () => Promise<T | null>): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const got = await find();
      if (got) return got;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Timed out waiting for ${what}`);
  };
  const approve = (id: string) => api('POST', `/documents/drafts/${id}/approve`, atty, {});

  await test('Publishing: a dry run changes nothing, then every imported template gets the new version once', async () => {
    const before = await prisma.templateVersion.count();
    const dry = await api('POST', '/documents/automations/publish-content', tokens.super_admin, {});
    assert.equal(dry.status, 200, dry.message);
    assert.equal(dry.data.published.length, 300);
    assert.equal(await prisma.templateVersion.count(), before);
    const firm = await prisma.documentTemplate.findFirstOrThrow({ where: { templateCode: 'CAT-200' } });
    await prisma.templateVersion.create({
      data: { templateId: firm.id, versionNumber: '1.1', docxStorageKey: 'x', sha256Checksum: 'x', status: 'Published', changeSummary: 'Firm wording', createdById: users.attorney, createdAt: new Date() },
    });
    const done = await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false });
    assert.equal(done.data.published.length, 299);
    assert.deepEqual(done.data.firmVersionKept, ['CAT-200']);
    const again = await api('POST', '/documents/automations/publish-content', tokens.super_admin, { dryRun: false });
    assert.equal(again.data.published.length, 0);
    assert.equal((await api('POST', '/documents/automations/publish-content', tokens.paralegal, {})).status, 403);
  });

  const rich = await newClient('Dana Reyes');
  const matter = async (area: string, title: string, extra: object = {}) =>
    newMatter(rich.id, area, title, { responsibleAttorneyId: users.attorney, ...extra });

  await test('A request cannot create an approved draft or hide its missing fields', async () => {
    const m = await matter('pa-imm', 'Bypass');
    for (const extra of [{ initialStatus: 'Approved' }, { initialStatus: 'Sent' }]) {
      const r = await api('POST', '/documents/drafts/generate', atty, { matterId: m.id, templateId: 'CAT-220', allowIncomplete: true, ...extra });
      assert.ok([400, 422].includes(r.status), `${r.status}`);
    }
    const r = await api('POST', '/documents/drafts/generate', atty, { matterId: m.id, templateId: 'CAT-220', allowIncomplete: true, missingFieldsFlags: [] });
    assert.equal(r.status, 201, r.message);
    assert.ok((r.data.draft || r.data).missingFieldsFlags.length > 0);
    const strict = await api('POST', '/documents/drafts/generate', atty, { matterId: m.id, templateId: 'CAT-220' });
    assert.equal(strict.code, 'MISSING_REQUIRED_LEGAL_DATA');
  });

  await test('CAT-220: answers complete the draft, survive a lost file, and it can then be approved', async () => {
    const m = await matter('pa-imm', 'Work visa');
    await prisma.immigrationCase.create({ data: { matterId: m.id, visaCategory: 'H-1B', beneficiaryName: 'Ana Lima' } as any });
    const first = await trigger('CAT-220', m.id, { decision: 'Approved' });
    const cand = await api('POST', `/documents/drafts/${first.data.draft.id}/regenerate`, atty, {
      customOverrides: { decision_date: '2026-03-01', validity: 'March 1, 2029', conditions: 'None', remaining_actions: 'None', client_instructions: 'Keep the notice.' },
    });
    assert.equal(cand.status, 201, cand.message);
    const id = cand.data.candidateDraftId;
    let text = await textOf(id);
    assert.match(text, /Decision: Approved/);
    assert.match(text, /Decision date: March 1, 2026/);
    assert.ok(!text.includes('[MISSING'), text);
    const other = (await trigger('CAT-250', (await matter('pa-fam', 'Other')).id)).data.draft;
    assert.equal((await api('POST', `/documents/drafts/${first.data.draft.id}/accept/${other.id}`, atty, {})).code, 'NOT_A_CANDIDATE');
    assert.equal((await api('POST', `/documents/drafts/${first.data.draft.id}/accept/${id}`, atty, {})).status, 200);
    const fs = await import('fs');
    const row = await prisma.documentDraft.findUniqueOrThrow({ where: { id } });
    fs.unlinkSync(StorageService.resolvePath(row.docxStorageKey!));
    const ok = await approve(id);
    assert.equal(ok.status, 200, ok.message);
    text = await textOf(id);
    assert.match(text, /Decision: Approved/);
  });

  await test('Firm wording: only an attorney can supply it, and it clears the block', async () => {
    const m = await matter('pa-pi', 'Wording');
    const p = await prisma.medicalProvider.create({ data: { matterId: m.id, providerName: 'Wasatch Clinic', facilityAddress: '1 Main St', treatmentStartDate: new Date('2026-01-05') } });
    const over = { provider_name: p.providerName, authorized_scope: 'All records', approvedWording: 'TEST WORDING FROM THE FIRM' };
    assert.equal((await trigger('CAT-112', m.id, over, tokens.paralegal)).code, 'ATTORNEY_WORDING_ONLY');
    const r = await trigger('CAT-112', m.id, over);
    assert.deepEqual(r.data.draft.missingFieldsFlags, []);
    const text = await textOf(r.data.draft.id);
    assert.match(text, /TEST WORDING FROM THE FIRM/);
    assert.match(text, /Treatment dates: From January 5, 2026/);
  });

  await test('Two providers: each letter uses its own address, and saving a provider makes one letter of each kind', async () => {
    const m = await matter('pa-pi', 'Two providers');
    for (const [n, addr] of [['Alpha Clinic', '10 Alpha St'], ['Beta Clinic', '20 Beta St']]) {
      const r = await api('POST', `/pi/matters/${m.id}/providers`, atty, { providerName: n, facilityAddress: addr, treatmentStartDate: '2026-02-01' });
      assert.equal(r.status, 201, r.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
    const drafts = await prisma.documentDraft.findMany({ where: { matterId: m.id }, include: { template: true } });
    for (const code of ['CAT-112', 'CAT-113']) {
      const own = drafts.filter((d) => d.template.templateCode === code);
      assert.equal(own.length, 2, `${code}: ${own.length}`);
      const alpha = own.find((d) => d.title.includes('Alpha'))!;
      const text = await textOf(alpha.id);
      assert.ok(text.includes('10 Alpha St') && !text.includes('Beta'), text);
    }
  });

  await test('A date-only value prints as the same day', async () => {
    const m = await newMatter(rich.id, 'pa-pi', 'No attorney', {});
    await prisma.incident.create({ data: { matterId: m.id, incidentDate: new Date('2026-04-01T00:00:00Z'), accidentType: 'Fall' } });
    const r = await trigger('CAT-096', m.id);
    const text = await textOf(r.data.draft.id);
    assert.match(text, /Date of accident: April 1, 2026/);
  });

  await test('Settlement papers: no $0.00 before figures exist; statement, receipt letters and closing letter match what was paid', async () => {
    const m = await matter('pa-pi', 'Settled case', { billingType: 'Contingency', contingencyPercentage: 33.33 });
    const early = await trigger('CAT-143', m.id);
    const earlyText = await textOf(early.data.draft.id);
    assert.ok(!earlyText.includes('$0.00') && earlyText.includes('[MISSING: settlement gross recovery]'), earlyText);
    await prisma.documentDraft.updateMany({ where: { matterId: m.id }, data: { status: 'Archived' } });
    for (const [n, amt] of [['Valley Hospital', 3000], ['Peak Imaging', 1000]] as const) {
      await prisma.pILien.create({ data: { matterId: m.id, lienholderName: n, category: 'Hospital', accountReference: `ACC-${amt}`, assertedAmount: amt, verifiedAmount: amt, negotiatedAmount: amt, finalPayoffAmount: amt, status: 'Negotiated' } as any });
    }
    const made = await api('POST', `/pi/matters/${m.id}/settlements`, atty, { grossSettlementAmount: 30000, contingencyFeePercentage: 33.33 });
    assert.ok([200, 201].includes(made.status), made.message);
    const st: any = await waitFor('CAT-143', () => prisma.documentDraft.findFirst({ where: { matterId: m.id, status: { not: 'Archived' }, template: { templateCode: 'CAT-143' } } }));
    const stText = await waitFor('CAT-143 file', () => textOf(st.id).catch(() => null));
    assert.match(stText, /Gross Recovery: \$30,000\.00/);
    assert.match(stText, /Total Approved Liens: \$4,000\.00/);
    const dep = await api('POST', '/trust/deposits', tokens.super_admin, { matterId: m.id, amount: 30000, sourceReference: 'CHK-9', purpose: 'Settlement deposit' });
    assert.equal(dep.status, 201, dep.message);
    await waitFor('CAT-144', () => prisma.documentDraft.findFirst({ where: { matterId: m.id, template: { templateCode: 'CAT-144' } } }));
    const version = await prisma.pISettlementDisbursementVersion.findFirstOrThrow({ where: { settlementDisbursement: { matterId: m.id } }, orderBy: { versionNumber: 'desc' } });
    const paid = await api('POST', `/pi/matters/${m.id}/settlements/${version.id}/execute`, tokens.super_admin, { settlementDepositIds: [dep.data.transaction.id] });
    assert.ok([200, 201].includes(paid.status), paid.message);
    const letters = await waitFor('two CAT-146 letters', async () => {
      const l = await prisma.documentDraft.findMany({ where: { matterId: m.id, template: { templateCode: 'CAT-146' } } });
      return l.length === 2 ? l : null;
    });
    const letter = await waitFor('CAT-146 file', () => textOf(letters.find((l) => l.title.includes('Valley'))!.id).catch(() => null));
    assert.match(letter, /Amount: \$3,000\.00/);
    assert.match(letter, /Claim or account: ACC-3000/);
    const close = await trigger('CAT-150', m.id, { open_tasks: 'None', remaining_obligations: 'None', records_instructions: 'Keep this letter.' });
    assert.equal(close.status, 201, close.message);
    const text = await textOf(close.data.draft.id);
    assert.match(text, /Lien payoff to Valley Hospital: \$3,000\.00/);
    assert.ok(!text.includes('archived'));
    assert.deepEqual(close.data.draft.missingFieldsFlags, []);
    const pdf = await StorageService.readFile((await prisma.documentDraft.findUniqueOrThrow({ where: { id: close.data.draft.id } })).pdfStorageKey!);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  });

  await test('CAT-300: amounts are required, must add up, and a balance keeps the letter blocked', async () => {
    const m = await matter('pa-evict', 'Unit 4');
    await prisma.evictionsCase.create({ data: { matterId: m.id, propertyAddress: '4 Oak St', tenantName: 'T. Hall', landlordName: 'Dana Reyes', monthlyRent: 900 } as any });
    const url = `/evictions/matter/${m.id}/closure-review`;
    assert.equal((await api('POST', url, atty, {})).code, 'CLOSURE_AMOUNT_REQUIRED');
    assert.equal((await api('POST', url, atty, { judgmentAmount: 2000, totalCollected: 500, outstandingBalance: 0 })).code, 'CLOSURE_AMOUNTS_MISMATCH');
    assert.equal((await api('POST', url, atty, { judgmentAmount: 2000, totalCollected: 500, possessionOutcome: 'Tenant moved out' })).status, 200);
    const d = await waitFor('CAT-300', () => prisma.documentDraft.findFirst({ where: { matterId: m.id, template: { templateCode: 'CAT-300' } } }));
    const text = await waitFor('CAT-300 file', () => textOf(d.id).catch(() => null));
    assert.match(text, /Balance: \$1,500\.00/);
    assert.match(text, /The judgment is not satisfied/);
    assert.equal((await approve(d.id)).status, 422);
  });

  await test('PDF keeps one item per line', async () => {
    const lines = DraftEngine.extractTextFromDocx(DraftEngine.generateDocx(DraftEngine.buildDocxFromText('T', 'Items: {{x}}'), { x: 'one & <two>\nthree' }));
    assert.deepEqual(lines, ['T', 'Items: one & <two>\nthree']);
  });

  assert.equal(typeof DraftService.getDraftInputs(null), 'object');
  await finish();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
