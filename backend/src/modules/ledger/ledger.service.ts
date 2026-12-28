import { prisma } from '../../config/database.js';
import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { createAuditLog } from '../../utils/auditLogger.js';
import { AuthenticatedUser } from '../auth/auth.types.js';
import { assertMatterAccess, getScreenedMatterIds } from '../../middleware/matterAccess.js';
import { CreateJournalInput, CreateAccountInput, ChartOfAccountQueryInput } from './ledger.validation.js';
import { ChartOfAccountResponse, GeneralLedgerJournalResponse, TrialBalanceResponse, JournalQueryInput } from './ledger.types.js';
import { firmDay, firmMonthEnd } from '../../utils/firm-time.js';

/** Trust control accounts: 1020 IOLTA Trust Bank, 2100 Client Trust Liability. */
export const TRUST_CONTROL_ACCOUNTS = [1020, 2100];
const OPERATING_CASH_ACCOUNT = 1010;

export interface JournalSource {
  sourceType: string;
  sourceId: string;
}

export class LedgerService {
  /**
   * Rejects postings dated inside a closed accounting period.
   * Trust accounts: a month is closed once its three-way reconciliation was certified after the month ended.
   * Operating cash: a month is closed once its bank reconciliation was certified.
   */
  static async assertPeriodOpen(transactionDate: string, accountNumbers: number[], tx: any = prisma): Promise<void> {
    const month = transactionDate.slice(0, 7);
    const [year, monthNum] = month.split('-').map(Number);

    if (accountNumbers.some((n) => TRUST_CONTROL_ACCOUNTS.includes(n)) && tx.threeWayReconciliation?.findUnique) {
      const certified = await tx.threeWayReconciliation.findUnique({
        where: { reconciliationMonth: month },
        select: { isBalanced: true, reconciledAt: true },
      });
      if (certified?.isBalanced && certified.reconciledAt >= firmMonthEnd(month)) {
        throw AppError.conflict(
          `Trust accounting for ${month} is closed: its three-way reconciliation is certified. Post the entry, or a correction, in an open month.`,
          'ACCOUNTING_PERIOD_CLOSED'
        );
      }
    }

    if (accountNumbers.includes(OPERATING_CASH_ACCOUNT) && tx.operatingBankReconciliation?.findFirst) {
      const certified = await tx.operatingBankReconciliation.findFirst({
        where: {
          accountNumber: OPERATING_CASH_ACCOUNT,
          status: 'Certified',
          statementDate: { gte: new Date(Date.UTC(year, monthNum - 1, 1)), lt: new Date(Date.UTC(year, monthNum, 1)) },
        },
        select: { id: true },
      });
      if (certified) {
        throw AppError.conflict(
          `Operating account 1010 is closed for ${month}: its bank reconciliation is certified. Post the entry, or a correction, in an open month.`,
          'ACCOUNTING_PERIOD_CLOSED'
        );
      }
    }
  }

