/**
 * LEGALPRO — 32 DOCUMENT DELIVERABLES (16 WORD + 16 PDF) & PI SCENARIO A/B GENERATOR + VERIFIER
 *
 * Uses actual LegalPro DraftDataResolver + DraftEngine pipeline with synthetic fixtures only.
 * Zero writes to Railway MySQL; preserves all existing files in backend/storage/drafts/.
 */

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import { PDFParse } from 'pdf-parse';
import { DraftDataResolver } from '../modules/documents/drafts/draft.data-resolver.js';
import { DraftEngine } from '../modules/documents/drafts/draft.engine.js';

interface ManifestEntry {
  index: number;
  catalogId: string;
  documentName: string;
  practiceArea: string;
  testInputId: string;
  docxRelativePath: string;
  pdfRelativePath: string;
  docxSizeBytes: number;
  pdfSizeBytes: number;
  docxSha256: string;
  pdfSha256: string;
  docxValidation: 'PASSED' | 'FAILED';
  pdfValidation: 'PASSED' | 'FAILED';
  generatedAt: string;
  status: 'GENERATED_AND_VERIFIED' | 'FAILED';
}

const REQUESTED_16_SPECS: Array<{
  catalogId: string;
  documentName: string;
  practiceArea: string;
  testInputId: string;
}> = [
  { catalogId: 'CAT-001', documentName: 'Consultation Confirmation Letter', practiceArea: 'Firm intake and finance', testInputId: 'SYNTH-INPUT-INT-01' },
  { catalogId: 'CAT-002', documentName: 'Prospective Client Questionnaire', practiceArea: 'Firm intake and finance', testInputId: 'SYNTH-INPUT-INT-02' },
  { catalogId: 'CAT-003', documentName: 'Utah RPC 1.7 Conflict Search Report', practiceArea: 'Firm intake and finance', testInputId: 'SYNTH-INPUT-FAM-01' },
  { catalogId: 'CAT-010', documentName: 'Intake Welcome & Next Steps Packet', practiceArea: 'Firm intake and finance', testInputId: 'SYNTH-INPUT-FAM-01' },
  { catalogId: 'CAT-096', documentName: 'Liability Insurer Letter of Representation', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-112', documentName: 'HIPAA Medical Authorization Packet', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-113', documentName: 'Formal Medical Records Request', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-116', documentName: 'Incomplete Medical Records Follow-Up', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-130', documentName: 'Policy-Limit Settlement Demand Cover Letter', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-140', documentName: 'Lien Payoff Confirmation Request', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-01' },
  { catalogId: 'CAT-145', documentName: 'Client Settlement Approval & Payment Authorization', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-SCENARIO-B' },
  { catalogId: 'CAT-146', documentName: 'Lien Payment Cover Letter & Receipt Request', practiceArea: 'Personal injury', testInputId: 'SYNTH-INPUT-PI-SCENARIO-B' },
  { catalogId: 'CAT-180', documentName: 'Trustee Document Production Cover Letter', practiceArea: 'Bankruptcy', testInputId: 'SYNTH-INPUT-BK-01' },
  { catalogId: 'CAT-220', documentName: 'Immigration Outcome & Next Steps Letter', practiceArea: 'Immigration', testInputId: 'SYNTH-INPUT-IMM-01' },
  { catalogId: 'CAT-250', documentName: 'Family Law Financial Declaration Draft', practiceArea: 'Family law', testInputId: 'SYNTH-INPUT-FAM-01' },
  { catalogId: 'CAT-300', documentName: 'Eviction Judgment Payment & Closure Letter', practiceArea: 'Landlord tenant', testInputId: 'SYNTH-INPUT-EVICT-01' },
];

function buildSyntheticMatter(testInputId: string) {
  const baseClient = {
    id: 'synth-cli-001',
    clientNumber: 'SYNTH-CLI-001',
    name: 'Jordan Mercer (Synthetic Test Client)',
    email: 'jordan.mercer.synth@example.test',
    phone: '(801) 555-0190',
    address: '100 Synthetic Way, Salt Lake City, UT 84101',
  };
  const baseAttorney = {
    id: 'synth-att-001',
    name: 'Elena Vance, Esq.',
    email: 'e.vance.synth@example.test',
    title: 'Senior Counsel',
  };

  const common = {
    id: `synth-mat-${testInputId.toLowerCase()}`,
    clientId: baseClient.id,
    client: baseClient,
    responsibleAttorney: baseAttorney,
    billingType: 'Hourly',
    hourlyRate: 350,
    courtName: 'Synthetic District Court',
    caseDocketNumber: 'SYNTH-2026-0001',
    judge: 'Hon. Synthetic Judge',
    calendarEvents: [{ eventType: 'Initial Scheduling Conference', startDate: new Date('2026-12-15T10:00:00Z') }],
    expenses: [
      { id: 'synth-exp-1', status: 'Posted', description: 'Court Filing Fee (Synthetic)', amount: 400 },
      { id: 'synth-exp-2', status: 'Posted', description: 'Medical Records Retrieval (Synthetic)', amount: 600 },
      { id: 'synth-exp-3', status: 'Posted', description: 'Expert Biomechanics Review (Synthetic)', amount: 2000 },
    ],
    liens: [
      {
        id: 'synth-lien-1',
        status: 'Approved',
        lienholderName: 'Synthetic Healthcare System',
        assertedAmount: 10000,
        negotiatedAmount: 6500,
        finalPayoffAmount: 6500,
      },
    ],
    settlementDisbursements: [
      {
        id: 'synth-sd-1',
        settlementTitle: 'Mercer v. Synthetic Freight Carrier',
        status: 'PROPOSED',
        versions: [
          {
            id: 'synth-sv-24',
            versionNumber: 24,
            versionStatus: 'Proposed',
            grossSettlementAmount: 100000,
            contingencyFeePercentage: 30,
            calculatedAttorneyFee: 30000,
            totalLitigationCosts: 3000,
            totalMedicalLiens: 6500,
            totalClientAdvances: 0,
            otherDeductions: 0,
            netClientRecovery: 60500,
            notes: 'Scenario B synthetic test: lien reduced by $500 from $7,000 to $6,500; posted costs $3,000 carried forward.',
          },
          {
            id: 'synth-sv-23',
            versionNumber: 23,
            versionStatus: 'Historical',
            grossSettlementAmount: 100000,
            contingencyFeePercentage: 30,
            calculatedAttorneyFee: 30000,
            totalLitigationCosts: 3000,
            totalMedicalLiens: 7000,
            totalClientAdvances: 0,
            otherDeductions: 0,
            netClientRecovery: 60000,
            notes: 'Scenario A synthetic test: initial approved lien $7,000; posted costs $3,000.',
          },
        ],
      },
    ],
    incidents: [{ incidentDate: new Date('2026-06-01T00:00:00Z'), location: 'I-15 Milepost 300 (Synthetic)' }],
    insurancePolicies: [{ carrierName: 'Synthetic Mutual Insurance', claimNumber: 'SYNTH-CLM-8821', adjusterName: 'Alex Adjuster' }],
    medicalProviders: [{ providerName: 'Synthetic Medical Center', address: '200 Health Plaza, UT' }],
    bankruptcyCases: [{ chapter: 'Chapter 7', courtDistrict: 'District of Utah (Synthetic)', caseNumber: '26-BK-SYNTH-01' }],
    bankruptcyCreditors: [{ creditorName: 'Synthetic Credit Union', claimType: 'Unsecured', claimAmount: 12500 }],
    immigrationCases: [{ visaCategory: 'I-130 / Adjustment (Synthetic)', beneficiaryName: 'Jordan Mercer', alienRegistrationNumber: 'A-000-000-001' }],
    immigrationParties: [{ name: 'Sam Mercer', relationshipRole: 'Petitioner (Synthetic)' }],
  };

  if (testInputId.includes('PI')) {
    return {
      ...common,
      matterNumber: '26-SYNTH-PI-01',
      title: 'Mercer v. Synthetic Freight Carrier',
      billingType: 'Contingency',
      contingencyPercentage: 30,
      practiceArea: { id: 'pa-pi', name: 'Personal Injury', code: 'PI' },
    };
  }
  if (testInputId.includes('BK')) {
    return { ...common, matterNumber: '26-SYNTH-BK-01', title: 'In re Jordan Mercer (Synthetic Ch. 7)', practiceArea: { id: 'pa-bk', name: 'Bankruptcy', code: 'BK' } };
  }
  if (testInputId.includes('IMM')) {
    return { ...common, matterNumber: '26-SYNTH-IMM-01', title: 'Mercer Immigration Petition (Synthetic)', practiceArea: { id: 'pa-imm', name: 'Immigration', code: 'IMM' } };
  }
  if (testInputId.includes('EVICT')) {
    return { ...common, matterNumber: '26-SYNTH-EVICT-01', title: 'Mercer Property Closure (Synthetic)', practiceArea: { id: 'pa-evict', name: 'Landlord Tenant', code: 'EVICT' } };
  }
  if (testInputId.includes('FAM')) {
    return { ...common, matterNumber: '26-SYNTH-FAM-01', title: 'Mercer Family Matter (Synthetic)', practiceArea: { id: 'pa-fam', name: 'Family Law', code: 'FAM' } };
  }
  return { ...common, matterNumber: '26-SYNTH-CIV-01', title: 'Mercer Consultation (Synthetic)', practiceArea: { id: 'pa-civ', name: 'Civil Litigation', code: 'CIV' } };
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractDocxText(buf: Buffer): string {
  const zip = new PizZip(buf);
  const xml = zip.file('word/document.xml')?.asText() || '';
  return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function extractPdfText(buf: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buf });
  const parsed = await parser.getText();
  await parser.destroy();
  return (parsed.text || '').replace(/\s+/g, ' ').trim();
}

async function generateAndVerifyPair(
  catalogId: string,
  title: string,
  matter: any,
  outDir: string,
  fileBaseName: string,
  customOverrides?: Record<string, any>
) {
  const tplPath = path.resolve(process.cwd(), 'storage/templates', catalogId, `template_${catalogId}_v1.0.docx`);
  assert.ok(fs.existsSync(tplPath), `Template missing on disk: ${tplPath}`);
  const tplBuf = fs.readFileSync(tplPath);

  const resolved = DraftDataResolver.resolve(matter, { fieldMappings: [] } as any, customOverrides);
  const docxBuf = DraftEngine.generateDocx(tplBuf, resolved.resolvedData);
  const pdfBuf = await DraftEngine.convertDocxToPdf(docxBuf, fileBaseName, {
    title,
    draftCode: fileBaseName,
    matterNumber: matter.matterNumber,
    clientName: matter.client.name,
  });

  // Validate DOCX
  assert.strictEqual(docxBuf.slice(0, 2).toString(), 'PK', `${fileBaseName}.docx must have PK ZIP signature`);
  const docxText = extractDocxText(docxBuf);
  assert.ok(docxText.length > 50, `${fileBaseName}.docx extracted text too short`);
  assert.strictEqual(/\{\{|\}\}/.test(docxText), false, `${fileBaseName}.docx has unresolved tags: ${docxText.match(/\{\{[^}]+\}\}/g)}`);

  // Validate PDF
  assert.strictEqual(pdfBuf.slice(0, 5).toString(), '%PDF-', `${fileBaseName}.pdf must have %PDF- signature`);
  const pdfText = await extractPdfText(pdfBuf);
  assert.ok(pdfText.length > 50, `${fileBaseName}.pdf must have extractable text`);
  assert.ok(pdfText.includes(matter.matterNumber), `${fileBaseName}.pdf must contain matterNumber ${matter.matterNumber}`);

  const docxPath = path.join(outDir, `${fileBaseName}.docx`);
  const pdfPath = path.join(outDir, `${fileBaseName}.pdf`);
  fs.writeFileSync(docxPath, docxBuf);
  fs.writeFileSync(pdfPath, pdfBuf);

  return { docxPath, pdfPath, docxBuf, pdfBuf, docxText, pdfText };
}

async function main() {
  console.log('================================================================');
  console.log('32 DOCUMENT DELIVERABLES & PI SCENARIO A/B GENERATION + VERIFY');
  console.log('================================================================\n');

  const repoRoot = path.resolve(process.cwd(), '..');
  const out32Dir = path.join(repoRoot, 'LEGALPRO_CLIENT_DEMO_EVIDENCE', '32_DOCUMENT_DELIVERABLES');
  const outPiDir = path.join(repoRoot, 'LEGALPRO_CLIENT_DEMO_EVIDENCE', 'PI_CLOSING_STATEMENTS');
  fs.mkdirSync(out32Dir, { recursive: true });
  fs.mkdirSync(outPiDir, { recursive: true });

  const manifestEntries: ManifestEntry[] = [];
  const seenFilenames = new Set<string>();

  for (let i = 0; i < REQUESTED_16_SPECS.length; i++) {
    const spec = REQUESTED_16_SPECS[i];
    const matter = buildSyntheticMatter(spec.testInputId);
    const fileBaseName = `${String(i + 1).padStart(2, '0')}_${spec.catalogId}_${spec.testInputId}`;
    assert.strictEqual(seenFilenames.has(fileBaseName), false, `Duplicate filename: ${fileBaseName}`);
    seenFilenames.add(fileBaseName);

    const overrides = spec.testInputId.includes('SCENARIO-B') ? { settlementVersionNumber: 24 } : undefined;
    const res = await generateAndVerifyPair(spec.catalogId, spec.documentName, matter, out32Dir, fileBaseName, overrides);

    manifestEntries.push({
      index: i + 1,
      catalogId: spec.catalogId,
      documentName: spec.documentName,
      practiceArea: spec.practiceArea,
      testInputId: spec.testInputId,
      docxRelativePath: path.relative(repoRoot, res.docxPath).replace(/\\/g, '/'),
      pdfRelativePath: path.relative(repoRoot, res.pdfPath).replace(/\\/g, '/'),
      docxSizeBytes: res.docxBuf.length,
      pdfSizeBytes: res.pdfBuf.length,
      docxSha256: sha256(res.docxBuf),
      pdfSha256: sha256(res.pdfBuf),
      docxValidation: 'PASSED',
      pdfValidation: 'PASSED',
      generatedAt: new Date().toISOString(),
      status: 'GENERATED_AND_VERIFIED',
    });
    console.log(`✓ [${i + 1}/16] ${spec.catalogId} DOCX (${res.docxBuf.length} B) + PDF (${res.pdfBuf.length} B) PASSED`);
  }

  // Write 32-document manifest
  const manifestPath = path.join(repoRoot, 'LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totalCatalogItems: manifestEntries.length,
        totalFiles: manifestEntries.length * 2,
        allValidated: true,
        entries: manifestEntries,
      },
      null,
      2
    )
  );

  // Generate & Verify PI Scenario A ($60,000) and Scenario B ($60,500) for CAT-143 & CAT-150
  const piMatterScenarioB = buildSyntheticMatter('SYNTH-INPUT-PI-01');
  const piMatterScenarioA = {
    ...piMatterScenarioB,
    liens: [
      {
        id: 'synth-lien-1',
        status: 'Approved',
        lienholderName: 'Synthetic Healthcare System',
        assertedAmount: 10000,
        negotiatedAmount: 7000,
        finalPayoffAmount: 7000,
      },
    ],
  };
  const piPairs = [
    { catalogId: 'CAT-143', scenario: 'Scenario_A_60000', version: 23, matter: piMatterScenarioA, expectedNet: '$60,000.00', expectedLien: '$7,000.00', staleLien: '$6,500.00' },
    { catalogId: 'CAT-143', scenario: 'Scenario_B_60500', version: 24, matter: piMatterScenarioB, expectedNet: '$60,500.00', expectedLien: '$6,500.00', staleLien: '$7,000.00' },
    { catalogId: 'CAT-150', scenario: 'Scenario_A_60000', version: 23, matter: piMatterScenarioA, expectedNet: '$60,000.00', expectedLien: '$7,000.00', staleLien: '$6,500.00' },
    { catalogId: 'CAT-150', scenario: 'Scenario_B_60500', version: 24, matter: piMatterScenarioB, expectedNet: '$60,500.00', expectedLien: '$6,500.00', staleLien: '$7,000.00' },
  ];

  const piSummary: any[] = [];
  for (const p of piPairs) {
    const fileBase = `${p.catalogId}_${p.scenario}_v${p.version}`;
    const res = await generateAndVerifyPair(
      p.catalogId,
      `${p.catalogId} ${p.scenario}`,
      p.matter,
      outPiDir,
      fileBase,
      { settlementVersionNumber: p.version }
    );
    assert.ok(res.docxText.includes('$100,000.00'), `${fileBase} DOCX missing $100,000.00`);
    assert.ok(res.docxText.includes('$30,000.00'), `${fileBase} DOCX missing $30,000.00`);
    assert.ok(res.docxText.includes('$3,000.00'), `${fileBase} DOCX missing $3,000.00`);
    assert.ok(res.docxText.includes(p.expectedLien), `${fileBase} DOCX missing ${p.expectedLien}`);
    assert.ok(res.docxText.includes(p.expectedNet), `${fileBase} DOCX missing ${p.expectedNet}`);
    assert.strictEqual(res.docxText.includes(p.staleLien), false, `${fileBase} DOCX contains stale lien ${p.staleLien}`);

    assert.ok(res.pdfText.includes('$100,000.00'), `${fileBase} PDF missing $100,000.00`);
    assert.ok(res.pdfText.includes('$30,000.00'), `${fileBase} PDF missing $30,000.00`);
    assert.ok(res.pdfText.includes('$3,000.00'), `${fileBase} PDF missing $3,000.00`);
    assert.ok(res.pdfText.includes(p.expectedLien), `${fileBase} PDF missing ${p.expectedLien}`);
    assert.ok(res.pdfText.includes(p.expectedNet), `${fileBase} PDF missing ${p.expectedNet}`);
    assert.strictEqual(res.pdfText.includes(p.staleLien), false, `${fileBase} PDF contains stale lien ${p.staleLien}`);

    piSummary.push({
      catalogId: p.catalogId,
      scenario: p.scenario,
      version: p.version,
      docxRelativePath: path.relative(repoRoot, res.docxPath).replace(/\\/g, '/'),
      pdfRelativePath: path.relative(repoRoot, res.pdfPath).replace(/\\/g, '/'),
      docxSizeBytes: res.docxBuf.length,
      pdfSizeBytes: res.pdfBuf.length,
      docxSha256: sha256(res.docxBuf),
      pdfSha256: sha256(res.pdfBuf),
    });
    console.log(`✓ PI ${fileBase}: Net=${p.expectedNet}, Lien=${p.expectedLien} (DOCX+PDF verified)`);
  }

  console.log('\nPI_SUMMARY_JSON=' + JSON.stringify(piSummary));
  console.log('\n✓ ALL 32 DOCUMENT DELIVERABLES & PI SCENARIO A/B (CAT-143 + CAT-150) VERIFIED!');
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
