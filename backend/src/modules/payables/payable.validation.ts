import { z } from 'zod';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'This is not a calendar day');

const money = z
  .number()
  .positive()
  .max(9_999_999_999)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4, 'Use at most two decimals');

export const createBillSchema = z
  .object({
    vendorName: z.string().trim().min(1).max(255),
    billNumber: z.string().trim().min(1).max(100),
    billDate: day,
    dueDate: day,
    expenseAccountNumber: z.number().int().positive(),
    description: z.string().trim().max(500).optional(),
    amount: money,
  })
  .refine((b) => b.dueDate >= b.billDate, { message: 'The due date must not be before the bill date.', path: ['dueDate'] });

export const payBillSchema = z.object({
  amount: money,
  paymentDate: day,
  paymentMethod: z.enum(['Check', 'ACH', 'Wire', 'Credit Card', 'Cash']),
  reference: z.string().trim().max(100).optional(),
});

export const voidSchema = z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500) });

export const billQuerySchema = z.object({
  status: z.enum(['unpaid', 'Open', 'Partially Paid', 'Paid', 'Void']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type CreateBillInput = z.infer<typeof createBillSchema>;
export type PayBillInput = z.infer<typeof payBillSchema>;
export type BillQuery = z.infer<typeof billQuerySchema>;
