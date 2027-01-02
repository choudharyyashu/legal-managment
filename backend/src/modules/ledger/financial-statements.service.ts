import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { firmDay } from '../../utils/firm-time.js';
import { TRUST_CONTROL_ACCOUNTS } from './ledger.service.js';

export interface StatementLine {
  accountNumber: number;
  accountName: string;
  amount: number;
}

export interface ProfitAndLossResponse {
  from: string;
  to: string;
  revenue: StatementLine[];
  expenses: StatementLine[];
  totalRevenue: number;
  totalExpenses: number;
  netIncome: number;
}

export interface BalanceSheetResponse {
  asOfDate: string;
  assets: Array<StatementLine & { isTrust: boolean }>;
  liabilities: Array<StatementLine & { isTrust: boolean }>;
  equity: StatementLine[];
  /** Income of earlier years. The ledger has no year-end closing entry, so it is worked out here. */
  retainedEarnings: number;
  currentYearIncome: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  difference: number;
  isBalanced: boolean;
}

/**
 * Statements read from the general ledger, on the basis the ledger is kept: an invoice counts as income when it is
 * issued and a vendor bill as a cost when it is dated. The firm's year is the calendar year.
 */
export class FinancialStatementsService {
  /** Debits minus credits of every account with postings in the period. */
  private static async netByAccount(to: string, from?: string) {
    const [sums, accounts] = await Promise.all([
      prisma.generalLedgerEntry.groupBy({
        by: ['accountNumber'],
        where: { journal: { transactionDate: { ...(from ? { gte: new Date(from) } : {}), lte: new Date(to) } } },
        _sum: { debit: true, credit: true },
      }),
      prisma.chartOfAccount.findMany({ orderBy: { accountNumber: 'asc' } }),
    ]);
    const net = new Map(sums.map((s) => [s.accountNumber, new Prisma.Decimal(s._sum.debit ?? 0).minus(s._sum.credit ?? 0)]));
    return accounts
      .map((a) => ({ ...a, net: net.get(a.accountNumber) ?? new Prisma.Decimal(0) }))
      .filter((a) => !a.net.isZero());
  }

  private static section(rows: Awaited<ReturnType<typeof FinancialStatementsService.netByAccount>>, type: string) {
    const debitNormal = type === 'Asset' || type === 'Expense';
    let total = new Prisma.Decimal(0);
    const lines = rows
      .filter((r) => r.accountType === type)
      .map((r) => {
        const amount = debitNormal ? r.net : r.net.negated();
        total = total.plus(amount);
        return { accountNumber: r.accountNumber, accountName: r.accountName, amount: amount.toNumber() };
      });
    return { lines, total };
  }

  static async getProfitAndLoss(from: string, to: string): Promise<ProfitAndLossResponse> {
    const rows = await this.netByAccount(to, from);
    const revenue = this.section(rows, 'Revenue');
    const expenses = this.section(rows, 'Expense');
    return {
      from,
      to,
      revenue: revenue.lines,
      expenses: expenses.lines,
      totalRevenue: revenue.total.toNumber(),
      totalExpenses: expenses.total.toNumber(),
      netIncome: revenue.total.minus(expenses.total).toNumber(),
    };
  }

  static async getBalanceSheet(asOfDate: string = firmDay()): Promise<BalanceSheetResponse> {
    const [rows, yearRows] = await Promise.all([
      this.netByAccount(asOfDate),
      this.netByAccount(asOfDate, `${asOfDate.slice(0, 4)}-01-01`),
    ]);
    const incomeOf = (of: typeof rows) => this.section(of, 'Revenue').total.minus(this.section(of, 'Expense').total);
    const assets = this.section(rows, 'Asset');
    const liabilities = this.section(rows, 'Liability');
    const equity = this.section(rows, 'Equity');
    const allIncome = incomeOf(rows);
    const yearIncome = incomeOf(yearRows);
    const totalEquity = equity.total.plus(allIncome);
    const difference = assets.total.minus(liabilities.total).minus(totalEquity);
    const markTrust = (lines: StatementLine[]) => lines.map((l) => ({ ...l, isTrust: TRUST_CONTROL_ACCOUNTS.includes(l.accountNumber) }));
    return {
      asOfDate,
      assets: markTrust(assets.lines),
      liabilities: markTrust(liabilities.lines),
      equity: equity.lines,
      retainedEarnings: allIncome.minus(yearIncome).toNumber(),
      currentYearIncome: yearIncome.toNumber(),
      totalAssets: assets.total.toNumber(),
      totalLiabilities: liabilities.total.toNumber(),
      totalEquity: totalEquity.toNumber(),
      difference: difference.toNumber(),
      isBalanced: difference.isZero(),
    };
  }
}
