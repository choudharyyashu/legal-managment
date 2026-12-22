import { z } from 'zod';

export const createTrustDepositSchema = z.object({
  matterId: z.string().uuid(),
  amount: z.number().positive('Deposit amount must be greater than zero'),
  sourceReference: z.string().min(2).max(100),
  purpose: z.string().min(3),
  confirmDuplicate: z.boolean().optional(),
});

export const createTrustDisbursementSchema = z.object({
  matterId: z.string().uuid(),
  amount: z.number().positive('Disbursement amount must be greater than zero'),
  sourceReference: z.string().min(2).max(100),
  purpose: z.string().min(3),
  destinationAccount: z.string().optional(),
  confirmDuplicate: z.boolean().optional(),
  confirmNotInvoiced: z.boolean().optional(),
});

export const reverseTrustTransactionSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this transaction is being reversed (at least 10 characters)').max(500),
});

export const trustLedgerQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
  clientId: z.string().optional(),
  matterId: z.string().optional(),
});

export type CreateTrustDepositInput = z.infer<typeof createTrustDepositSchema>;
export type ReverseTrustTransactionInput = z.infer<typeof reverseTrustTransactionSchema>;
export type CreateTrustDisbursementInput = z.infer<typeof createTrustDisbursementSchema>;

