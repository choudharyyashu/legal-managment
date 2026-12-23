import { z } from 'zod';

export const createTrustDepositSchema = z.object({
  matterId: z.string().uuid(),
  amount: z.number().positive('Deposit amount must be greater than zero'),
  sourceReference: z.string().min(2).max(100),
  purpose: z.string().min(3),
  clearanceStatus: z.enum(['CLEARED', 'PENDING']).optional(),
  availableAt: z.string().optional(),
  trustBankAccountId: z.string().uuid().optional().nullable(),
  confirmDuplicate: z.boolean().optional(),
});

export const createTrustDisbursementSchema = z.object({
  matterId: z.string().uuid(),
  amount: z.number().positive('Disbursement amount must be greater than zero'),
  sourceReference: z.string().min(2).max(100),
  purpose: z.string().min(3),
  destinationAccount: z.string().optional(),
  trustBankAccountId: z.string().uuid().optional().nullable(),
  confirmDuplicate: z.boolean().optional(),
  confirmNotInvoiced: z.boolean().optional(),
});

export const createTrustTransferSchema = z.object({
  fromMatterId: z.string().uuid(),
  toMatterId: z.string().uuid(),
  amount: z.number().positive('Transfer amount must be greater than zero'),
  sourceReference: z.string().trim().min(2).max(100),
  purpose: z.string().trim().min(10, 'Say why the money is being moved (at least 10 characters)').max(1000),
  confirmDuplicate: z.boolean().optional(),
});

export const trustApprovalPolicySchema = z.object({
  required: z.boolean(),
  /** Payments below this amount need no second person. 0 means every payment does. */
  minAmount: z.number().min(0).max(1e9).default(0),
});

export const createTrustRequestSchema = z.discriminatedUnion('requestType', [
  createTrustDisbursementSchema.extend({ requestType: z.literal('DISBURSEMENT') }),
  createTrustTransferSchema.extend({ requestType: z.literal('TRANSFER') }),
  z.object({
    requestType: z.literal('INVOICE_PAYMENT'),
    invoiceId: z.string().uuid(),
    amount: z.number().positive('Payment amount must be greater than zero'),
    sourceReference: z.string().trim().max(100).optional(),
  }),
]);

export const approveTrustRequestSchema = z.object({ note: z.string().trim().max(500).optional() });
export const rejectTrustRequestSchema = z.object({
  note: z.string().trim().min(5, 'Say why this payment is refused').max(500),
});

export const reverseTrustTransactionSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this transaction is being reversed (at least 10 characters)').max(500),
});

export const trustLedgerQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
  clientId: z.string().optional(),
  matterId: z.string().optional(),
  trustBankAccountId: z.string().optional(),
});

export const returnTrustTransactionSchema = z.object({
  reason: z.string().trim().min(5, 'Provide the returned/NSF bank reason (at least 5 characters)').max(255),
});

export const createTrustBankAccountSchema = z.object({
  accountName: z.string().trim().min(2).max(150),
  bankName: z.string().trim().min(2).max(150),
  accountNumberLast4: z.string().trim().min(4).max(10),
  routingLast4: z.string().trim().max(10).optional().nullable(),
  glAccountNumber: z.coerce.number().int().positive().default(1020),
  isPrimary: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateTrustBankAccountSchema = createTrustBankAccountSchema.partial();

export type CreateTrustTransferInput = z.infer<typeof createTrustTransferSchema>;
export type CreateTrustRequestInput = z.infer<typeof createTrustRequestSchema>;
export type TrustApprovalPolicyInput = z.infer<typeof trustApprovalPolicySchema>;
export type CreateTrustDepositInput = z.infer<typeof createTrustDepositSchema>;
export type ReverseTrustTransactionInput = z.infer<typeof reverseTrustTransactionSchema>;
export type ReturnTrustTransactionInput = z.infer<typeof returnTrustTransactionSchema>;
export type CreateTrustBankAccountInput = z.infer<typeof createTrustBankAccountSchema>;
export type UpdateTrustBankAccountInput = z.infer<typeof updateTrustBankAccountSchema>;
export type CreateTrustDisbursementInput = z.infer<typeof createTrustDisbursementSchema>;