  private static async generateJournalNumber(client: any = prisma, offset: number = 0): Promise<string> {
    const year = new Date().getFullYear().toString().slice(-2);
    const prefix = `GLJ-${year}-`;
    const latest = await client.generalLedgerJournal.findFirst({
      where: { journalNumber: { startsWith: prefix } },
      orderBy: { journalNumber: 'desc' },
      select: { journalNumber: true },
    });
    let baseSeq = 0;
    if (latest?.journalNumber) {
      const tail = latest.journalNumber.slice(prefix.length);
      const parsed = parseInt(tail, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        baseSeq = parsed;
      }
    }
    const nextSeq = baseSeq + 1 + offset;
    return `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }

  private static formatResponse(j: any): GeneralLedgerJournalResponse {
    let totalDebit = 0;
    let totalCredit = 0;

    const entries = j.entries
      ? j.entries.map((e: any) => {
          const debit = Number(e.debit);
          const credit = Number(e.credit);
          totalDebit += debit;
          totalCredit += credit;
          return {
            id: e.id,
            accountNumber: e.accountNumber,
            accountName: e.account?.accountName || null,
            debit,
            credit,
            matterId: e.matterId || null,
            matterNumber: e.matter?.matterNumber || null,
          };
        })
      : undefined;

    return {
      id: j.id,
      journalNumber: j.journalNumber,
      transactionDate: j.transactionDate.toISOString().split('T')[0],
      memo: j.memo,
      createdByUserId: j.createdByUserId,
      createdByName: j.createdByUser?.name || null,
      createdAt: j.createdAt.toISOString(),
      totalDebit: Number(totalDebit.toFixed(2)),
      totalCredit: Number(totalCredit.toFixed(2)),
      entries,
    };
  }

  static async getChartOfAccounts(filter?: ChartOfAccountQueryInput): Promise<ChartOfAccountResponse[]> {
    const cutoff = filter?.asOfDate ? new Date(filter.asOfDate) : null;
    const accounts = await prisma.chartOfAccount.findMany({
      orderBy: { accountNumber: 'asc' },
      include: {
        entries: {
          where: cutoff
            ? {
                journal: {
                  transactionDate: { lte: cutoff },
                },
              }
            : undefined,
          select: {
            debit: true,
            credit: true,
          },
        },
      },
    });

    return accounts.map((a) => {
      const totalDebit = a.entries.reduce((sum, e) => sum + Number(e.debit), 0);
      const totalCredit = a.entries.reduce((sum, e) => sum + Number(e.credit), 0);

      // Normal balance calculation:
      // Asset (1000s) & Expense (5000s): Debit - Credit
      // Liability (2000s), Equity (3000s), Revenue (4000s): Credit - Debit
      let balance = 0;
      if (a.accountType === 'Asset' || a.accountType === 'Expense') {
        balance = totalDebit - totalCredit;
      } else {
        balance = totalCredit - totalDebit;
      }

      return {
        accountNumber: a.accountNumber,
        accountName: a.accountName,
        accountType: a.accountType,
        isActive: a.isActive,
        totalDebit: Number(totalDebit.toFixed(2)),
        totalCredit: Number(totalCredit.toFixed(2)),
        balance: Number(balance.toFixed(2)),
      };
    });
  }

  static async getTrialBalance(asOfDate?: string): Promise<TrialBalanceResponse> {
    const accounts = await this.getChartOfAccounts(asOfDate ? { asOfDate } : undefined);

    let totalDebits = 0;
    let totalCredits = 0;

    const items = accounts.map((a) => {
      let debitBalance = 0;
      let creditBalance = 0;

      // In trial balance:
      // Net debit balance goes to debit column; net credit balance goes to credit column
      const net = (a.totalDebit || 0) - (a.totalCredit || 0);
      if (net > 0) {
        debitBalance = Number(net.toFixed(2));
      } else if (net < 0) {
        creditBalance = Number(Math.abs(net).toFixed(2));
      }

      totalDebits += debitBalance;
      totalCredits += creditBalance;

      return {
        accountNumber: a.accountNumber,
        accountName: a.accountName,
        accountType: a.accountType,
        debitBalance,
        creditBalance,
      };
    });

    totalDebits = Number(totalDebits.toFixed(2));
    totalCredits = Number(totalCredits.toFixed(2));
    const variance = Number(Math.abs(totalDebits - totalCredits).toFixed(2));
    const isBalanced = variance < 0.01;

    return {
      asOfDate: asOfDate || firmDay(),
      accounts: items,
      totalDebits,
      totalCredits,
      isBalanced,
      variance,
    };
  }

  static async createAccount(
    input: CreateAccountInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<ChartOfAccountResponse> {
    const existing = await prisma.chartOfAccount.findUnique({
      where: { accountNumber: input.accountNumber },
    });
    if (existing) {
      throw AppError.conflict(`Chart of Account #${input.accountNumber} already exists.`, 'ACCOUNT_NUMBER_EXISTS');
    }

