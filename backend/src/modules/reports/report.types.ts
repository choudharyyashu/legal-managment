export interface DashboardSummaryResponse {
  clients: {
    total: number;
    active: number;
    prospective: number;
  };
  matters: {
    total: number;
    active: number;
    inDiscovery: number;
    trialPrep: number;
    concluded: number;
  };
  tasks: {
    total: number;
    pending: number;
    completed: number;
  };
  calendar: {
    upcomingCourtAppearancesCount: number;
  };
  /** Null for users without a financial reporting permission. */
  financials: {
    totalInvoiced: number;
    totalCollected: number;
    totalOutstandingAr: number;
    totalTrustBalance: number;
    /** Fees moved from trust to operating without an invoice, such as a settlement's contingency fee. */
    uninvoicedTrustFees: number;
  } | null;
  practiceAreas: Array<{
    name: string;
    code: string;
    mattersCount: number;
  }>;
}

export interface BillingFigures {
  /** Billable hours worked in the period, rejected entries left out. */
  hours: number;
  /** Invoices issued in the period plus fees taken from trust without an invoice. */
  billed: number;
  /** Payments received in the period plus the same trust fees. */
  collected: number;
  /** The part of both figures that came from trust without an invoice. */
  uninvoicedTrustFees: number;
}

export interface BillingSummaryResponse {
  from: string;
  to: string;
  practiceAreas: Array<BillingFigures & { name: string }>;
  totals: BillingFigures;
}

export interface ArAgingResponse {
  current: number; // 0-30 days
  days31to60: number;
  days61to90: number;
  daysOver90: number;
  totalOutstanding: number;
}

