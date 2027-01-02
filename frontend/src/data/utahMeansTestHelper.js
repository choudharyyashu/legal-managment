// Compares income with the Utah median family income (Form 122A-1), by the date the case is filed.
// Source: U.S. Trustee Program, https://www.justice.gov/ust/means-testing
// The same figures are in backend/src/modules/bankruptcy/utah-median-income.ts; a backend test checks that they agree.
import { localDay } from '../utils/formatDate.js';

const page = (day) => `https://www.justice.gov/ust/eo/bapcpa/${day}/bci_data/median_income_table.htm`;

// `to` on the newest table is the date by which it must be checked again; after it the attorney enters the figure.
export const UTAH_MEDIAN_TABLES = [
  { from: '2025-04-01', to: '2025-05-14', amounts: [82581, 92694, 109600, 124188], perExtraPerson: 11100, source: page('20250401') },
  { from: '2025-05-15', to: '2025-10-31', amounts: [82581, 92694, 109600, 124188], perExtraPerson: 11100, source: page('20250515') },
  { from: '2025-11-01', to: '2026-03-31', amounts: [85644, 93302, 109860, 128363], perExtraPerson: 11100, source: page('20251101') },
  { from: '2026-04-01', to: '2026-07-14', amounts: [87898, 95757, 112751, 131741], perExtraPerson: 11100, source: page('20260401') },
  { from: '2026-07-15', to: '2026-11-30', amounts: [87898, 95757, 112751, 131741], perExtraPerson: 11100, source: page('20260715') },
  { from: '2026-12-01', to: '2027-03-31', amounts: [85650, 95373, 117428, 126150], perExtraPerson: 11100, source: page('20261201') },
];

export const MEANS_TEST_STATUS = {
  pending: 'Pending Means-Test',
  below: 'Below Median (Pass)',
  above: 'Above Median (Form 122A-2 Required)',
};

/** The figure in force on the filing date (today when not filed yet), or null when no stored table covers it. */
export const findUtahMedian = (householdSize, filingDate) => {
  const size = Number(householdSize);
  if (!Number.isInteger(size) || size < 1) return null;
  const day = filingDate ? String(filingDate).slice(0, 10) : localDay();
  const table = UTAH_MEDIAN_TABLES.find((t) => day >= t.from && day <= t.to);
  if (!table) return null;
  return {
    amount: table.amounts[Math.min(size, 4) - 1] + Math.max(0, size - 4) * table.perExtraPerson,
    source: table.source,
    sourceLabel: `U.S. Trustee Program table for cases filed from ${table.from}`,
  };
};

/** Null while the income or the median is missing, so that nothing is classified from incomplete details. */
export const evaluateMeansTest = (householdSize, grossMonthlyIncome, annualMedian) => {
  const median = Number(annualMedian);
  const monthly = Number(grossMonthlyIncome);
  if (!(median > 0) || !(monthly > 0)) return null;

  const annualizedIncome = Math.round(monthly * 12 * 100) / 100;
  return {
    householdSize,
    grossMonthlyIncome: monthly,
    annualizedIncome,
    medianAnnualThreshold: median,
    medianMonthlyThreshold: median / 12,
    isBelowMedian: annualizedIncome <= median,
  };
};

/**
 * What a saved case shows. It is worked out again from the saved income, household and filing date,
 * because the saved wording stays as it was when one of them, or the table, changes.
 */
export const describeMeansTest = (bankruptcyCase) => {
  const { householdSize, monthlyGrossIncome, filingDate, meansTestStatus: saved } = bankruptcyCase || {};
  if (!(Number(monthlyGrossIncome) > 0)) return { status: MEANS_TEST_STATUS.pending, note: 'Monthly income is not recorded.' };
  if (!(Number(householdSize) > 0)) return { status: MEANS_TEST_STATUS.pending, note: 'Household size is not recorded.' };

  const median = findUtahMedian(householdSize, filingDate);
  if (!median) {
    return {
      status: saved || MEANS_TEST_STATUS.pending,
      note: 'No stored median table covers the filing date. Enter the published figure in the calculator.',
    };
  }
  const { isBelowMedian } = evaluateMeansTest(householdSize, monthlyGrossIncome, median.amount);
  const status = isBelowMedian ? MEANS_TEST_STATUS.below : MEANS_TEST_STATUS.above;
  const savedDiffers = /below|above/i.test(saved || '') && /below/i.test(saved) !== isBelowMedian;
  return {
    status,
    note: `Utah median $${median.amount.toLocaleString('en-US')} for a household of ${householdSize}.${
      savedDiffers ? ` The saved result was "${saved}". Check it in the calculator and save again.` : ''
    }`,
  };
};
