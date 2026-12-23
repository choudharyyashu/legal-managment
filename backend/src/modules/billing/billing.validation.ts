import { z } from 'zod';

export const invoiceLineItemInputSchema = z.object({
  itemType: z.enum(['Time', 'Expense', 'FlatFee', 'Adjustment']),
  timeEntryId: z.string().uuid().optional(),
  expenseId: z.string().uuid().optional(),
  description: z.string().min(2),
  quantity: z.number().positive(),
  unitRate: z.number().nonnegative(),
});

export const createInvoiceSchema = z.object({
  clientId: z.string().uuid(),
  matterId: z.string().uuid(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'issueDate must be YYYY-MM-DD'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dueDate must be YYYY-MM-DD'),
  notes: z.string().max(2000).optional(),
  lineItems: z.array(invoiceLineItemInputSchema).min(1, 'At least one line item is required'),
}).superRefine((data, ctx) => {
  const timeEntryIds = data.lineItems
    .map((li) => li.timeEntryId)
    .filter((id): id is string => Boolean(id));
  const seenTime = new Set<string>();
  for (const tid of timeEntryIds) {
    if (seenTime.has(tid)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate time entry reference detected: Time entry '${tid}' cannot be billed multiple times in the same invoice.`,
        path: ['lineItems'],
      });
      break;
    }
    seenTime.add(tid);
  }

  const expenseIds = data.lineItems
    .map((li) => li.expenseId)
    .filter((id): id is string => Boolean(id));
  const seenExp = new Set<string>();
  for (const eid of expenseIds) {
    if (seenExp.has(eid)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate expense reference detected: Expense '${eid}' cannot be billed multiple times in the same invoice.`,
        path: ['lineItems'],
      });
      break;
    }
    seenExp.add(eid);
  }
});

export const updateInvoiceStatusSchema = z.object({
  status: z.enum(['Draft', 'Issued', 'Partially Paid', 'Paid', 'Void', 'Overdue', 'Cancelled']),
});

export const recordPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  clientId: z.string().uuid().optional(),
  amount: z.number().positive(),
  paymentMethod: z.enum(['Check', 'Credit Card', 'ACH / Wire', 'Trust Transfer', 'Cash']),
  destinationAccount: z.enum([
    'Operating Account (1010)',
    'Trust Account (1020)',
    'Operating Account (1000)',
    'Trust Account (1010)',
  ]).default('Operating Account (1010)'),
  transactionReference: z.string().max(100).optional(),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'receivedDate must be YYYY-MM-DD'),
});

export const allocatePaymentsSchema = z.object({
  clientId: z.string().uuid().optional(),
  paymentMethod: z.enum(['Check', 'Credit Card', 'ACH / Wire', 'Trust Transfer', 'Cash']).default('ACH / Wire'),
  destinationAccount: z.enum([
    'Operating Account (1010)',
    'Trust Account (1020)',
    'Operating Account (1000)',
    'Trust Account (1010)',
  ]).default('Operating Account (1010)'),
  transactionReference: z.string().max(100).optional(),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'receivedDate must be YYYY-MM-DD'),
  allocations: z.array(z.object({
    invoiceId: z.string().uuid(),
    amount: z.number().positive(),
  })).min(1, 'At least one invoice allocation is required'),
}).superRefine((data, ctx) => {
  const seen = new Set<string>();
  for (const alloc of data.allocations) {
    if (seen.has(alloc.invoiceId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate invoice reference '${alloc.invoiceId}' in allocation batch.`,
        path: ['allocations'],
      });
      break;
    }
    seen.add(alloc.invoiceId);
  }
});

export const invoiceQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  clientId: z.string().optional(),
  matterId: z.string().optional(),
  status: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type UpdateInvoiceStatusInput = z.infer<typeof updateInvoiceStatusSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type AllocatePaymentsInput = z.infer<typeof allocatePaymentsSchema>;

