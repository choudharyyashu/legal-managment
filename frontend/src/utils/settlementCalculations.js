/**
 * Shared authoritative settlement disbursement calculation helpers using integer-cent arithmetic.
 * Ensures decimal-safe currency math, avoiding floating-point drift.
 * Handles custom signed fee percentages, approved negotiated lien payoffs, and eligible posted expenses.
 */

export function toCents(value) {
  if (value === null || value === undefined) return 0;
  const num = typeof value === 'string' ? parseFloat(value.replace(/[^0-9.-]+/g, '')) : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

export function centsToDollars(cents) {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export function formatFeeRateDisplay(feeRate, feeRateOption = 'standard') {
  if (feeRateOption === 'exact') {
    return '1/3 (Exact)';
  }
  const numericRate = Number(feeRate);
  if (!Number.isFinite(numericRate)) return '0.00%';
  return `${numericRate.toFixed(2)}%`;
}

// Same list as the backend (settlement-calculator.util.ts). A billed expense is already charged through an invoice.
const INELIGIBLE_EXPENSE_STATUSES = new Set(['DRAFT', 'VOID', 'VOIDED', 'REJECTED', 'DELETED', 'REIMBURSED', 'BILLED', 'INVOICED']);
const INELIGIBLE_LIEN_STATUSES = new Set(['WAIVED', 'REJECTED', 'DISPUTED', 'VOID', 'UNAPPROVED', 'EXCLUDED', 'PAID', 'PAID & SATISFACTION RELEASED']);

/**
 * Filter and normalize matter billing expense records for settlement calculation.
 */
export function mapMatterExpensesForSettlement(rawExpenses = []) {
  if (!Array.isArray(rawExpenses)) return [];
  return rawExpenses
    .filter((e) => !INELIGIBLE_EXPENSE_STATUSES.has(String(e?.status || '').toUpperCase()))
    .map((e) => {
      const name = e.vendorName ? `${e.category || 'Expense'}: ${e.vendorName}` : (e.category || 'Case Expense');
      return {
        id: e.id,
        label: name,
        description: name,
        category: e.category,
        vendor: e.vendorName,
        amount: Number(e.amount || 0),
        status: e.status || 'POSTED',
      };
    });
}

/**
 * Filter and normalize matter lien register records using authoritative negotiated payoffs.
 * Preserves explicit $0 negotiated/settled payoffs instead of falling back to asserted amounts.
 */
export function mapMatterLiensForSettlement(rawLiens = [], defaultHolder = 'Medical Provider') {
  if (!Array.isArray(rawLiens)) return [];
  return rawLiens
    .filter((l) => !INELIGIBLE_LIEN_STATUSES.has(String(l?.status || '').toUpperCase()))
    .map((l) => {
      const resolvedPayoff = centsToDollars(resolveApprovedLienCents(l));
      return {
        id: l.id,
        holder: l.lienholderName || l.holder || l.provider?.providerName || defaultHolder,
        originalAmount: Number(l.assertedAmount || l.originalAmount || 0),
        negotiatedAmount: resolvedPayoff,
        amount: resolvedPayoff,
        status: l.status || 'APPROVED',
      };
    });
}

const NOT_OWED_LIEN_STATUSES = new Set(['REJECTED', 'DISPUTED', 'VOID', 'UNAPPROVED', 'EXCLUDED']);

/**
 * Payoff and saving of one lien as the lien register shows them. The payoff is the same one the settlement deducts.
 * A paid lien keeps its amount, a waived one is a full saving, and a disputed or rejected one is not a saving.
 */
export function lienPayoffAndSavings(lien) {
  const status = String(lien?.status || '').toUpperCase();
  if (NOT_OWED_LIEN_STATUSES.has(status)) return { payoff: 0, savings: 0 };
  const isPaid = status.startsWith('PAID');
  const payoffCents = resolveApprovedLienCents(isPaid ? { ...lien, status: undefined } : lien);
  const originalCents = toCents(lien?.assertedAmount ?? lien?.originalAmount);
  return { payoff: centsToDollars(payoffCents), savings: centsToDollars(Math.max(0, originalCents - payoffCents)) };
}

/**
 * Filter and resolve an itemized expense line to its eligible payable cent amount.
 * Excludes drafts, unposted expenses, voided expenses, and duplicate entries.
 */
export function resolveEligibleExpenseCents(expense) {
  if (!expense) return 0;
  
  // Status check if present
  if (expense.status) {
    const s = String(expense.status).toUpperCase();
    if (INELIGIBLE_EXPENSE_STATUSES.has(s)) {
      return 0;
    }
  }

  const amt = expense.amount !== undefined ? expense.amount : expense;
  return toCents(amt);
}

/**
 * Filter and resolve a lien line to its approved negotiated payoff cent amount.
 * Uses approved negotiated payoff amount rather than original balance.
 * Excludes unapproved/rejected liens.
 */
export function resolveApprovedLienCents(lien) {
  if (!lien) return 0;

  // Status check: if status is explicitly specified, exclude unapproved/rejected/voided/disputed/waived
  if (lien.status) {
    const s = String(lien.status).toUpperCase();
    if (s === 'WAIVED' || s === 'REJECTED' || s === 'DISPUTED' || s === 'VOID' || s === 'UNAPPROVED' || s === 'EXCLUDED') {
      return 0;
    }
    // Negotiated down to nothing: only when neither amount is set above zero (same as the backend).
    if (
      (s === 'NEGOTIATED' || s === 'SETTLED') &&
      (lien.finalPayoffAmount ?? lien.negotiatedAmount) != null &&
      !(Number(lien.finalPayoffAmount) > 0) &&
      !(Number(lien.negotiatedAmount) > 0)
    ) {
      return 0;
    }
  }

  // Deduct approved negotiated payoff amount rather than original balance
  if (lien.negotiatedAmount !== undefined && lien.negotiatedAmount !== null && Number(lien.negotiatedAmount) > 0) {
    return toCents(lien.negotiatedAmount);
  }
  if (lien.finalPayoffAmount !== undefined && lien.finalPayoffAmount !== null && Number(lien.finalPayoffAmount) > 0) {
    return toCents(lien.finalPayoffAmount);
  }
  if (lien.amount !== undefined && lien.amount !== null) {
    return toCents(lien.amount);
  }
  if (lien.verifiedAmount !== undefined && lien.verifiedAmount !== null && Number(lien.verifiedAmount) > 0) {
    return toCents(lien.verifiedAmount);
  }
  if (lien.originalAmount !== undefined && lien.originalAmount !== null) {
    return toCents(lien.originalAmount);
  }
  if (lien.assertedAmount !== undefined && lien.assertedAmount !== null) {
    return toCents(lien.assertedAmount);
  }
  if (typeof lien === 'number' || typeof lien === 'string') {
    return toCents(lien);
  }

  return 0;
}

/**
 * Calculates contingency attorney fee, deduction totals, and net client proceeds
 * with exact integer-cent precision.
 *
 * Formula:
 * Client Net = Gross Recovery - Attorney Fee - Approved Lien Payoffs - Eligible Posted Expenses
 *
 * @param {Object} params
 * @param {number|string} [params.grossRecovery=0]
 * @param {number|string} [params.feeRate=33.33] - Signed or custom fee percentage (e.g., 30, 33.33, 40)
 * @param {string} [params.feeRateOption='standard'] - 'standard' or 'exact' (for 1/3 exact)
 * @param {Array} [params.caseExpenses=[]] - Eligible posted case expenses
 * @param {Array} [params.medicalLiens=[]] - Approved medical and subrogation liens
 * @param {Array} [params.otherDeductions=[]] - Other client advances or authorized deductions
 */
export function calculateSettlement({
  grossRecovery = 0,
  feeRate = 33.33,
  feeRateOption = 'standard',
  caseExpenses = [],
  medicalLiens = [],
  clientAdvances = [],
  otherDeductions = [],
}) {
  const grossCents = Math.max(0, toCents(grossRecovery));
  const numericRate = Number(feeRate);
  const safeRate = Number.isFinite(numericRate) ? Math.max(0, numericRate) : 0;

  // Attorney fee calculation
  const feeCents =
    feeRateOption === 'exact'
      ? Math.round(grossCents / 3)
      : Math.round((grossCents * safeRate) / 100);

  // Exactly-once deduction deduplication using set of IDs / keys if present
  const seenExpenseIds = new Set();
  const expensesCents = (caseExpenses || []).reduce((sum, item) => {
    if (item && item.id) {
      if (seenExpenseIds.has(item.id)) return sum;
      seenExpenseIds.add(item.id);
    }
    return sum + resolveEligibleExpenseCents(item);
  }, 0);

  const seenLienIds = new Set();
  const liensCents = (medicalLiens || []).reduce((sum, item) => {
    if (item && item.id) {
      if (seenLienIds.has(item.id)) return sum;
      seenLienIds.add(item.id);
    }
    return sum + resolveApprovedLienCents(item);
  }, 0);

  const seenAdvanceIds = new Set();
  const advancesCents = Array.isArray(clientAdvances)
    ? clientAdvances.reduce((sum, item) => {
        if (item && item.id) {
          if (seenAdvanceIds.has(item.id)) return sum;
          seenAdvanceIds.add(item.id);
        }
        return sum + toCents(item?.amount ?? item);
      }, 0)
    : toCents(clientAdvances);

  const seenOtherIds = new Set();
  const otherCents = (otherDeductions || []).reduce((sum, item) => {
    if (item && item.id) {
      if (seenOtherIds.has(item.id)) return sum;
      seenOtherIds.add(item.id);
    }
    return sum + toCents(item?.amount ?? item);
  }, 0);

  const totalNonFeeDeductionsCents = expensesCents + liensCents + advancesCents + otherCents;
  const totalDeductionsCents = feeCents + totalNonFeeDeductionsCents;
  const netClientCents = Math.max(0, grossCents - totalDeductionsCents);

  return {
    numericGross: centsToDollars(grossCents),
    contingencyFeePercentage: safeRate,
    contingencyFeeAmount: centsToDollars(feeCents),
    totalCaseExpenses: centsToDollars(expensesCents),
    totalMedicalLiens: centsToDollars(liensCents),
    totalClientAdvances: centsToDollars(advancesCents),
    totalOtherDeductions: centsToDollars(otherCents),
    totalNonFeeDeductions: centsToDollars(totalNonFeeDeductionsCents),
    totalDeductions: centsToDollars(totalDeductionsCents),
    netClientProceeds: centsToDollars(netClientCents),
    feeRateDisplay: formatFeeRateDisplay(safeRate, feeRateOption),
    feePercentageForStorage: feeRateOption === 'exact' ? 33.33 : safeRate,
    feeBasis: feeRateOption === 'exact' ? 'EXACT_ONE_THIRD' : 'PERCENTAGE',
  };
}
