/**
 * LEGALPRO — PI CLOSING STATEMENTS (SCENARIO A $60,000 & SCENARIO B $60,500)
 * ISOLATED VERIFICATION & REGRESSION TEST SUITE
 *
 * Uses strictly isolated in-memory matter fixtures + OS temp directory outputs.
 * Zero writes to Railway MySQL, zero overwrites of tracked LEGALPRO_CLIENT_DEMO_EVIDENCE/.
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import PizZip from 'pizzip';
import { PDFParse } from 'pdf-parse';
import { AutomationCatalogService, CatalogAutomationItem } from '../modules/documents/catalog/automation-catalog.service.js';
import { DraftDataResolver } from '../modules/documents/drafts/draft.data-resolver.js';
import { DraftEngine } from '../modules/documents/drafts/draft.engine.js';
import { calculateSettlement } from '../modules/personal-injury/settlement-calculator.util.js';

function extractDocxText(buf: Buffer): string {
  const zip = new PizZip(buf);
  const xmlEntry = zip.file('word/document.xml');
  assert.ok(xmlEntry, 'DOCX missing word/document.xml');
  const xml = xmlEntry.asText();
  // Verify balanced XML tags structurally for document.xml
  assert.ok(xml.includes('<w:document') && xml.includes('</w:document>'), 'Malformed word/document.xml');
  return xml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function parsePdfDetails(buf: Buffer): Promise<{ text: string; total: number; pages: string[] }> {
  assert.strictEqual(buf.subarray(0, 5).toString('utf8'), '%PDF-', 'Buffer must start with %PDF-');
  const parser = new PDFParse({ data: buf });
  const parsed: any = await parser.getText();
  await parser.destroy();
  const pageTexts: string[] = Array.isArray(parsed.pages)
    ? parsed.pages.map((p: any) => String(p?.text || '').replace(/\s+/g, ' ').trim())
    : [];
  return {
    text: String(parsed.text || '').replace(/\s+/g, ' ').trim(),
    total: Number(parsed.total || pageTexts.length || 0),
    pages: pageTexts,
  };
}

function makeCatalogItem(catalogId: 'CAT-143' | 'CAT-150'): CatalogAutomationItem {
  return {
    catalogId,
    number: catalogId === 'CAT-143' ? 143 : 150,
    templateCode: catalogId,
    title:
      catalogId === 'CAT-143'
        ? 'Settlement Disbursement Statement'
        : 'PI Closing Letter and Final Recovery Summary',
    trigger: catalogId === 'CAT-143' ? 'PI_SETTLEMENT_READY' : 'PI_CLOSURE_REVIEWED',
    fields: '',
    practiceArea: 'Personal injury',
    practiceAreaId: 'pa-pi',
    isGlobal: false,
    category: 'Settlement & Closing',
    sharedEngineFeatures: [],
    specificFeatureLinks: [],
    recipe: {},
  };
}

function buildBasePiMatter(lienPayoffAmount: number) {
  const expenses = [
    {
      id: 'exp-1',
      expenseCode: 'EXP-001',
      category: 'FILING_FEE',
      description: 'Salt Lake Third District Court Filing Fee',
      amount: 400,
      status: 'POSTED',
    },
    {
      id: 'exp-2',
      expenseCode: 'EXP-002',
      category: 'MEDICAL_RECORDS',
      description: 'Ciox Health / U of U Health Medical Records',
      amount: 600,
      status: 'POSTED',
    },
    {
      id: 'exp-3',
      expenseCode: 'EXP-003',
      category: 'EXPERT_WITNESS',
      description: 'Biomechanics Analysis LLC Expert Report',
      amount: 2000,
      status: 'POSTED',
    },
    {
      id: 'exp-void',
      expenseCode: 'EXP-VOID',
      category: 'TRAVEL',
      description: 'Voided Flight Expense (Should Exclude)',
      amount: 350,
      status: 'VOID',
    },
  ];

  const liens = [
    {
      id: 'lien-ihc',
      lienholderName: 'Intermountain Healthcare Services (IHC)',
      status: 'APPROVED',
      assertedAmount: 10000,
      negotiatedAmount: lienPayoffAmount,
      finalPayoffAmount: lienPayoffAmount,
    },
    {
      id: 'lien-disputed',
      lienholderName: 'Disputed Radiology Provider',
      status: 'DISPUTED',
      assertedAmount: 1200,
      negotiatedAmount: null,
      finalPayoffAmount: null,
    },
  ];

  return {
    id: 'mat-26-pi-0101',
    matterNumber: '26-PI-0101',
    title: 'Smith v. Intermountain Logistics',
    status: 'Active',
    billingType: 'Contingency',
    contingencyPercentage: 30,
    firmName: 'Heugly & Bludworth, Attorneys at Law',
    client: {
      id: 'cli-smith',
      clientNumber: 'CL-26-0101',
      name: 'Johnathan Smith',
      email: 'johnathan.smith@example.com',
      phone: '801-555-0199',
      address: '450 S Main St, Salt Lake City, UT 84101',
    },
    responsibleAttorney: {
      id: 'att-bludworth',
      name: 'Thomas Bludworth, Esq.',
      email: 'tbludworth@utahslawyers.com',
      barNumber: 'UT-14892',
    },
    practiceArea: { id: 'pa-pi', name: 'Personal Injury', code: 'PI' },
    expenses,
    liens,
    settlementDisbursements: [
      {
        id: 'disb-26-pi-0101',
        // Deliberately simulate stale Scenario A title stored on parent disbursement row
        settlementTitle: 'Smith v. Intermountain Logistics - Scenario A ($7,000 IHC Lien)',
        status: 'DRAFT',
        versions: [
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
            versionStatus: 'HISTORICAL',
            notes: 'Scenario A Baseline ($7,000 IHC Lien)',
          },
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
            notes: 'Scenario B Renegotiated IHC Lien ($6,500)',
          },
        ],
      },
    ],
  };
}

async function runTests() {
  console.log('================================================================');
  console.log('LEGALPRO — PI CLOSING STATEMENTS CORRECTION VERIFICATION SUITE');
  console.log('================================================================\n');

  const explicitOutDir = process.env.PI_TEST_OUT_DIR ? path.resolve(process.env.PI_TEST_OUT_DIR) : null;
  if (explicitOutDir) {
    fs.mkdirSync(explicitOutDir, { recursive: true });
  }
  const tmpDir = explicitOutDir || fs.mkdtempSync(path.join(os.tmpdir(), 'legalpro-pi-corrections-'));

  try {
    // ------------------------------------------------------------------
    // 1. Verify exact settlement math in SettlementCalculator (Scenario A & B)
    // ------------------------------------------------------------------
    const matterA = buildBasePiMatter(7000);
    const matterB = buildBasePiMatter(6500);

    const calcA = calculateSettlement({
      grossRecovery: 100000,
      feeRate: 30,
      caseExpenses: matterA.expenses.filter((e) => e.status === 'POSTED').map((e) => ({ amount: e.amount })),
      medicalLiens: matterA.liens
        .filter((l) => l.status === 'APPROVED')
        .map((l) => ({ negotiatedAmount: l.finalPayoffAmount ?? undefined, originalAmount: l.assertedAmount })),
    });
    assert.strictEqual(calcA.contingencyFeeAmount, 30000, 'Scenario A fee must be $30,000');
    assert.strictEqual(calcA.totalCaseExpenses, 3000, 'Scenario A expenses must be $3,000');
    assert.strictEqual(calcA.totalMedicalLiens, 7000, 'Scenario A liens must be $7,000');
    assert.strictEqual(calcA.netClientProceeds, 60000, 'Scenario A net must be $60,000');

    const calcB = calculateSettlement({
      grossRecovery: 100000,
      feeRate: 30,
      caseExpenses: matterB.expenses.filter((e) => e.status === 'POSTED').map((e) => ({ amount: e.amount })),
      medicalLiens: matterB.liens
        .filter((l) => l.status === 'APPROVED')
        .map((l) => ({ negotiatedAmount: l.finalPayoffAmount ?? undefined, originalAmount: l.assertedAmount })),
    });
    assert.strictEqual(calcB.contingencyFeeAmount, 30000, 'Scenario B fee must remain $30,000');
    assert.strictEqual(calcB.totalCaseExpenses, 3000, 'Scenario B expenses must remain $3,000');
    assert.strictEqual(calcB.totalMedicalLiens, 6500, 'Scenario B liens must be $6,500');
    assert.strictEqual(calcB.netClientProceeds, 60500, 'Scenario B net must be $60,500');
    console.log('1. PI SettlementCalculator math parity (Scenario A $60k & Scenario B $60.5k) PASSED.');

    // ------------------------------------------------------------------
    // 2. Verify CAT-143 & CAT-150 Scenario A ($60,000) & Scenario B ($60,500)
    //    via AutomationCatalogService + DraftDataResolver + DraftEngine
    // ------------------------------------------------------------------
    const scenarios = [
      {
        label: 'Scenario_A_60000',
        matter: matterA,
        versionNum: 23,
        expectedLien: '$7,000.00',
        expectedNet: '$60,000.00',
        forbiddenAmounts: ['$6,500.00', '$60,500.00'],
        expectStaleScenarioATitleRemoved: false,
      },
      {
        label: 'Scenario_B_60500',
        matter: matterB,
        versionNum: 24,
        expectedLien: '$6,500.00',
        expectedNet: '$60,500.00',
        forbiddenAmounts: ['$7,000.00', '$60,000.00'],
        expectStaleScenarioATitleRemoved: true,
      },
    ];

    const savedOutputs: Array<{ docxPath: string; pdfPath: string; expectedNet: string; expectedLien: string }> = [];

    for (const sc of scenarios) {
      for (const catalogId of ['CAT-143', 'CAT-150'] as const) {
        const resolved = DraftDataResolver.resolve(
          sc.matter,
          { templateCode: catalogId, fieldMappings: [] } as any,
          { settlementVersionNumber: sc.versionNum }
        );

        assert.strictEqual(
          resolved.isValid,
          true,
          `${catalogId} ${sc.label} must validate cleanly; got missingFields=${JSON.stringify(resolved.missingFields)}`
        );
        assert.strictEqual(resolved.resolvedData.Firm?.Name, 'Heugly & Bludworth, Attorneys at Law', 'Firm.Name must populate');
        assert.ok(
          String(resolved.resolvedData.CurrentDate?.Long || '').length > 5,
          'CurrentDate.Long must populate'
        );

        if (sc.expectStaleScenarioATitleRemoved) {
          const resolvedTitle = String(resolved.resolvedData.Settlement?.Title || '');
          assert.strictEqual(
            /scenario\s*a|\$7,000/i.test(resolvedTitle),
            false,
            `Scenario B ${catalogId} title must NOT retain stale Scenario A ($7,000) label; got "${resolvedTitle}"`
          );
        }

        // Generate DOCX using live AutomationCatalogService template builder
        const tplBuf = AutomationCatalogService.buildCatalogTemplateDocx(makeCatalogItem(catalogId));
        const docxBuf = DraftEngine.generateDocx(tplBuf, resolved.resolvedData);
        const docxPath = path.join(tmpDir, `${catalogId}_${sc.label}.docx`);
        fs.writeFileSync(docxPath, docxBuf);

        assert.strictEqual(docxBuf.subarray(0, 2).toString('utf8'), 'PK', `${catalogId} DOCX must be valid ZIP`);
        const docxText = extractDocxText(docxBuf);
        assert.strictEqual(/\{\{|\}\}/.test(docxText), false, `${catalogId} DOCX contains unresolved placeholders`);
        assert.strictEqual(/\b(undefined|NaN)\b/.test(docxText), false, `${catalogId} DOCX contains undefined/NaN`);

        // Confirm Firm.Name and Date: populated (not trailing blank after Date:)
        assert.ok(docxText.includes('Heugly & Bludworth, Attorneys at Law'), `${catalogId} DOCX missing Firm.Name`);
        assert.ok(docxText.includes(String(resolved.resolvedData.CurrentDate.Long)), `${catalogId} DOCX missing populated Date`);
        assert.ok(!/Date:\s*$/.test(docxText), `${catalogId} DOCX has blank Date:`);

        // Verify financial figures in DOCX
        for (const required of ['$100,000.00', '$30,000.00', '$3,000.00', '$400.00', '$600.00', '$2,000.00', sc.expectedLien, sc.expectedNet]) {
          if (catalogId === 'CAT-150' && ['$400.00', '$600.00', '$2,000.00'].includes(required)) {
            // CAT-150 closing letter summarizes total expenses & liens cleanly
            continue;
          }
          assert.ok(docxText.includes(required), `${catalogId} ${sc.label} DOCX missing ${required}`);
        }
        for (const forbidden of sc.forbiddenAmounts) {
          assert.strictEqual(docxText.includes(forbidden), false, `${catalogId} ${sc.label} DOCX contains wrong-scenario value ${forbidden}`);
        }
        assert.strictEqual(docxText.includes('Disputed Radiology'), false, 'DISPUTED lien must be excluded');
        assert.strictEqual(docxText.includes('Voided Flight'), false, 'VOID expense must be excluded');

        // Convert DOCX -> PDF and verify page count & no footer-only overflow
        const pdfBuf = await DraftEngine.convertDocxToPdf(docxBuf, `${catalogId}-${sc.label}`, {
          title: resolved.resolvedData.Settlement.Title,
          draftCode: `TEST-${catalogId}-v${sc.versionNum}`,
          matterNumber: '26-PI-0101',
          clientName: 'Johnathan Smith',
        });
        const pdfPath = path.join(tmpDir, `${catalogId}_${sc.label}.pdf`);
        fs.writeFileSync(pdfPath, pdfBuf);

        const pdfInfo = await parsePdfDetails(pdfBuf);
        assert.strictEqual(
          pdfInfo.total,
          1,
          `${catalogId} ${sc.label} PDF should fit cleanly on 1 page without footer overflow (got ${pdfInfo.total} pages): ${JSON.stringify(pdfInfo.pages)}`
        );
        assert.ok(pdfInfo.text.includes('Page 1 of 1'), `${catalogId} ${sc.label} PDF missing Page 1 of 1 footer`);
        assert.ok(pdfInfo.text.includes('Heugly & Bludworth, Attorneys at Law'), `${catalogId} ${sc.label} PDF missing Firm.Name`);
        assert.ok(pdfInfo.text.includes(String(resolved.resolvedData.CurrentDate.Long)), `${catalogId} ${sc.label} PDF missing populated Date`);
        for (const required of ['$100,000.00', '$30,000.00', '$3,000.00', sc.expectedLien, sc.expectedNet]) {
          assert.ok(pdfInfo.text.includes(required), `${catalogId} ${sc.label} PDF missing ${required}`);
        }
        for (const forbidden of sc.forbiddenAmounts) {
          assert.strictEqual(pdfInfo.text.includes(forbidden), false, `${catalogId} ${sc.label} PDF contains wrong-scenario value ${forbidden}`);
        }

        savedOutputs.push({
          docxPath,
          pdfPath,
          expectedNet: sc.expectedNet,
          expectedLien: sc.expectedLien,
        });

        console.log(
          `2. ${catalogId} ${sc.label}: DOCX (${docxBuf.length}B) & PDF (${pdfBuf.length}B, ${pdfInfo.total} page, Net=${sc.expectedNet}, Lien=${sc.expectedLien}) PASSED.`
        );
      }
    }

    // ------------------------------------------------------------------
    // 3. Verify Scenario A temp artifacts were NOT mutated by Scenario B run
    // ------------------------------------------------------------------
    for (const out of savedOutputs) {
      const dText = extractDocxText(fs.readFileSync(out.docxPath));
      const pInfo = await parsePdfDetails(fs.readFileSync(out.pdfPath));
      assert.ok(dText.includes(out.expectedNet) && dText.includes(out.expectedLien), `Persisted DOCX corrupted: ${out.docxPath}`);
      assert.ok(pInfo.text.includes(out.expectedNet) && pInfo.text.includes(out.expectedLien), `Persisted PDF corrupted: ${out.pdfPath}`);
    }
    console.log('3. Scenario A & Scenario B artifact independence PASSED.');

    // ------------------------------------------------------------------
    // 4. Verify Source Lien Mismatch Guard (live DB 26-PI-0101 v24 vs pi_liens $7,000 condition)
    // ------------------------------------------------------------------
    const mismatchedMatter = buildBasePiMatter(7000); // pi_liens has $7,000 APPROVED, no $6,500 reduction
    const mismatchResolved = DraftDataResolver.resolve(
      mismatchedMatter,
      { templateCode: 'CAT-143', fieldMappings: [] } as any,
      { settlementVersionNumber: 24 } // active DRAFT v24 claims $6,500
    );
    assert.strictEqual(mismatchResolved.isValid, false, 'Mismatched pi_liens ($7,000) vs v24 ($6,500) must fail validation');
    assert.strictEqual(mismatchResolved.canGenerate, false, 'canGenerate must be false on lien mismatch');
    const mismatchFlag = mismatchResolved.missingFields.find((f) => f.reason === 'SOURCE_DATA_MISMATCH');
    assert.ok(mismatchFlag, 'Must emit SOURCE_DATA_MISMATCH flag when itemized liens disagree with version total');
    assert.ok(
      mismatchFlag.description.includes('$6,500.00') && mismatchFlag.description.includes('$7,000.00'),
      'Mismatch flag must state both conflicting figures clearly'
    );
    console.log('4. Unapproved Lien Reduction / Source Mismatch Guard (blocks $6,500 vs $7,000 contradiction) PASSED.');

    // ------------------------------------------------------------------
    // 5. Verify customOverrides CANNOT bypass financial/identity source validation
    // ------------------------------------------------------------------
    const bypassAttempt = DraftDataResolver.resolve(
      mismatchedMatter,
      { templateCode: 'CAT-143', fieldMappings: [] } as any,
      {
        settlementVersionNumber: 24,
        settlementLiens: [
          { lienholderName: 'Forged Override IHC', status: 'APPROVED', assertedAmount: 10000, finalPayoffAmount: 6500 },
        ],
        'Settlement.TotalLiensFormatted': '$6,500.00',
        'Client.Id': 'foreign-client-id',
      }
    );
    assert.strictEqual(bypassAttempt.isValid, false, 'customOverrides bypass attempt MUST fail validation');
    assert.ok(
      bypassAttempt.missingFields.some(
        (f) => f.reason === 'SOURCE_DATA_MISMATCH' && f.sourceField === 'customOverrides'
      ),
      'customOverrides bypass attempt must emit explicit customOverrides SOURCE_DATA_MISMATCH flag'
    );
    assert.strictEqual(
      bypassAttempt.resolvedData.settlementLiens[0]?.payoffAmount,
      7000,
      'resolvedData.settlementLiens must retain authoritative $7,000 matter lien, never customOverride'
    );
    console.log('5. Custom override financial/identity bypass prevention PASSED.');

    // ------------------------------------------------------------------
    // 6. Verify Cross-Client & Cross-Matter Reference Blocking
    // ------------------------------------------------------------------
    const crossClientMatter: any = buildBasePiMatter(7000);
    crossClientMatter.clientId = 'different-client-id';
    const crossClientRes = DraftDataResolver.resolve(
      crossClientMatter,
      { templateCode: 'CAT-143', fieldMappings: [] } as any,
      { settlementVersionNumber: 23 }
    );
    assert.strictEqual(crossClientRes.isValid, false, 'Cross-client matter reference must be blocked');
    assert.ok(
      crossClientRes.missingFields.some(
        (f) => f.reason === 'SOURCE_DATA_MISMATCH' && f.sourceEntity === 'Client'
      ),
      'Cross-client violation must emit Client SOURCE_DATA_MISMATCH'
    );

    const crossMatterLien: any = buildBasePiMatter(7000);
    crossMatterLien.liens[0].matterId = 'unrelated-matter-id';
    const crossLienRes = DraftDataResolver.resolve(
      crossMatterLien,
      { templateCode: 'CAT-143', fieldMappings: [] } as any,
      { settlementVersionNumber: 23 }
    );
    assert.strictEqual(crossLienRes.isValid, false, 'Foreign lien matterId must be blocked');
    console.log('6. Cross-client & cross-matter reference blocking PASSED.');

    // ------------------------------------------------------------------
    // 7. Verify Settlement Version Arithmetic Integrity Guard
    // ------------------------------------------------------------------
    const badMathMatter: any = buildBasePiMatter(7000);
    badMathMatter.settlementDisbursements[0].versions[0].netClientRecovery = 65000; // Tampered net (should be 60000)
    const badMathRes = DraftDataResolver.resolve(
      badMathMatter,
      { templateCode: 'CAT-143', fieldMappings: [] } as any,
      { settlementVersionNumber: 23 }
    );
    assert.strictEqual(badMathRes.isValid, false, 'Tampered settlement arithmetic must be blocked');
    assert.ok(
      badMathRes.missingFields.some(
        (f) => f.reason === 'SOURCE_DATA_MISMATCH' && f.sourceField === 'netClientRecovery'
      ),
      'Arithmetic imbalance must emit netClientRecovery SOURCE_DATA_MISMATCH'
    );
    console.log('7. Settlement arithmetic imbalance guard PASSED.');

    // ------------------------------------------------------------------
    // 8. Verify Multi-Page PDF Conversion Produces Zero Footer-Only Blank Pages
    // ------------------------------------------------------------------
    const longParagraphs = Array.from({ length: 75 }, (_, i) =>
      `${i + 1}. Paragraph verifying multi-page legal instrument pagination and margin-safe footer rendering without creating orphaned footer-only pages.`
    );
    const longDocx = DraftEngine.buildDocxFromText('Multi-Page Pagination Verification', longParagraphs.join('\n'));
    const longPdf = await DraftEngine.convertDocxToPdf(longDocx, 'MULTIPAGE-VERIFY', {
      title: 'Multi-Page Pagination Verification',
      draftCode: 'TEST-MULTI-01',
      matterNumber: '26-PI-0101',
      clientName: 'Johnathan Smith',
    });
    const longPdfInfo = await parsePdfDetails(longPdf);
    assert.ok(longPdfInfo.total >= 2, `75-line document should span >= 2 pages (got ${longPdfInfo.total})`);
    for (let idx = 0; idx < longPdfInfo.pages.length; idx++) {
      const pText = longPdfInfo.pages[idx];
      const bodyOnly = pText.replace(/CONFIDENTIAL LEGAL INSTRUMENT\s*[—-]\s*Page \d+ of \d+/g, '').trim();
      assert.ok(bodyOnly.length > 20, `Multi-page PDF page ${idx + 1} is footer-only/empty: "${pText}"`);
      assert.ok(
        pText.includes(`Page ${idx + 1} of ${longPdfInfo.total}`),
        `Multi-page PDF page ${idx + 1} missing footer "Page ${idx + 1} of ${longPdfInfo.total}"`
      );
    }
    console.log(`8. Multi-page PDF regression check (${longPdfInfo.total} pages, 0 footer-only pages) PASSED.`);

    console.log('\n✓ ALL PI CLOSING STATEMENTS CORRECTION & ISOLATION TESTS PASSED.');
  } finally {
    if (!explicitOutDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

runTests().catch((err) => {
  console.error('❌ PI Closing Statements verification failed:', err);
  process.exit(1);
});
