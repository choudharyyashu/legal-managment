import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { screenedMatterConditions } from '../../middleware/matterAccess.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { numberedWrite } from '../../utils/numbered-write.js';
import { CreateExpenseInput, UpdateExpenseInput } from './expense.validation.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { firmDay } from '../../utils/firm-time.js';
import { ExpenseResponse, ExpenseListQuery } from './expense.types.js';

const EXPENSE_JOURNAL_SOURCE = 'MATTER_EXPENSE';
const OPERATING_EXPENSES = 5000;
const OPERATING_CASH = 1010;
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

export class ExpenseService {
  /**
   * Books a cost the firm paid (or, when negative, takes it back). When a settlement repays the cost, 5000 is
   * credited; without this posting the account would show money coming back that never went out.
   */
  private static async postCost(
    tx: any,
    exp: { id: string; expenseCode: string; category: string; matterId: string; date: Date },
    amount: number,
    userId: string,
    note?: string
  ): Promise<void> {
    if (amount === 0) return;
    const today = firmDay();
    let transactionDate = exp.date.toISOString().slice(0, 10);
    if (note || transactionDate > today) transactionDate = today;
    else {
      try {
        await LedgerService.assertPeriodOpen(transactionDate, [OPERATING_CASH], tx);
      } catch (err: any) {
        if (err?.code !== 'ACCOUNTING_PERIOD_CLOSED') throw err;
        transactionDate = today; // a receipt entered after its month was closed
      }
    }
    const value = Math.abs(amount);
    const [debitAccount, creditAccount] = amount > 0 ? [OPERATING_EXPENSES, OPERATING_CASH] : [OPERATING_CASH, OPERATING_EXPENSES];
    await LedgerService.executePostJournal(
      {
        transactionDate,
        memo: `Matter expense ${exp.expenseCode} - ${exp.category}${note ? ` (${note})` : ''}`,
        entries: [
          { accountNumber: debitAccount, debit: value, credit: 0, matterId: exp.matterId },
          { accountNumber: creditAccount, debit: 0, credit: value, matterId: exp.matterId },
        ],
      },
      { userId },
      tx,
      note ? undefined : { sourceType: EXPENSE_JOURNAL_SOURCE, sourceId: exp.id }
    );
  }

  /** Locks the expense and reads it again. Expenses recorded before costs were posted have no journal to correct. */
  private static async lockForChange(tx: any, id: string, lockedMessage: string) {
    await tx.$queryRaw`SELECT id FROM expenses WHERE id = ${id} FOR UPDATE`;
    const expense = await tx.expense.findUnique({ where: { id } });
    if (!expense) throw AppError.notFound(`Expense '${id}' not found.`, 'EXPENSE_NOT_FOUND');
    if (expense.status === 'Billed' || expense.status === 'Reimbursed') throw AppError.badRequest(lockedMessage, 'EXPENSE_LOCKED');
    const journal = await tx.generalLedgerJournal.findFirst({
      where: { sourceType: EXPENSE_JOURNAL_SOURCE, sourceId: id },
      select: { id: true },
    });
    return { expense, isPosted: Boolean(journal) };
  }

