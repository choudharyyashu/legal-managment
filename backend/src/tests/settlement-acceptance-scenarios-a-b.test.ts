import {
  calculateSettlement,
  toCents,
  centsToDollars,
  resolveApprovedLienCents,
  resolveEligibleExpenseCents,
} from '../modules/personal-injury/settlement-calculator.util.js';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

async function runScenarioAcceptance() {
  console.log('================================================================');
  console.log('LEGALPRO: PI SETTLEMENT END-TO-END ACCEPTANCE VERIFICATION');
  console.log('================================================================\n');

  // Matter profile:
  const matter = {
    id: 'mat-pi-accept-01',
    matterNumber: '26-PI-0101',
    title: 'Smith v. Intermountain Logistics',
    contingencyPercentage: '30.00', // Signed 30% fee agreement
  };

  // Posted billing expenses:
  const rawDbExpenses = [
    { id: 'exp-1', category: 'FILING_FEE', vendorName: 'Salt Lake Third District Court', amount: '400.00', status: 'Unbilled' },
    { id: 'exp-2', category: 'MEDICAL_RECORDS', vendorName: 'Ciox Health / U of U Health', amount: '600.00', status: 'Unbilled' },
    { id: 'exp-3', category: 'EXPERT_WITNESS', vendorName: 'Biomechanics Analysis LLC', amount: '2000.00', status: 'Unbilled' },
    { id: 'exp-4', category: 'TRAVEL', vendorName: 'Voided Flight', amount: '350.00', status: 'VOID' }, // Should be excluded
  ];

  // Approved medical lien register:
  const rawDbLiensScenarioA = [
    {
      id: 'lien-1',
      lienholderName: 'Intermountain Healthcare Services',
      assertedAmount: '10000.00',
      finalPayoffAmount: '7000.00',
      status: 'APPROVED',
    },
    {
      id: 'lien-2',
      lienholderName: 'Disputed Radiology Provider',
      assertedAmount: '1200.00',
      finalPayoffAmount: null,
      status: 'DISPUTED', // Should be excluded
    },
  ];

  // Test data mapping matching both Billing and PI calculators:
  const eligibleExpenses = rawDbExpenses
    .filter((e) => {
      const s = String(e.status || '').toUpperCase();
      return s !== 'DRAFT' && s !== 'VOID' && s !== 'VOIDED' && s !== 'REJECTED' && s !== 'DELETED';
    })
    .map((e) => ({
      id: e.id,
      label: e.vendorName ? `${e.category}: ${e.vendorName}` : e.category,
      description: e.vendorName ? `${e.category}: ${e.vendorName}` : e.category,
      category: e.category,
      vendor: e.vendorName,
      amount: Number(e.amount),
      status: e.status,
    }));

  const mapLiens = (liens: any[]) =>
    liens
      .filter((l) => {
        const s = String(l.status || '').toUpperCase();
        return s !== 'REJECTED' && s !== 'DISPUTED' && s !== 'VOID' && s !== 'UNAPPROVED' && s !== 'EXCLUDED';
      })
      .map((l) => ({
        id: l.id,
        holder: l.lienholderName,
        originalAmount: Number(l.assertedAmount || 0),
        negotiatedAmount: Number(l.finalPayoffAmount || l.negotiatedAmount || l.assertedAmount || 0),
        amount: Number(l.finalPayoffAmount || l.negotiatedAmount || l.assertedAmount || 0),
        status: l.status,
      }));

  const eligibleLiensA = mapLiens(rawDbLiensScenarioA);

  console.log('--- SCENARIO A: DUSTEN ACCEPTANCE CRITERIA ---');
  console.log('Gross Recovery: $100,000.00');
  console.log(`Signed Contingency Rate: ${matter.contingencyPercentage}%`);
  console.log(`Posted Expenses (${eligibleExpenses.length}):`);
  eligibleExpenses.forEach((exp) => console.log(`  - ${exp.label}: $${exp.amount.toFixed(2)}`));
  console.log(`Approved Liens (${eligibleLiensA.length}):`);
  eligibleLiensA.forEach((l) => console.log(`  - ${l.holder}: Original $${l.originalAmount.toFixed(2)} -> Payoff $${l.negotiatedAmount.toFixed(2)}`));

  const resultA = calculateSettlement({
    grossRecovery: 100000,
    feeRate: Number(matter.contingencyPercentage),
    caseExpenses: eligibleExpenses,
    medicalLiens: eligibleLiensA,
  });

  console.log('\nCalculated Totals (Scenario A):');
  console.log(`  Gross: $${resultA.numericGross.toFixed(2)}`);
  console.log(`  Attorney Fee: $${resultA.contingencyFeeAmount.toFixed(2)}`);
  console.log(`  Total Expenses: $${resultA.totalCaseExpenses.toFixed(2)}`);
  console.log(`  Total Liens: $${resultA.totalMedicalLiens.toFixed(2)}`);
  console.log(`  Client Net: $${resultA.netClientProceeds.toFixed(2)}`);

  assert(resultA.numericGross === 100000, 'Scenario A gross must be 100000');
  assert(resultA.contingencyFeeAmount === 30000, 'Scenario A attorney fee must be 30000 (30%)');
  assert(resultA.totalCaseExpenses === 3000, 'Scenario A total expenses must be 3000 (400 + 600 + 2000)');
  assert(resultA.totalMedicalLiens === 7000, 'Scenario A lien payoff must be 7000');
  assert(resultA.netClientProceeds === 60000, 'Scenario A client net must be exactly 60000');
  console.log('>>> SCENARIO A VERIFIED: Client Net = $60,000.00 PASSED!\n');

  console.log('--- SCENARIO B: LIEN RENEGOTIATION PAYOFF TO $6,500 ---');
  const rawDbLiensScenarioB = [
    {
      id: 'lien-1',
      lienholderName: 'Intermountain Healthcare Services',
      assertedAmount: '10000.00',
      finalPayoffAmount: '6500.00', // Changed to $6,500
      status: 'APPROVED',
    },
    {
      id: 'lien-2',
      lienholderName: 'Disputed Radiology Provider',
      assertedAmount: '1200.00',
      finalPayoffAmount: null,
      status: 'DISPUTED',
    },
  ];
  const eligibleLiensB = mapLiens(rawDbLiensScenarioB);

  const resultB = calculateSettlement({
    grossRecovery: 100000,
    feeRate: Number(matter.contingencyPercentage),
    caseExpenses: eligibleExpenses,
    medicalLiens: eligibleLiensB,
  });

  console.log('\nCalculated Totals (Scenario B):');
  console.log(`  Gross: $${resultB.numericGross.toFixed(2)}`);
  console.log(`  Attorney Fee: $${resultB.contingencyFeeAmount.toFixed(2)}`);
  console.log(`  Total Expenses: $${resultB.totalCaseExpenses.toFixed(2)}`);
  console.log(`  Total Liens: $${resultB.totalMedicalLiens.toFixed(2)}`);
  console.log(`  Client Net: $${resultB.netClientProceeds.toFixed(2)}`);

  assert(resultB.numericGross === 100000, 'Scenario B gross must be 100000');
  assert(resultB.contingencyFeeAmount === 30000, 'Scenario B attorney fee must remain 30000');
  assert(resultB.totalCaseExpenses === 3000, 'Scenario B total expenses must remain 3000');
  assert(resultB.totalMedicalLiens === 6500, 'Scenario B lien payoff must be 6500');
  assert(resultB.netClientProceeds === 60500, 'Scenario B client net must be exactly 60500');
  assert(resultB.netClientProceeds - resultA.netClientProceeds === 500, 'Client net delta must be exact $500');
  console.log('>>> SCENARIO B VERIFIED: Client Net = $60,500.00 (+ $500) PASSED!\n');

  console.log('================================================================');
  console.log('ALL ACCEPTANCE SCENARIOS VERIFIED SUCCESSFULLY!');
  console.log('================================================================');
}

runScenarioAcceptance().catch((e) => {
  console.error(e);
  process.exit(1);
});
