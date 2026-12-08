/**
 * LEGALPRO — CAT-143 & CAT-150 PI CLOSING STATEMENTS AUTOMATED TEST SUITE (ISOLATED)
 *
 * Verifies:
 * 1. Event registry mapping for PI_SETTLEMENT_READY (CAT-143) & PI_CLOSURE_REVIEWED (CAT-150).
 * 2. DraftDataResolver settlement data resolution for Scenario A ($60,000) & Scenario B ($60,500).
 * 3. Actual DOCX generation from storage/templates/CAT-143 & CAT-150 with populated financial values.
 * 4. Actual PDF conversion producing valid %PDF- buffers for both categories.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import { CatalogEventRegistry } from '../modules/documents/events/catalog-event-registry.js';
import { DOCUMENT_EVENT } from '../modules/documents/events/event.types.js';
import { DraftDataResolver } from '../modules/documents/drafts/draft.data-resolver.js';
import { DraftEngine } from '../modules/documents/drafts/draft.engine.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';
import { prisma } from '../config/database.js';
import { requirePermission } from '../middleware/auth.js';

function extractDocxText(buffer: Buffer): string {
  const zip = new PizZip(buffer);
  const xml = zip.file('word/document.xml')?.asText() || '';
  return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function runTests() {
  console.log('================================================================');
  console.log('CAT-143 & CAT-150 PI CLOSING STATEMENTS AUTOMATED VERIFICATION');
  console.log('================================================================\n');

  // 1. Verify Event Registry mappings
  const cat143Matches = CatalogEventRegistry.findMatchingCatalogItems(DOCUMENT_EVENT.PI_SETTLEMENT_READY, 'pa-pi');
  const cat150Matches = CatalogEventRegistry.findMatchingCatalogItems(DOCUMENT_EVENT.PI_CLOSURE_REVIEWED, 'pa-pi');
  assert.ok(
    cat143Matches.some((i) => i.catalogId === 'CAT-143'),
    'PI_SETTLEMENT_READY must resolve CAT-143'
  );
  assert.ok(
    cat150Matches.some((i) => i.catalogId === 'CAT-150'),
    'PI_CLOSURE_REVIEWED must resolve CAT-150'
  );
  console.log('1. Event Registry mappings for CAT-143 & CAT-150 PASSED.');

  // Synthetic 26-PI-0101 matter matching Dusten's acceptance scenario
  const syntheticMatter: any = {
    id: 'matter-pi-0101',
    matterNumber: '26-PI-0101',
    title: 'Smith v. Intermountain Logistics & Freight',
    status: 'Active',
    billingType: 'Contingency',
    contingencyPercentage: 30,
    client: {
      id: 'cli-1001',
      clientNumber: 'CLI-1001',
      name: 'Johnathan Smith',
      email: 'j.smith@example.com',
    },
    responsibleAttorney: {
      id: 'atty-1',
      name: 'Dusten Heugly',
      email: 'dusten@heuglylaw.com',
    },
    practiceArea: { id: 'pa-pi', name: 'Personal Injury' },
    expenses: [
      { expenseCode: 'EXP-PI-001', description: 'Third District Court Filing Fee', category: 'Filing Fee', amount: 400, status: 'Unbilled' },
      { expenseCode: 'EXP-PI-002', description: 'Medical Records Retrieval', category: 'Records', amount: 600, status: 'Unbilled' },
      { expenseCode: 'EXP-PI-003', description: 'Biomechanics Expert Witness', category: 'Expert', amount: 2000, status: 'Unbilled' },
    ],
    liens: [
      {
        lienholderName: 'Intermountain Healthcare Services (IHC)',
        assertedAmount: 10000,
        negotiatedAmount: 7000,
        finalPayoffAmount: 7000,
        status: 'APPROVED',
      },
    ],
    settlementDisbursements: [
      {
        id: 'disb-1',
        settlementTitle: 'Smith v. Intermountain Logistics Settlement',
        status: 'DRAFT',
        versions: [
          {
            id: 'ver-24',
            versionNumber: 24,
            grossSettlementAmount: 100000,
            contingencyFeePercentage: 30,
            calculatedAttorneyFee: 30000,
            totalLitigationCosts: 3000,
            totalMedicalLiens: 6500,
            totalClientAdvances: 0,
            otherDeductions: 0,
            netClientRecovery: 60500,
            versionStatus: 'DRAFT',
            notes: 'Scenario B Renegotiated Lien ($6,500)',
          },
          {
            id: 'ver-23',
            versionNumber: 23,
            grossSettlementAmount: 100000,
            contingencyFeePercentage: 30,
            calculatedAttorneyFee: 30000,
            totalLitigationCosts: 3000,
            totalMedicalLiens: 7000,
            totalClientAdvances: 0,
            otherDeductions: 0,
            netClientRecovery: 60000,
            versionStatus: 'DRAFT',
            notes: 'Scenario A Baseline ($7,000 Lien)',
          },
        ],
      },
    ],
  };

  const mockTemplateVersion = { fieldMappings: [] };

  // 2. Resolve Scenario A (Version 23 -> $60,000) & Generate CAT-143 DOCX + PDF
  const resolvedA = DraftDataResolver.resolve(syntheticMatter, mockTemplateVersion, { settlementVersionNumber: 23 });
  assert.strictEqual(resolvedA.resolvedData.Settlement.GrossRecoveryFormatted, '$100,000.00');
  assert.strictEqual(resolvedA.resolvedData.Settlement.AttorneyFeeFormatted, '$30,000.00');
  assert.strictEqual(resolvedA.resolvedData.Settlement.TotalExpensesFormatted, '$3,000.00');
  assert.strictEqual(resolvedA.resolvedData.Settlement.TotalLiensFormatted, '$7,000.00');
  assert.strictEqual(resolvedA.resolvedData.Settlement.NetClientRecoveryFormatted, '$60,000.00');

  const tpl143 = fs.readFileSync(path.resolve('storage/templates/CAT-143/template_CAT-143_v1.0.docx'));
  const docx143A = DraftEngine.generateDocx(tpl143, resolvedA.resolvedData);
  const text143A = extractDocxText(docx143A);
  assert.ok(text143A.includes('$100,000.00'), 'CAT-143 Scenario A DOCX contains Gross Recovery');
  assert.ok(text143A.includes('$30,000.00'), 'CAT-143 Scenario A DOCX contains Attorney Fee');
  assert.ok(text143A.includes('$3,000.00'), 'CAT-143 Scenario A DOCX contains Posted Expenses');
  assert.ok(text143A.includes('$7,000.00'), 'CAT-143 Scenario A DOCX contains $7,000 IHC Lien');
  assert.ok(text143A.includes('$60,000.00'), 'CAT-143 Scenario A DOCX contains $60,000 Net Recovery');
  assert.ok(!text143A.includes('{{'), 'CAT-143 Scenario A DOCX has no unresolved template tags');

  const pdf143A = await DraftEngine.convertDocxToPdf(docx143A, 'TEST-CAT143-A', {
    title: 'Settlement Disbursement Statement - Scenario A',
    matterNumber: '26-PI-0101',
    clientName: 'Johnathan Smith',
  });
  assert.ok(pdf143A.subarray(0, 5).toString('utf8').startsWith('%PDF-'), 'CAT-143 Scenario A PDF is valid');
  console.log('2. CAT-143 Scenario A ($60,000.00) DOCX + PDF generation PASSED.');

  // 3. Resolve Scenario B (Version 24 -> $60,500) & Generate CAT-143 + CAT-150 DOCX + PDF
  const resolvedB = DraftDataResolver.resolve(syntheticMatter, mockTemplateVersion, { settlementVersionNumber: 24 });
  assert.strictEqual(resolvedB.resolvedData.Settlement.TotalLiensFormatted, '$6,500.00');
  assert.strictEqual(resolvedB.resolvedData.Settlement.NetClientRecoveryFormatted, '$60,500.00');

  const docx143B = DraftEngine.generateDocx(tpl143, resolvedB.resolvedData);
  const text143B = extractDocxText(docx143B);
  assert.ok(text143B.includes('$6,500.00'), 'CAT-143 Scenario B DOCX contains $6,500 Lien');
  assert.ok(text143B.includes('$60,500.00'), 'CAT-143 Scenario B DOCX contains $60,500 Net Recovery');
  assert.ok(!text143B.includes('{{'), 'CAT-143 Scenario B DOCX has no unresolved template tags');

  const tpl150 = fs.readFileSync(path.resolve('storage/templates/CAT-150/template_CAT-150_v1.0.docx'));
  const docx150B = DraftEngine.generateDocx(tpl150, resolvedB.resolvedData);
  const text150B = extractDocxText(docx150B);
  assert.ok(text150B.includes('26-PI-0101'), 'CAT-150 DOCX contains Matter Number');
  assert.ok(text150B.includes('Johnathan Smith'), 'CAT-150 DOCX contains Client Name');
  assert.ok(text150B.includes('$60,500.00'), 'CAT-150 DOCX contains Final Net Recovery ($60,500.00)');
  assert.ok(!text150B.includes('{{'), 'CAT-150 DOCX has no unresolved template tags');

  const pdf150B = await DraftEngine.convertDocxToPdf(docx150B, 'TEST-CAT150-B', {
    title: 'PI Closing Letter & Final Recovery Summary',
    matterNumber: '26-PI-0101',
    clientName: 'Johnathan Smith',
  });
  assert.ok(pdf150B.subarray(0, 5).toString('utf8').startsWith('%PDF-'), 'CAT-150 PDF is valid');
  console.log('3. CAT-143 Scenario B ($60,500.00) & CAT-150 DOCX + PDF generation PASSED.');

  // 4. Default latest version when no settlementVersionNumber is supplied + CAT-143/CAT-150 parity on v23
  const resolvedDefault = DraftDataResolver.resolve(syntheticMatter, mockTemplateVersion);
  assert.strictEqual(resolvedDefault.resolvedData.Settlement.VersionNumber, 24, 'Default must select latest version (v24)');
  assert.strictEqual(resolvedDefault.resolvedData.Settlement.NetClientRecoveryFormatted, '$60,500.00');

  const docx150A = DraftEngine.generateDocx(tpl150, resolvedA.resolvedData);
  const text150A = extractDocxText(docx150A);
  assert.ok(text150A.includes('$60,000.00'), 'CAT-150 with v23 matches CAT-143 Scenario A ($60,000.00)');

  // 5. DraftService.loadMatterForDraftResolution loads settlementDisbursements, expenses, and liens
  (prisma.matter as any).findUnique = async ({ where }: any) =>
    where?.id === syntheticMatter.id || where?.matterNumber === syntheticMatter.matterNumber ? syntheticMatter : null;
  (prisma.matter as any).findFirst = async () => syntheticMatter;
  const loadedMatter = await DraftService.loadMatterForDraftResolution(syntheticMatter.id, {
    id: 'atty-1',
    userCode: 'USR-001',
    email: 'dusten@heuglylaw.com',
    role: 'super_admin',
    permissions: ['documents:view', 'documents:upload', 'documents:approve'],
  });
  assert.ok(loadedMatter.settlementDisbursements?.length === 1, 'loadMatterForDraftResolution includes settlementDisbursements');
  assert.ok(loadedMatter.expenses?.length === 3, 'loadMatterForDraftResolution includes expenses');
  assert.ok(loadedMatter.liens?.length === 1, 'loadMatterForDraftResolution includes liens');

  // 6. Approval permission enforcement (documents:approve required)
  const invokeApprove = (role: string, permissions: string[]) =>
    new Promise<any>((resolve) => {
      requirePermission('documents:approve')(
        { user: { id: 'u1', userCode: 'U1', email: 'u@firm.com', role, permissions } } as any,
        {} as any,
        (err?: any) => resolve({ ok: !err, err })
      );
    });
  const unauthApprove = await invokeApprove('paralegal', ['documents:view', 'documents:upload']);
  assert.strictEqual(unauthApprove.ok, false);
  assert.strictEqual(unauthApprove.err?.statusCode, 403, 'User without documents:approve is rejected with 403');
  const authApprove = await invokeApprove('attorney', ['documents:view', 'documents:approve']);
  assert.strictEqual(authApprove.ok, true, 'User with documents:approve passes');
  console.log('4. Default version, CAT-143/150 v23 parity, loadMatterForDraftResolution, and approval RBAC PASSED.');

  console.log('\n✓ ALL CAT-143 & CAT-150 AUTOMATED TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ CAT-143/CAT-150 test suite failed:', err);
  process.exit(1);
});
