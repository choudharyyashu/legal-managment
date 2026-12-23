import { z } from 'zod';

export const liveReconciliationQuerySchema = z.object({
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationMonth must be YYYY-MM format'),
  bankStatementBalance: z.coerce.number().nonnegative().default(0),
  depositsInTransit: z.coerce.number().nonnegative().default(0),
  outstandingChecks: z.coerce.number().nonnegative().default(0),
});

export const submitReconciliationSchema = z.object({
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationMonth must be YYYY-MM format'),
  bankStatementBalance: z.number().nonnegative(),
  depositsInTransit: z.number().nonnegative().default(0),
  outstandingChecks: z.number().nonnegative().default(0),
  auditCertificatePdfUrl: z.string().url().optional(),
  correctionReason: z.string().trim().min(10).max(500).optional(),
});

export type SubmitReconciliationInput = z.infer<typeof submitReconciliationSchema>;
export type LiveReconciliationQuery = z.infer<typeof liveReconciliationQuerySchema>;

export const clearanceQuerySchema = z.object({
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationMonth must be YYYY-MM format'),
});

export const setClearanceSchema = z.object({
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationMonth must be YYYY-MM format'),
  transactionId: z.string().min(1).max(60),
  cleared: z.boolean(),
});

export const operatingReconciliationQuerySchema = z.object({
  reconciliationPeriod: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationPeriod must be YYYY-MM format'),
  statementEndingBalance: z.coerce.number().optional().nullable(),
  statementOpeningBalance: z.coerce.number().optional().nullable(),
  bookAdjustments: z.coerce.number().optional().default(0),
});

export const saveOperatingDraftSchema = z.object({
  reconciliationPeriod: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationPeriod must be YYYY-MM format'),
  statementOpeningBalance: z.number().optional().nullable(),
  statementEndingBalance: z.number().optional().nullable(),
  bookAdjustments: z.number().optional().default(0),
  clearedItemIds: z.array(z.string()).default([]),
});

export const finalizeOperatingSchema = z.object({
  reconciliationPeriod: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationPeriod must be YYYY-MM format'),
  statementOpeningBalance: z.number(),
  statementEndingBalance: z.number(),
  clearedItemIds: z.array(z.string()).default([]),
  certificationNotes: z.string().max(1000).optional(),
});

export const importBankStatementSchema = z.object({
  accountScope: z.enum(['TRUST', 'OPERATING']),
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/, 'reconciliationMonth must be YYYY-MM format'),
  fileName: z.string().trim().min(1).max(255),
  csvText: z.string().trim().min(5, 'CSV statement content is required').max(2_000_000),
  trustBankAccountId: z.string().uuid().optional().nullable(),
});

export const statementImportsQuerySchema = z.object({
  accountScope: z.enum(['TRUST', 'OPERATING']).optional(),
  reconciliationMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

export type ImportBankStatementInput = z.infer<typeof importBankStatementSchema>;
export type OperatingReconciliationQuery = z.infer<typeof operatingReconciliationQuerySchema>;
export type SaveOperatingDraftInput = z.infer<typeof saveOperatingDraftSchema>;
export type FinalizeOperatingInput = z.infer<typeof finalizeOperatingSchema>;


