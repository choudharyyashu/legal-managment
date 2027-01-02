import React, { useCallback, useState } from 'react';
import { CheckCircle, Download, Printer, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { DatePicker } from '../../../components/ui/DatePicker';
import { useReport } from '../../../hooks/useReport';
import { ledgerService } from '../../../services/ledgerService';
import { downloadCsv } from '../../../utils/csv';
import { formatCurrency } from '../../../utils/formatCurrency';
import { formatDate, localDay } from '../../../utils/formatDate';
import { periodOf } from '../../../utils/reportPeriod';
import { LoadError } from '../components/LoadError';
import { PeriodPicker } from '../components/PeriodPicker';

const TABS = [
  { id: 'pnl', label: 'Profit and Loss' },
  { id: 'balance', label: 'Balance Sheet' },
  { id: 'trial', label: 'Trial Balance' },
];

/** Each statement as rows, so the screen and the CSV file always show the same. */
const line = (label, ...amounts) => ({ kind: 'line', label, amounts });
const heading = (label) => ({ kind: 'heading', label, amounts: [] });
const total = (label, ...amounts) => ({ kind: 'total', label, amounts });
const accounts = (rows, none) =>
  rows.length ? rows.map((r) => line(`${r.accountNumber}  ${r.accountName}`, r.amount)) : [{ kind: 'note', label: none, amounts: [] }];

const STATEMENTS = {
  pnl: (d) => ({
    title: 'Profit and Loss',
    when: `${formatDate(d.from)} to ${formatDate(d.to)}`,
    columns: ['Amount'],
    rows: [
      heading('Income'),
      ...accounts(d.revenue, 'No income in this period'),
      total('Total income', d.totalRevenue),
      heading('Expenses'),
      ...accounts(d.expenses, 'No expenses in this period'),
      total('Total expenses', d.totalExpenses),
      total(d.netIncome < 0 ? 'Net loss' : 'Net income', d.netIncome),
    ],
  }),
  balance: (d) => ({
    title: 'Balance Sheet',
    when: `As of ${formatDate(d.asOfDate)}`,
    columns: ['Amount'],
    check: { ok: d.isBalanced, difference: d.difference, good: 'Assets equal liabilities plus equity' },
    rows: [
      heading('Assets'),
      ...accounts(d.assets.filter((a) => !a.isTrust), 'No firm assets'),
      ...d.assets.filter((a) => a.isTrust).map((a) => line(`${a.accountNumber}  ${a.accountName} (client money)`, a.amount)),
      total('Total assets', d.totalAssets),
      heading('Liabilities'),
      ...accounts(d.liabilities.filter((a) => !a.isTrust), 'No firm debts'),
      ...d.liabilities.filter((a) => a.isTrust).map((a) => line(`${a.accountNumber}  ${a.accountName} (client money)`, a.amount)),
      total('Total liabilities', d.totalLiabilities),
      heading('Equity'),
      ...d.equity.map((r) => line(`${r.accountNumber}  ${r.accountName}`, r.amount)),
      line('Income of earlier years', d.retainedEarnings),
      line('Income of this year', d.currentYearIncome),
      total('Total equity', d.totalEquity),
      total('Total liabilities and equity', d.totalLiabilities + d.totalEquity),
    ],
  }),
  trial: (d) => ({
    title: 'Trial Balance',
    when: `As of ${formatDate(d.asOfDate)}`,
    columns: ['Debit', 'Credit'],
    check: { ok: d.isBalanced, difference: d.variance, good: 'Debits equal credits' },
    rows: [
      ...d.accounts.map((a) => line(`${a.accountNumber}  ${a.accountName}`, a.debitBalance || null, a.creditBalance || null)),
      total('Total', d.totalDebits, d.totalCredits),
    ],
  }),
};

const ROW_STYLE = {
  heading: 'bg-[#F5F0E5]/60 font-serif font-bold text-sm text-[#06244B]',
  line: 'text-[#202A35]',
  note: 'text-[#667085] italic',
  total: 'font-bold text-[#06244B] border-t border-[#06244B]/40',
};

export function FinancialStatements() {
  const [tab, setTab] = useState('pnl');
  const [period, setPeriod] = useState(() => periodOf('this-year'));
  const [asOfDate, setAsOfDate] = useState(localDay());

  const load = useCallback(async () => {
    const data =
      tab === 'pnl'
        ? await ledgerService.getProfitAndLoss(period)
        : tab === 'balance'
        ? await ledgerService.getBalanceSheet({ asOfDate })
        : await ledgerService.getTrialBalance({ asOfDate });
    return STATEMENTS[tab](data);
  }, [tab, period, asOfDate]);
  const { data: statement, error, loading, reload } = useReport(load);

  const handleExport = () =>
    downloadCsv(`Heugly_Bludworth_${statement.title.replace(/ /g, '_')}`, [
      ['HEUGLY & BLUDWORTH'],
      [statement.title, statement.when],
      ['', ...statement.columns],
      ...statement.rows.map((r) => [r.label, ...r.amounts.map((a) => (a === null ? '' : Number(a.toFixed(2))))]),
    ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Statements"
        subtitle="Profit and loss, balance sheet and trial balance, read from the general ledger."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Financial Statements' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button variant="outline" size="sm" icon={RefreshCw} onClick={reload} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </Button>
            <Button variant="outline" size="sm" icon={Printer} onClick={() => window.print()} disabled={!statement}>
              Print
            </Button>
            <Button variant="outline" size="sm" icon={Download} onClick={handleExport} disabled={!statement}>
              Export (CSV)
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 print:hidden" role="tablist" aria-label="Statement">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded border text-sm font-semibold transition-colors ${
              tab === t.id ? 'bg-[#06244B] text-white border-[#06244B]' : 'bg-white text-[#06244B] border-[#D9D6CF] hover:border-[#06244B]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="print:hidden">
        {tab === 'pnl' ? (
          <PeriodPicker period={period} onChange={setPeriod} />
        ) : (
          <div className="w-44">
            <DatePicker label="As of" value={asOfDate} onChange={(day) => day && setAsOfDate(day)} />
          </div>
        )}
      </div>

      {error && <LoadError message={`The statement could not be loaded: ${error}`} onRetry={reload} />}
      {loading && <p className="text-sm text-[#667085]">Loading the statement…</p>}

      {statement && (
        <div className="bg-white rounded border border-[#D9D6CF] shadow-subtle max-w-3xl">
          <div className="px-5 py-4 border-b border-[#D9D6CF]">
            <h2 className="font-serif font-bold text-lg text-[#06244B]">{statement.title}</h2>
            <p className="text-xs text-[#667085]">{statement.when}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-[#667085]">
                  <th className="px-5 py-2 text-left font-semibold">Account</th>
                  {statement.columns.map((c) => (
                    <th key={c} className="px-5 py-2 text-right font-semibold">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {statement.rows.map((r, i) => (
                  <tr key={`${i}-${r.label}`} className={ROW_STYLE[r.kind]}>
                    <td className={`px-5 py-2 ${r.kind === 'line' || r.kind === 'note' ? 'pl-8' : ''}`}>{r.label}</td>
                    {statement.columns.map((c, n) => (
                      <td key={c} className="px-5 py-2 text-right tabular-nums whitespace-nowrap">
                        {r.amounts[n] === undefined || r.amounts[n] === null ? '' : formatCurrency(r.amounts[n])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {statement.check && (
            <p
              className={`px-5 py-3 border-t border-[#D9D6CF] text-xs font-semibold flex items-center gap-2 ${
                statement.check.ok ? 'text-[#287A55]' : 'text-[#B42318]'
              }`}
            >
              {statement.check.ok && <CheckCircle className="w-4 h-4" />}
              {statement.check.ok
                ? statement.check.good
                : `Out of balance by ${formatCurrency(statement.check.difference)}. Check the general ledger.`}
            </p>
          )}
        </div>
      )}

      <p className="text-xs text-[#667085] max-w-3xl">
        Accrual basis: an invoice is income on its issue date and a vendor bill is an expense on its bill date. The firm’s
        accountant should review these statements before they are used for taxes or given to anyone outside the firm.
      </p>
    </div>
  );
}
