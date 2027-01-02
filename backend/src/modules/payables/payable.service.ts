import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import { firmDate, firmDay } from '../../utils/firm-time.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { BillQuery, CreateBillInput, PayBillInput } from './payable.validation.js';

const ACCOUNTS_PAYABLE = 2000;
const OPERATING_CASH = 1010;
const UNPAID = ['Open', 'Partially Paid'];
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

export interface ActionContext {
  userId: string;
  userRole: string;
  ipAddress?: string;
  userAgent?: string;
}

const include = {
  expenseAccount: { select: { accountName: true } },
  createdByUser: { select: { name: true } },
  payments: { orderBy: { createdAt: 'asc' }, include: { recordedByUser: { select: { name: true } } } },
} satisfies Prisma.VendorBillInclude;

type Bill = Prisma.VendorBillGetPayload<{ include: typeof include }>;

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * What the firm owes its suppliers. A bill is a cost from its date (debit expense, credit 2000); a payment takes the
 * debt away (debit 2000, credit 1010). Recording a payment here sends no money.
 */
export class PayableService {
  private static format(b: Bill) {
    const balance = b.status === 'Void' ? new Prisma.Decimal(0) : b.amount.minus(b.paidAmount);
    return {
      id: b.id,
      billCode: b.billCode,
      vendorName: b.vendorName,
      billNumber: b.billNumber,
      billDate: dayOf(b.billDate),
      dueDate: dayOf(b.dueDate),
      expenseAccountNumber: b.expenseAccountNumber,
      expenseAccountName: b.expenseAccount.accountName,
      description: b.description,
      amount: b.amount.toNumber(),
      paidAmount: b.paidAmount.toNumber(),
      balanceDue: balance.toNumber(),
      status: b.status,
      isOverdue: UNPAID.includes(b.status) && dayOf(b.dueDate) < firmDay(),
      createdByName: b.createdByUser.name,
      payments: b.payments.map((p) => ({
        id: p.id,
        amount: p.amount.toNumber(),
        paymentDate: dayOf(p.paymentDate),
        paymentMethod: p.paymentMethod,
        reference: p.reference,
        recordedByName: p.recordedByUser.name,
        isVoided: Boolean(p.voidedAt),
        voidReason: p.voidReason,
      })),
    };
  }

  private static audit(action: string, billId: string, details: Record<string, unknown>, context: ActionContext) {
    return createAuditLog({ ...context, action, resourceType: 'ACCOUNTING', resourceId: billId, details });
  }

