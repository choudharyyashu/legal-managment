import fs from 'fs';
import path from 'path';
import { prisma } from '../config/database.js';
import { calculateSettlement } from '../modules/personal-injury/settlement-calculator.util.js';

async function seedDustenDeliverables() {
  console.log('--- SEEDING DUSTEN ACCEPTANCE DATA ---');

  // 1. Ensure Client CLI-1001 exists
  let client = await prisma.client.findFirst({
    where: { clientNumber: 'CLI-1001' },
  });

  if (!client) {
    client = await prisma.client.create({
      data: {
        clientNumber: 'CLI-1001',
        name: 'Johnathan Smith',
        clientType: 'Individual',
        email: 'j.smith@example.com',
        phone: '(801) 555-0144',
        address: '1420 Wasatch Blvd, Salt Lake City, UT 84108',
        status: 'Active',
        portalAccessEnabled: true,
      },
    });
    console.log('Created Client CLI-1001:', client.id);
  } else {
    console.log('Client CLI-1001 exists:', client.id);
  }

  // 2. Ensure Admin / Attorney user exists
  const attorney = await prisma.user.findFirst({
    where: { email: 't.bludworth@utahslawyers.com' },
  }) || (await prisma.user.findFirst());

  if (!attorney) throw new Error('No attorney found in database');

  // 3. Ensure PI Matter 26-PI-0101 exists with 30% signed contingency fee
  let piMatter = await prisma.matter.findFirst({
    where: { matterNumber: '26-PI-0101' },
  });

  if (!piMatter) {
    piMatter = await prisma.matter.create({
      data: {
        matterNumber: '26-PI-0101',
        title: 'Smith v. Intermountain Logistics & Freight',
        clientId: client.id,
        practiceAreaId: 'pa-pi',
        responsibleAttorneyId: attorney.id,
        status: 'Active',
        billingType: 'Contingency',
        contingencyPercentage: 30.00,
        budget: 0,
        courtName: 'Utah Third Judicial District Court - Salt Lake City',
        openDate: new Date('2026-11-01'),
        description: 'Commercial carrier collision on I-15. Severe soft-tissue and disc herniation injuries. 30% contingency retainer executed.',
      },
    });
    console.log('Created Matter 26-PI-0101:', piMatter.id);
  } else {
    // Update contingency fee to exact 30.00%
    piMatter = await prisma.matter.update({
      where: { id: piMatter.id },
      data: { contingencyPercentage: 30.00, billingType: 'Contingency' },
    });
    console.log('Updated Matter 26-PI-0101 to 30% fee:', piMatter.id);
  }

  // 4. Ensure 3 Posted Expenses exist for 26-PI-0101
  const targetExpenses = [
    { code: 'EXP-PI-001', category: 'Court Filing Fee', vendor: 'Salt Lake Third District Court', amount: 400.00 },
    { code: 'EXP-PI-002', category: 'Medical Records Retrieval', vendor: 'Ciox Health / U of U Health', amount: 600.00 },
    { code: 'EXP-PI-003', category: 'Expert Witness Fee', vendor: 'Biomechanics Analysis LLC', amount: 2000.00 },
  ];

  for (const exp of targetExpenses) {
    const existing = await prisma.expense.findFirst({ where: { expenseCode: exp.code } });
    if (!existing) {
      await prisma.expense.create({
        data: {
          expenseCode: exp.code,
          matterId: piMatter.id,
          incurredByUserId: attorney.id,
          date: new Date('2026-11-15'),
          category: exp.category,
          vendorName: exp.vendor,
          amount: exp.amount,
          isBillable: true,
          status: 'Unbilled',
        },
      });
      console.log(`Created Expense ${exp.code}: $${exp.amount}`);
    }
  }

  // 5. Ensure Medical Lien in pi_liens exists for 26-PI-0101
  let lien = await prisma.pILien.findFirst({
    where: { matterId: piMatter.id, lienholderName: 'Intermountain Healthcare Services (IHC)' },
  });

  if (!lien) {
    lien = await prisma.pILien.create({
      data: {
        matterId: piMatter.id,
        lienholderName: 'Intermountain Healthcare Services (IHC)',
        category: 'Hospital Lien',
        accountReference: 'IHC-ACCT-88921-S',
        assertedAmount: 10000.00,
        negotiatedAmount: 7000.00,
        finalPayoffAmount: 7000.00,
        status: 'APPROVED',
        notes: 'Asserted $10,000; negotiated statutory reduction to $7,000 under Utah Code § 38-7-1 et seq.',
      },
    });
    console.log('Created Lien IHC with $7,000 Payoff:', lien.id);
  }

  // 6. Link Intake INT-26-0001 to Client CLI-1001 and Matter 26-FAM-0101
  let famMatter = await prisma.matter.findFirst({ where: { matterNumber: '26-FAM-0101' } });
  let intake = await prisma.intake.findFirst({ where: { intakeNumber: 'INT-26-0001' } });

  if (intake && famMatter) {
    await prisma.intake.update({
      where: { id: intake.id },
      data: {
        convertedToClient: true,
        convertedClientId: client.id,
        convertedMatterId: famMatter.id,
        conflictStatus: 'Cleared',
      },
    });
    console.log('Linked Intake INT-26-0001 to Client CLI-1001 and Matter 26-FAM-0101.');
  }

  // 7. Calculate Scenarios A & B
  const expensesList = [
    { id: 'exp-1', label: 'Court Filing Fee: Salt Lake Third District Court', amount: 400.00, status: 'Unbilled' },
    { id: 'exp-2', label: 'Medical Records Retrieval: Ciox Health / U of U Health', amount: 600.00, status: 'Unbilled' },
    { id: 'exp-3', label: 'Expert Witness Fee: Biomechanics Analysis LLC', amount: 2000.00, status: 'Unbilled' },
  ];

  const liensA = [{ id: lien.id, holder: 'Intermountain Healthcare Services (IHC)', originalAmount: 10000.00, negotiatedAmount: 7000.00, status: 'APPROVED' }];
  const liensB = [{ id: lien.id, holder: 'Intermountain Healthcare Services (IHC)', originalAmount: 10000.00, negotiatedAmount: 6500.00, status: 'APPROVED' }];

  const resA = calculateSettlement({ grossRecovery: 100000, feeRate: 30, caseExpenses: expensesList, medicalLiens: liensA });
  const resB = calculateSettlement({ grossRecovery: 100000, feeRate: 30, caseExpenses: expensesList, medicalLiens: liensB });

  console.log('Scenario A (Lien $7,000): Net to Client =', resA.netClientProceeds);
  console.log('Scenario B (Lien $6,500): Net to Client =', resB.netClientProceeds);

  // 8. Generate HTML / Text Closing Statement Deliverables
  const deliverablesDir = path.resolve('..', 'LEGALPRO_CLIENT_DEMO_EVIDENCE');
  if (!fs.existsSync(deliverablesDir)) fs.mkdirSync(deliverablesDir, { recursive: true });

  const generateStatementHtml = (scenario: 'A' | 'B', lienPayoff: number, clientNet: number) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Settlement Closing Statement - Scenario ${scenario}</title>
  <style>
    body { font-family: 'Times New Roman', serif; margin: 40px; color: #111; line-height: 1.4; }
    .header { text-align: center; border-bottom: 2px solid #06244B; padding-bottom: 15px; margin-bottom: 20px; }
    .firm { font-size: 20px; font-weight: bold; color: #06244B; letter-spacing: 1px; }
    .sub { font-size: 12px; color: #555; }
    .title { font-size: 15px; font-weight: bold; text-align: center; margin: 15px 0 5px 0; color: #06244B; }
    .rule { font-size: 11px; font-style: italic; text-align: center; color: #666; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 13px; }
    th, td { padding: 8px 12px; }
    .section-head { background: #06244B; color: #fff; font-weight: bold; }
    .item-row { border-bottom: 1px solid #ddd; }
    .indent { padding-left: 25px; color: #444; }
    .neg { color: #b00; font-weight: bold; }
    .net-box { background: #e8f5e9; border: 2px solid #2e7d32; font-size: 16px; font-weight: bold; color: #1b5e20; }
    .sig-table { margin-top: 40px; }
    .sig-line { border-top: 1px solid #333; padding-top: 5px; font-size: 11px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="firm">HEUGLY &amp; BLUDWORTH, P.C.</div>
    <div class="sub">ATTORNEYS AT LAW • 175 SOUTH MAIN STREET, SUITE 900, SALT LAKE CITY, UT 84111</div>
    <div class="sub" style="color: #A4432B; font-weight: bold;">IOLTA Trust Accounting Disbursement Division</div>
  </div>

  <div class="title">OFFICIAL SETTLEMENT DISBURSEMENT STATEMENT (SCENARIO ${scenario})</div>
  <div class="rule">Prepared pursuant to Utah Rules of Professional Conduct, Rule 1.5(c)</div>

  <table style="background: #fdfaf6; border: 1px solid #D9D6CF; margin-bottom: 15px;">
    <tr>
      <td><strong>Client / Claimant:</strong> Johnathan Smith (CLI-1001)</td>
      <td><strong>Matter Number:</strong> 26-PI-0101</td>
    </tr>
    <tr>
      <td><strong>Case Caption:</strong> Smith v. Intermountain Logistics</td>
      <td><strong>Disbursement Date:</strong> November 30, 2026</td>
    </tr>
    <tr>
      <td><strong>Responsible Counsel:</strong> Thomas Bludworth, Esq.</td>
      <td><strong>Status:</strong> Approved for Disbursement</td>
    </tr>
  </table>

  <table>
    <tr class="section-head">
      <td>I. TOTAL GROSS RECOVERY</td>
      <td style="text-align: right;">$100,000.00</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Gross Recovery from Third-Party Liability Carrier (State Farm)</td>
      <td style="text-align: right;">$100,000.00</td>
    </tr>

    <tr class="section-head" style="background: #f5f5f5; color: #06244B;">
      <td>II. ATTORNEY CONTINGENCY FEE (Signed 30.00% Agreement)</td>
      <td style="text-align: right;" class="neg">-$30,000.00</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Heugly &amp; Bludworth Legal Fee (30.00% of $100,000.00 recovery)</td>
      <td style="text-align: right;" class="neg">-$30,000.00</td>
    </tr>

    <tr class="section-head" style="background: #f5f5f5; color: #06244B;">
      <td>III. ITEMIZED POSTED LITIGATION EXPENSES (Billing Ledger)</td>
      <td style="text-align: right;" class="neg">-$3,000.00</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Court Filing Fee (Salt Lake Third District Court) [EXP-PI-001]</td>
      <td style="text-align: right;">-$400.00</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Medical Records Retrieval (Ciox Health / U of U Health) [EXP-PI-002]</td>
      <td style="text-align: right;">-$600.00</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Expert Witness Fee (Biomechanics Analysis LLC) [EXP-PI-003]</td>
      <td style="text-align: right;">-$2,000.00</td>
    </tr>

    <tr class="section-head" style="background: #f5f5f5; color: #06244B;">
      <td>IV. RESOLVED HEALTHCARE LIENS &amp; STATUTORY PAYOFFS</td>
      <td style="text-align: right;" class="neg">-$${lienPayoff.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
    </tr>
    <tr class="item-row">
      <td class="indent">Intermountain Healthcare Services (Asserted: $10,000.00 -> Payoff: $${lienPayoff.toLocaleString('en-US', { minimumFractionDigits: 2 })})</td>
      <td style="text-align: right;">-$${lienPayoff.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
    </tr>

    <tr><td colspan="2" style="height: 10px;"></td></tr>
    <tr class="net-box">
      <td>V. FINAL NET PROCEEDS DISBURSED TO CLIENT</td>
      <td style="text-align: right;">$${clientNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
    </tr>
  </table>

  <table class="sig-table">
    <tr>
      <td style="width: 45%;">
        <div class="sig-line">
          <strong>Johnathan Smith</strong><br>
          Client / Claimant Signature<br>
          Date: ________________________
        </div>
      </td>
      <td style="width: 10%;"></td>
      <td style="width: 45%;">
        <div class="sig-line">
          <strong>Thomas Bludworth, Esq.</strong><br>
          Litigation Partner, Heugly &amp; Bludworth, P.C.<br>
          Date: November 30, 2026
        </div>
      </td>
    </tr>
  </table>
</body>
</html>
`;

  const fileA = path.join(deliverablesDir, 'PI_Closing_Statement_Scenario_A_7000_Lien.html');
  const fileB = path.join(deliverablesDir, 'PI_Closing_Statement_Scenario_B_6500_Lien.html');

  fs.writeFileSync(fileA, generateStatementHtml('A', 7000.00, 60000.00), 'utf8');
  fs.writeFileSync(fileB, generateStatementHtml('B', 6500.00, 60500.00), 'utf8');

  console.log('Saved Scenario A Closing Statement HTML:', fileA);
  console.log('Saved Scenario B Closing Statement HTML:', fileB);
  console.log('--- SEEDING COMPLETED SUCCESSFULLY ---');
}

seedDustenDeliverables()
  .catch((err) => {
    console.error('Error seeding deliverables:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
