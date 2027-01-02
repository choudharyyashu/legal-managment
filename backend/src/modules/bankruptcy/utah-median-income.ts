/**
 * Utah median family income for the Form 122A-1 comparison, by the date the case is filed.
 *
 * Source: U.S. Trustee Program, https://www.justice.gov/ust/means-testing (each table's own page is in `source`).
 * The same figures are in frontend/src/data/utahMeansTestHelper.js; means-test-median.test.ts checks that they agree.
 * When a new table is published: give the last one its real end date and add the new one below it.
 */

interface MedianTable {
  from: string;
  /** Last filing date the table covers. For the newest table, the date by which it must be checked again. */
  to: string;
  /** Annual figures for households of 1, 2, 3 and 4. */
  amounts: [number, number, number, number];
  perExtraPerson: number;
  source: string;
}

const page = (day: string) => `https://www.justice.gov/ust/eo/bapcpa/${day}/bci_data/median_income_table.htm`;

export const UTAH_MEDIAN_TABLES: MedianTable[] = [
  { from: '2025-04-01', to: '2025-05-14', amounts: [82581, 92694, 109600, 124188], perExtraPerson: 11100, source: page('20250401') },
  { from: '2025-05-15', to: '2025-10-31', amounts: [82581, 92694, 109600, 124188], perExtraPerson: 11100, source: page('20250515') },
  { from: '2025-11-01', to: '2026-03-31', amounts: [85644, 93302, 109860, 128363], perExtraPerson: 11100, source: page('20251101') },
  { from: '2026-04-01', to: '2026-07-14', amounts: [87898, 95757, 112751, 131741], perExtraPerson: 11100, source: page('20260401') },
  { from: '2026-07-15', to: '2026-11-30', amounts: [87898, 95757, 112751, 131741], perExtraPerson: 11100, source: page('20260715') },
  // Checked January 2, 2027. New tables usually come in April and November, so this one is not trusted past March.
  { from: '2026-12-01', to: '2027-03-31', amounts: [85650, 95373, 117428, 126150], perExtraPerson: 11100, source: page('20261201') },
];

export const MEANS_TEST_STATUS = {
  pending: 'Pending Means-Test',
  below: 'Below Median (Pass)',
  above: 'Above Median (Form 122A-2 Required)',
} as const;

const todayInUtah = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());

function dayOf(value: unknown): string {
  if (!value) return todayInUtah(); // not filed yet
  return (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
}

/** The figure in force on the filing date, or null when no stored table covers it. */
export function findUtahMedian(householdSize: unknown, filingDate?: unknown): { amount: number; source: string } | null {
  const size = Number(householdSize);
  if (!Number.isInteger(size) || size < 1) return null;
  const day = dayOf(filingDate);
  const table = UTAH_MEDIAN_TABLES.find((t) => day >= t.from && day <= t.to);
  if (!table) return null;
  return {
    amount: table.amounts[Math.min(size, 4) - 1] + Math.max(0, size - 4) * table.perExtraPerson,
    source: table.source,
  };
}

/**
 * Compares annual income with the median. Null when the income, the household size or the table is missing:
 * nothing is classified from incomplete details.
 */
export function compareWithUtahMedian(input: { householdSize: unknown; monthlyGrossIncome: unknown; filingDate?: unknown }) {
  const monthly = Number(input.monthlyGrossIncome);
  const median = findUtahMedian(input.householdSize, input.filingDate);
  if (!(monthly > 0) || !median) return null;
  const annualizedIncome = Math.round(monthly * 12 * 100) / 100;
  return { annualizedIncome, median: median.amount, source: median.source, isBelowMedian: annualizedIncome <= median.amount };
}

export function meansTestStatusFor(input: { householdSize: unknown; monthlyGrossIncome: unknown; filingDate?: unknown }): string {
  const result = compareWithUtahMedian(input);
  if (!result) return MEANS_TEST_STATUS.pending;
  return result.isBelowMedian ? MEANS_TEST_STATUS.below : MEANS_TEST_STATUS.above;
}