  /** Locks the bill, so two payments at the same moment cannot pay it twice. */
  private static async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM vendor_bills WHERE id = ${id} FOR UPDATE`;
    const bill = await tx.vendorBill.findUnique({ where: { id } });
    if (!bill) throw AppError.notFound('This bill was not found.', 'BILL_NOT_FOUND');
    return bill;
  }

  private static post(
    tx: Prisma.TransactionClient,
    debitAccount: number,
    creditAccount: number,
    amount: Prisma.Decimal,
    transactionDate: string,
    memo: string,
    source: { sourceType: string; sourceId: string },
    userId: string
  ) {
    const value = amount.toNumber();
    return LedgerService.executePostJournal(
      {
        transactionDate,
        memo,
        entries: [
          { accountNumber: debitAccount, debit: value, credit: 0 },
          { accountNumber: creditAccount, debit: 0, credit: value },
        ],
      },
      { userId },
      tx,
      source
    );
  }

  static async list(query: BillQuery) {
    const where: Prisma.VendorBillWhereInput = {};
    if (query.status) where.status = query.status === 'unpaid' ? { in: UNPAID } : query.status;
    if (query.search) {
      where.OR = [
        { vendorName: { contains: query.search } },
        { billNumber: { contains: query.search } },
        { billCode: { contains: query.search } },
      ];
    }
    const [total, bills] = await Promise.all([
      prisma.vendorBill.count({ where }),
      prisma.vendorBill.findMany({
        where,
        include,
        orderBy: [{ dueDate: 'asc' }, { billCode: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      bills: bills.map((b) => this.format(b)),
      pagination: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 },
    };
  }

  /** Unpaid bills by how late they are today, next to what account 2000 says the firm owes. */
  static async aging() {
    const [bills, ledger] = await Promise.all([
      prisma.vendorBill.findMany({
        where: { status: { in: UNPAID } },
        select: { amount: true, paidAmount: true, dueDate: true },
      }),
      prisma.generalLedgerEntry.aggregate({
        where: { accountNumber: ACCOUNTS_PAYABLE },
        _sum: { debit: true, credit: true },
      }),
    ]);
    const zero = new Prisma.Decimal(0);
    const buckets = { notDue: zero, days1to30: zero, days31to60: zero, days61to90: zero, daysOver90: zero };
    let total = zero;
    const today = firmDate().getTime();
    for (const b of bills) {
      const balance = b.amount.minus(b.paidAmount);
      const late = Math.round((today - b.dueDate.getTime()) / 86_400_000);
      const key = late <= 0 ? 'notDue' : late <= 30 ? 'days1to30' : late <= 60 ? 'days31to60' : late <= 90 ? 'days61to90' : 'daysOver90';
      buckets[key] = buckets[key].plus(balance);
      total = total.plus(balance);
    }
    const ledgerBalance = new Prisma.Decimal(ledger._sum.credit ?? 0).minus(ledger._sum.debit ?? 0);
    return {
      asOfDate: firmDay(),
      notDue: buckets.notDue.toNumber(),
      days1to30: buckets.days1to30.toNumber(),
      days31to60: buckets.days31to60.toNumber(),
      days61to90: buckets.days61to90.toNumber(),
      daysOver90: buckets.daysOver90.toNumber(),
      total: total.toNumber(),
      ledgerBalance: ledgerBalance.toNumber(),
      difference: ledgerBalance.minus(total).toNumber(),
    };
  }

  static async create(input: CreateBillInput, context: ActionContext) {
    if (input.billDate > firmDay()) {
      throw AppError.badRequest('The bill date is in the future. Enter the date printed on the bill.', 'BILL_DATE_IN_FUTURE');
    }
    const account = await prisma.chartOfAccount.findUnique({ where: { accountNumber: input.expenseAccountNumber } });
    if (!account || account.accountType !== 'Expense' || !account.isActive) {
      throw AppError.badRequest('Choose an active expense account for this bill.', 'EXPENSE_ACCOUNT_REQUIRED');
    }

    const created = await numberedWrite('vendor-bill', () =>
      prisma.$transaction(async (tx) => {
        const same = await tx.vendorBill.findFirst({
          where: { vendorName: input.vendorName, billNumber: input.billNumber, status: { not: 'Void' } },
          select: { billCode: true },
        });
        if (same) {
          throw AppError.conflict(`Bill ${input.billNumber} from ${input.vendorName} is already entered as ${same.billCode}.`, 'DUPLICATE_BILL');
        }
        const prefix = `BILL-${firmDay().slice(2, 4)}-`;
        const last = await tx.vendorBill.findFirst({
          where: { billCode: { startsWith: prefix } },
          orderBy: { billCode: 'desc' },
          select: { billCode: true },
        });
        const next = (last ? Number(last.billCode.slice(prefix.length)) : 0) + 1;
        const bill = await tx.vendorBill.create({
          data: {
            billCode: `${prefix}${String(next).padStart(5, '0')}`,
            vendorName: input.vendorName,
            billNumber: input.billNumber,
            billDate: new Date(input.billDate),
            dueDate: new Date(input.dueDate),
            expenseAccountNumber: input.expenseAccountNumber,
            description: input.description || null,
            amount: input.amount,
            createdByUserId: context.userId,
          },
          include,
        });
        await this.post(
          tx, bill.expenseAccountNumber, ACCOUNTS_PAYABLE, bill.amount, input.billDate,
          `Vendor bill ${bill.billCode} - ${bill.vendorName} (${bill.billNumber})`,
          { sourceType: 'VENDOR_BILL', sourceId: bill.id }, context.userId
        );
        return bill;
      }, TX_OPTIONS)
    );
    await this.audit('VENDOR_BILL_CREATED', created.id, { billCode: created.billCode, vendorName: created.vendorName, amount: input.amount }, context);
    return this.format(created);
  }

  static async recordPayment(id: string, input: PayBillInput, context: ActionContext) {
    if (input.paymentDate > firmDay()) {
      throw AppError.badRequest('The payment date is in the future. Record the payment on the day it is made.', 'PAYMENT_DATE_IN_FUTURE');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const bill = await this.lock(tx, id);
      if (!UNPAID.includes(bill.status)) {
        throw AppError.badRequest(`Bill ${bill.billCode} is ${bill.status.toLowerCase()}, so no payment can be recorded.`, 'BILL_NOT_PAYABLE');
      }
      if (input.paymentDate < dayOf(bill.billDate)) {
        throw AppError.badRequest('The payment date is before the bill date.', 'PAYMENT_BEFORE_BILL');
      }
      const amount = new Prisma.Decimal(input.amount);
      const balance = bill.amount.minus(bill.paidAmount);
      if (amount.greaterThan(balance)) {
        throw AppError.badRequest(`The payment is more than the $${balance.toFixed(2)} still owed.`, 'PAYMENT_EXCEEDS_BALANCE');
      }
      const payment = await tx.vendorBillPayment.create({
        data: {
          vendorBillId: bill.id,
          amount,
          paymentDate: new Date(input.paymentDate),
          paymentMethod: input.paymentMethod,
          reference: input.reference || null,
          recordedByUserId: context.userId,
        },
      });
      await this.post(
        tx, ACCOUNTS_PAYABLE, OPERATING_CASH, amount, input.paymentDate,
        `Payment of ${bill.billCode} - ${bill.vendorName} (${input.paymentMethod}${input.reference ? ` ${input.reference}` : ''})`,
        { sourceType: 'VENDOR_BILL_PAYMENT', sourceId: payment.id }, context.userId
      );
      const paidAmount = bill.paidAmount.plus(amount);
      return tx.vendorBill.update({
        where: { id: bill.id },
        data: { paidAmount, status: paidAmount.equals(bill.amount) ? 'Paid' : 'Partially Paid' },
        include,
      });
    }, TX_OPTIONS);
    await this.audit('VENDOR_BILL_PAYMENT_RECORDED', id, { billCode: updated.billCode, amount: input.amount, method: input.paymentMethod }, context);
    return this.format(updated);
  }

  /** Takes back a payment that was recorded by mistake or did not go through. Booked today; the first entry stays. */
  static async voidPayment(id: string, paymentId: string, reason: string, context: ActionContext) {
    const updated = await prisma.$transaction(async (tx) => {
      const bill = await this.lock(tx, id);
      const payment = await tx.vendorBillPayment.findFirst({ where: { id: paymentId, vendorBillId: id } });
      if (!payment) throw AppError.notFound('This payment was not found.', 'BILL_PAYMENT_NOT_FOUND');
      if (payment.voidedAt) throw AppError.badRequest('This payment is already void.', 'BILL_PAYMENT_VOID');
      await tx.vendorBillPayment.update({ where: { id: paymentId }, data: { voidedAt: new Date(), voidReason: reason } });
      await this.post(
        tx, OPERATING_CASH, ACCOUNTS_PAYABLE, payment.amount, firmDay(),
        `Void payment of ${bill.billCode} - ${bill.vendorName} (${reason})`,
        { sourceType: 'VENDOR_BILL_PAYMENT_VOID', sourceId: paymentId }, context.userId
      );
      const paidAmount = bill.paidAmount.minus(payment.amount);
      return tx.vendorBill.update({
        where: { id },
        data: { paidAmount, status: paidAmount.isZero() ? 'Open' : 'Partially Paid' },
        include,
      });
    }, TX_OPTIONS);
    await this.audit('VENDOR_BILL_PAYMENT_VOIDED', id, { billCode: updated.billCode, paymentId, reason }, context);
    return this.format(updated);
  }

  static async voidBill(id: string, reason: string, context: ActionContext) {
    const updated = await prisma.$transaction(async (tx) => {
      const bill = await this.lock(tx, id);
      if (bill.status === 'Void') throw AppError.badRequest('This bill is already void.', 'BILL_VOID');
      if (!bill.paidAmount.isZero()) {
        throw AppError.badRequest('This bill has payments. Void the payments first.', 'BILL_HAS_PAYMENTS');
      }
      await this.post(
        tx, ACCOUNTS_PAYABLE, bill.expenseAccountNumber, bill.amount, firmDay(),
        `Void vendor bill ${bill.billCode} - ${bill.vendorName} (${reason})`,
        { sourceType: 'VENDOR_BILL_VOID', sourceId: id }, context.userId
      );
      return tx.vendorBill.update({ where: { id }, data: { status: 'Void' }, include });
    }, TX_OPTIONS);
    await this.audit('VENDOR_BILL_VOIDED', id, { billCode: updated.billCode, reason }, context);
    return this.format(updated);
  }
}
