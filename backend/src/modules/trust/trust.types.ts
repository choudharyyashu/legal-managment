export interface TrustTransactionResponse {
  id: string;
  trustSubLedgerId: string;
  trustBankAccountId?: string | null;
  transactionType: string;
  amount: number;
  runningBalance: number;
  clearanceStatus?: string;
  availableAt?: string | null;
  clearedAt?: string | null;
  returnedAt?: string | null;
  returnReason?: string | null;
  sourceReference: string;
  authorizedByUserId: string;
  authorizedByName?: string | null;
  purpose: string;
  createdAt: string;
  matterNumber?: string | null;
  matterTitle?: string | null;
  clientName?: string | null;
}

export interface TrustSubLedgerResponse {
  id: string;
  ledgerCode: string;
  clientId: string;
  clientNumber?: string | null;
  clientName?: string | null;
  matterId: string;
  matterNumber?: string | null;
  matterTitle?: string | null;
  trustBankAccountId?: string | null;
  trustBankAccountName?: string | null;
  balance: number;
  pendingBalance: number;
  availableBalance: number;
  lastAuditDate: string;
  createdAt: string;
  updatedAt: string;
  transactions?: TrustTransactionResponse[];
}

export interface TrustLedgerListQuery {
  page?: number;
  limit?: number;
  clientId?: string;
  matterId?: string;
  trustBankAccountId?: string;
}

export interface TrustTransactionListQuery {
  page?: number;
  limit?: number;
  offset?: number;
  month?: string;
  startDate?: string;
  endDate?: string;
  trustSubLedgerId?: string;
  trustBankAccountId?: string;
  matterId?: string;
  clientId?: string;
}