    const created = await prisma.chartOfAccount.create({
      data: {
        accountNumber: input.accountNumber,
        accountName: input.accountName,
        accountType: input.accountType,
        isActive: input.isActive !== false,
      },
    });

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'CHART_OF_ACCOUNT_CREATED',
      resourceType: 'FINANCIAL',
      resourceId: String(created.accountNumber),
      details: { accountNumber: created.accountNumber, accountName: created.accountName, accountType: created.accountType },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return {
      accountNumber: created.accountNumber,
      accountName: created.accountName,
      accountType: created.accountType,
      isActive: created.isActive,
      totalDebit: 0,
      totalCredit: 0,
      balance: 0,
    };
  }

  static async getJournals(query?: JournalQueryInput, currentUser?: AuthenticatedUser): Promise<{
    journals: GeneralLedgerJournalResponse[];
    pagination: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const where: any = {};

    if (currentUser && currentUser.role !== 'super_admin') {
      const screened = await getScreenedMatterIds(currentUser);
      if (screened.length > 0) {
        where.NOT = { entries: { some: { matterId: { in: screened } } } };
      }
    }

    if (query?.startDate || query?.endDate) {
      where.transactionDate = {};
      if (query.startDate) where.transactionDate.gte = new Date(query.startDate);
      if (query.endDate) where.transactionDate.lte = new Date(query.endDate);
    }

    if (query?.accountNumber) {
      where.entries = {
        some: {
          accountNumber: Number(query.accountNumber),
        },
      };
    }

    if (query?.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        { journalNumber: { contains: term } },
        { memo: { contains: term } },
      ];
    }

    const page = query?.page && query.page > 0 ? Number(query.page) : 1;
    const limit = query?.limit && query.limit > 0 ? Number(query.limit) : 50;
    const skip = (page - 1) * limit;

    const [total, journals] = await Promise.all([
      prisma.generalLedgerJournal.count({ where }),
      prisma.generalLedgerJournal.findMany({
        where,
        skip,
        take: limit,
        // Many journals share a day: without a fixed order a page can repeat or miss one
        orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        include: {
          createdByUser: { select: { id: true, name: true } },
          entries: {
            include: {
              account: { select: { accountName: true } },
              matter: { select: { matterNumber: true } },
            },
          },
        },
      }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      journals: journals.map(this.formatResponse),
      pagination: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  static async getJournalById(id: string, currentUser?: AuthenticatedUser): Promise<GeneralLedgerJournalResponse> {
    const journal = await prisma.generalLedgerJournal.findUnique({
      where: { id },
      include: {
        createdByUser: { select: { id: true, name: true } },
        entries: {
          include: {
            account: { select: { accountName: true } },
            matter: { select: { matterNumber: true } },
          },
        },
      },
    });

    if (!journal) {
      throw AppError.notFound(`Journal '${id}' not found.`, 'JOURNAL_NOT_FOUND');
    }

    if (currentUser && currentUser.role !== 'super_admin') {
      const matterIds = Array.from(
        new Set((journal.entries || []).map((e: any) => e.matterId).filter(Boolean))
      ) as string[];
      for (const mId of matterIds) {
        await assertMatterAccess(mId, currentUser);
      }
    }

    return this.formatResponse(journal);
  }

  /**
   * Internal transactional helper for posting balanced General Ledger journals.
   * Can be executed within existing external Prisma transactions.
   */
  static async executePostJournal(
    input: CreateJournalInput,
    context: { userId: string; userRole?: string; ipAddress?: string; userAgent?: string },
    tx: any = prisma,
    source?: JournalSource
  ): Promise<any> {
    // 1. Validate all referenced accounts exist in Chart of Accounts (single batched query)
    const uniqueAccountNumbers = Array.from(new Set(input.entries.map((e) => e.accountNumber)));
    const existingAccounts = await tx.chartOfAccount.findMany({
      where: { accountNumber: { in: uniqueAccountNumbers } },
      select: { accountNumber: true, isActive: true },
    });
    const inactive = existingAccounts.find((a: any) => a.isActive === false);
    if (inactive) {
      throw AppError.badRequest(`Chart of account #${inactive.accountNumber} is inactive.`, 'INACTIVE_ACCOUNT');
    }
    const foundSet = new Set(existingAccounts.map((a: any) => a.accountNumber));
    for (const accNum of uniqueAccountNumbers) {
      if (!foundSet.has(accNum)) {
        throw AppError.badRequest(`Chart of account #${accNum} does not exist.`, 'INVALID_ACCOUNT');
      }
    }

    // 2. Validate strict double-entry balance (Debit == Credit within $0.001)
    const totalDebit = input.entries.reduce((sum, e) => sum + (e.debit || 0), 0);
    const totalCredit = input.entries.reduce((sum, e) => sum + (e.credit || 0), 0);
    if (Math.abs(totalDebit - totalCredit) >= 0.001) {
      throw AppError.badRequest(
        `Unbalanced journal entry: Total debits ($${totalDebit.toFixed(2)}) must strictly equal total credits ($${totalCredit.toFixed(2)}).`,
        'UNBALANCED_JOURNAL_ENTRY'
      );
    }

    await this.assertPeriodOpen(input.transactionDate, uniqueAccountNumbers, tx);

    // 3. Generate journal number and insert journal record with lines (retry on P2002 collision)
    let lastErr: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const journalNumber =
        attempt < 4
          ? await this.generateJournalNumber(tx, attempt)
          : `GLJ-${new Date().getFullYear().toString().slice(-2)}-${Date.now().toString().slice(-5)}`;
      try {
        const created = await tx.generalLedgerJournal.create({
          data: {
            journalNumber,
            transactionDate: new Date(input.transactionDate),
            memo: input.memo,
            createdByUserId: context.userId,
            ...(source ? { sourceType: source.sourceType, sourceId: source.sourceId } : {}),
            entries: {
              create: input.entries.map((e) => ({
                accountNumber: e.accountNumber,
                debit: e.debit || 0.0,
                credit: e.credit || 0.0,
                matterId: e.matterId,
              })),
            },
          },
          include: {
            createdByUser: { select: { id: true, name: true } },
            entries: {
              include: {
                account: { select: { accountName: true } },
                matter: { select: { matterNumber: true } },
              },
            },
          },
        });

        return created;
      } catch (err: any) {
        lastErr = err;
        if (err?.code === 'P2002') {
          continue;
        }
        throw err;
      }
    }

    throw lastErr;
  }

  static async createJournal(
    input: CreateJournalInput,
    context: { userId: string; userRole: string; ipAddress?: string; userAgent?: string }
  ): Promise<GeneralLedgerJournalResponse> {
    // A manual journal moves the trust control accounts without moving any client's sub-ledger, so the two
    // stop agreeing. Client money must go through the trust endpoints; only a documented adjustment may not.
    const touchesTrust = input.entries.some((e) => TRUST_CONTROL_ACCOUNTS.includes(e.accountNumber));
    if (touchesTrust && (context.userRole !== 'super_admin' || !input.trustAdjustmentReason)) {
      throw AppError.badRequest(
        'Accounts 1020 and 2100 hold client trust money. Use a trust deposit, disbursement or reversal. A direct adjustment needs a super admin and a written trustAdjustmentReason.',
        'TRUST_JOURNAL_REQUIRES_TRUST_ENTRY'
      );
    }

    const created = await prisma.$transaction(
      (tx) => this.executePostJournal(input, context, tx),
      { maxWait: 10000, timeout: 20000 }
    );

    await createAuditLog({
      userId: context.userId,
      userRole: context.userRole,
      action: 'GENERAL_LEDGER_JOURNAL_POSTED',
      resourceType: 'ACCOUNTING',
      resourceId: created.id,
      details: { journalNumber: created.journalNumber, memo: input.memo, entriesCount: input.entries.length, ...(touchesTrust ? { trustAdjustmentReason: input.trustAdjustmentReason } : {}) },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    return this.formatResponse(created);
  }
}

