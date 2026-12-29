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

export interface ArAgingResponse {
  current: number; // 0-30 days
  days31to60: number;
  days61to90: number;
  daysOver90: number;
  totalOutstanding: number;
}

