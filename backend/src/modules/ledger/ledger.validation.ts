import { z } from 'zod';

export const ledgerEntryInputSchema = z.object({
  accountNumber: z.number().int().positive(),
  debit: z.number().nonnegative().default(0),
  credit: z.number().nonnegative().default(0),
  matterId: z.string().uuid().optional(),
}).refine(data => data.debit > 0 || data.credit > 0, {
  message: 'Each entry must have either a debit or credit greater than zero',
});

export const createJournalSchema = z.object({
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'transactionDate must be YYYY-MM-DD'),
  memo: z.string().min(3).max(500),
  entries: z.array(ledgerEntryInputSchema).min(2, 'A journal must contain at least two entries'),
  trustAdjustmentReason: z.string().trim().min(10).max(500).optional(),
}).refine(data => {
  const totalDebit = data.entries.reduce((sum, e) => sum + (e.debit || 0), 0);
  const totalCredit = data.entries.reduce((sum, e) => sum + (e.credit || 0), 0);
  return Math.abs(totalDebit - totalCredit) < 0.001;
}, {
  message: 'Unbalanced journal entry: Total debits must strictly equal total credits.',
  path: ['entries'],
});

export type CreateJournalInput = z.infer<typeof createJournalSchema>;

export const createAccountSchema = z.object({
  accountNumber: z.number().int().positive(),
  accountName: z.string().min(2).max(100),
  accountType: z.enum(['Asset', 'Liability', 'Equity', 'Revenue', 'Expense']),
  isActive: z.boolean().default(true),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const journalQuerySchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD').optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD').optional(),
  accountNumber: z.coerce.number().int().positive().optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50).optional(),
});

export type JournalQueryInput = z.infer<typeof journalQuerySchema>;
export type JournalQuerySchemaInput = JournalQueryInput;

export const chartOfAccountQuerySchema = z.object({
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'asOfDate must be YYYY-MM-DD').optional(),
});

const day = (name: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${name} must be YYYY-MM-DD`)
    .refine((v) => {
      const d = new Date(`${v}T00:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, `${name} is not a calendar day`);

export const periodQuerySchema = z
  .object({ from: day('from'), to: day('to') })
  .refine((q) => q.from <= q.to, { message: 'The first day must not be after the last day.', path: ['to'] });

export const asOfQuerySchema = z.object({ asOfDate: day('asOfDate').optional() });

export type ChartOfAccountQueryInput = z.infer<typeof chartOfAccountQuerySchema>;