  private static async generateExpenseCode(): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    let attempts = 0;
    while (attempts < 10) {
      attempts++;
      const count = await prisma.expense.count();
      const sequence = String(count + attempts).padStart(4, '0');
      const candidate = `EXP-${year}-${sequence}`;
      const existing = await prisma.expense.findUnique({ where: { expenseCode: candidate } });
      if (!existing) return candidate;
    }
    return `EXP-${year}-${Date.now().toString().slice(-4)}`;
  }

  private static formatResponse(exp: any): ExpenseResponse {
    return {
      id: exp.id,
      expenseCode: exp.expenseCode,
      matterId: exp.matterId,
      matterNumber: exp.matter?.matterNumber || null,
      matterTitle: exp.matter?.title || null,
      incurredByUserId: exp.incurredByUserId,
      incurredByName: exp.incurredByUser?.name || null,
      date: exp.date.toISOString().split('T')[0],
      category: exp.category,
      amount: Number(exp.amount),
      vendorName: exp.vendorName || null,
      receiptDocumentId: exp.receiptDocumentId || null,
      isBillable: exp.isBillable,
      status: exp.status,
      createdAt: exp.createdAt.toISOString(),
    };
  }

  static async getExpenses(query: ExpenseListQuery, currentUser: AuthenticatedUser): Promise<{ expenses: ExpenseResponse[]; pagination: any }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const skip = (page - 1) * limit;

    const where: any = { AND: await screenedMatterConditions(currentUser) };
    if (query.matterId) where.matterId = query.matterId;
    if (query.incurredByUserId) where.incurredByUserId = query.incurredByUserId;
    if (query.status) where.status = query.status;
    if (query.category) where.category = query.category;

    const [total, records] = await Promise.all([
      prisma.expense.count({ where }),
      prisma.expense.findMany({
        where,
        skip,
        take: limit,
        orderBy: { date: 'desc' },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          incurredByUser: { select: { id: true, name: true } },
        },
      }),
    ]);

    return {
      expenses: records.map(this.formatResponse),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getExpenseById(id: string): Promise<ExpenseResponse> {
    const exp = await prisma.expense.findUnique({
      where: { id },
      include: {
        matter: { select: { id: true, matterNumber: true, title: true } },
        incurredByUser: { select: { id: true, name: true } },
      },
    });

    if (!exp) {
      throw AppError.notFound(`Expense '${id}' not found.`, 'EXPENSE_NOT_FOUND');
    }
    return this.formatResponse(exp);
  }

  /** The same cost entered twice would be charged to the client twice. Only a person knows if it is the same one. */
  private static async refuseDuplicate(tx: Prisma.TransactionClient, matterId: string, input: CreateExpenseInput) {
    const same = await tx.expense.findFirst({
      where: { matterId, date: new Date(input.date), amount: input.amount, category: input.category, vendorName: input.vendorName ?? null },
      select: { expenseCode: true },
    });
    if (!same) return;
    throw new AppError(
      `The same expense is already recorded on this matter as ${same.expenseCode}: same date, category, vendor and amount.`,
      409,
      'DUPLICATE_EXPENSE',
      { expenseCode: same.expenseCode }
    );
  }

  static async createExpense(
    input: CreateExpenseInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ExpenseResponse> {
    const matter = await prisma.matter.findFirst({
      where: {
        OR: [
          { id: input.matterId },
          { matterNumber: input.matterId },
        ],
      },
    });
    if (!matter) throw AppError.badRequest('Referenced matter not found.', 'MATTER_NOT_FOUND');


    const created = await numberedWrite('expense', async () => {
      const expenseCode = await this.generateExpenseCode();
      return prisma.$transaction(async (tx) => {
        if (!input.confirmDuplicate) await this.refuseDuplicate(tx, matter.id, input);
        const expense = await tx.expense.create({
          data: {
            expenseCode,
            matterId: matter.id,
            incurredByUserId: context.userId,
            date: new Date(input.date),
            category: input.category,
            amount: input.amount,
            vendorName: input.vendorName,
            receiptDocumentId: input.receiptDocumentId,
            isBillable: input.isBillable,
            status: 'Unbilled',
          },
          include: {
            matter: { select: { id: true, matterNumber: true, title: true } },
            incurredByUser: { select: { id: true, name: true } },
          },
        });
        await this.postCost(tx, expense, Number(expense.amount), context.userId);
        return expense;
      }, TX_OPTIONS);
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'EXPENSE_CREATED',
      resourceType: 'BILLING',
      resourceId: created.id,
      details: { expenseCode: created.expenseCode, amount: input.amount, matterNumber: matter.matterNumber },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(created);
  }

  static async updateExpense(
    id: string,
    input: UpdateExpenseInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ExpenseResponse> {
    const existing = await this.getExpenseById(id);

    if (existing.status === 'Billed' || existing.status === 'Reimbursed') {
      throw AppError.badRequest('Billed expenses cannot be modified.', 'EXPENSE_LOCKED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const { expense: before, isPosted } = await this.lockForChange(tx, existing.id, 'Billed expenses cannot be modified.');
      const saved = await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...input,
          date: input.date ? new Date(input.date) : undefined,
        },
        include: {
          matter: { select: { id: true, matterNumber: true, title: true } },
          incurredByUser: { select: { id: true, name: true } },
        },
      });
      if (isPosted) {
        const change = saved.amount.minus(before.amount).toNumber();
        await this.postCost(tx, saved, change, context.userId, 'amount corrected');
      }
      return saved;
    }, TX_OPTIONS);

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'EXPENSE_UPDATED',
      resourceType: 'BILLING',
      resourceId: updated.id,
      details: { expenseCode: updated.expenseCode, amount: updated.amount },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(updated);
  }

  static async deleteExpense(
    id: string,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    const existing = await this.getExpenseById(id);

    if (existing.status === 'Billed' || existing.status === 'Reimbursed') {
      throw AppError.badRequest('Billed expenses cannot be deleted.', 'EXPENSE_LOCKED');
    }

    await prisma.$transaction(async (tx) => {
      const { expense, isPosted } = await this.lockForChange(tx, existing.id, 'Billed expenses cannot be deleted.');
      if (isPosted) await this.postCost(tx, expense, -Number(expense.amount), context.userId, 'expense deleted');
      await tx.expense.delete({ where: { id: expense.id } });
    }, TX_OPTIONS);

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'EXPENSE_DELETED',
      resourceType: 'BILLING',
      resourceId: existing.id,
      details: { expenseCode: existing.expenseCode },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
  }
}

