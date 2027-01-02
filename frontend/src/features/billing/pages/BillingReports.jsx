import React, { useCallback, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { useReport } from '../../../hooks/useReport';
import { reportService } from '../../../services/reportService';
import { downloadCsv } from '../../../utils/csv';
import { formatCurrency, formatHours } from '../../../utils/formatCurrency';
import { formatDate } from '../../../utils/formatDate';
import { periodOf } from '../../../utils/reportPeriod';
import { LoadError } from '../components/LoadError';
import { PeriodPicker } from '../components/PeriodPicker';

/** Collected as a share of billed. Without billings there is no share to give. */
const realization = (row) => (row.billed > 0 ? `${((row.collected / row.billed) * 100).toFixed(1)}%` : '—');

const money = (color) => (value) => <span className={`text-xs font-bold ${color}`}>{formatCurrency(value)}</span>;

const COLUMNS = [
  {
    key: 'name',
    label: 'Practice Area',
    sortable: true,
    render: (val) => <span className="font-serif font-bold text-sm text-[#06244B]">{val}</span>,
  },
  {
    key: 'hours',
    label: 'Billable Hours Worked',
    sortable: true,
    align: 'right',
    render: (val) => <span className="text-xs font-semibold text-[#A4432B]">{formatHours(val)}</span>,
  },
  { key: 'billed', label: 'Billed', sortable: true, align: 'right', render: money('text-[#06244B]') },
  { key: 'collected', label: 'Collected', sortable: true, align: 'right', render: money('text-[#287A55]') },
  {
    key: 'realization',
    label: 'Realization %',
    align: 'right',
    render: (_, row) => <span className="text-xs font-bold text-[#06244B]">{realization(row)}</span>,
  },
];

function Figure({ label, value, color, note }) {
  return (
    <div className="p-4 bg-white rounded border border-[#D9D6CF] shadow-subtle">
      <span className="text-xs text-[#667085] uppercase font-semibold">{label}</span>
      <p className={`text-2xl font-serif font-bold mt-1 ${color}`}>{value}</p>
      {note && <span className="text-[11px] text-[#667085]">{note}</span>}
    </div>
  );
}

export function BillingReports() {
  const [period, setPeriod] = useState(() => periodOf('this-year'));
  const load = useCallback(() => reportService.getBillingSummary(period), [period]);
  const { data, error, loading, reload } = useReport(load);
  const totals = data?.totals;

  const handleExportCSV = () => {
    const line = (name, r) => [name, r.hours, r.billed.toFixed(2), r.collected.toFixed(2), realization(r)];
    downloadCsv('Heugly_Bludworth_Billing_Report', [
      [`Billing report ${data.from} to ${data.to}`],
      ['Practice Area', 'Billable Hours Worked', 'Billed ($)', 'Collected ($)', 'Realization %'],
      ...data.practiceAreas.map((r) => line(r.name, r)),
      line('Firm total', totals),
    ]);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing &amp; Revenue Reports"
        subtitle="Hours, billings and collections of each practice area in the period you choose."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Billing Reports' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={RefreshCw} onClick={reload} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </Button>
            <Button variant="outline" size="sm" icon={Download} onClick={handleExportCSV} disabled={!data}>
              Export Report (CSV)
            </Button>
          </div>
        }
      />

      <PeriodPicker period={period} onChange={setPeriod} />

      {error && <LoadError message={`The billing report could not be loaded: ${error}`} onRetry={reload} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Figure
          label="Billed"
          color="text-[#06244B]"
          value={totals ? formatCurrency(totals.billed) : '—'}
          note={
            totals && totals.uninvoicedTrustFees !== 0
              ? `Includes ${formatCurrency(totals.uninvoicedTrustFees)} settlement and trust fees without an invoice`
              : null
          }
        />
        <Figure label="Collected" color="text-[#287A55]" value={totals ? formatCurrency(totals.collected) : '—'} />
        <Figure label="Realization Rate" color="text-[#A4432B]" value={totals ? realization(totals) : '—'} />
      </div>

      <DataTable
        columns={COLUMNS}
        data={data?.practiceAreas ?? []}
        pageSize={20}
        loading={loading}
        loadingMessage="Loading the report…"
        emptyMessage={error ? 'No figures to show.' : 'No practice areas found.'}
      />

      <p className="text-xs text-[#667085]">
        {formatDate(period.from)} to {formatDate(period.to)}. Billed counts invoices by their issue date, and collected counts
        payments by the day they were received. A payment for an earlier invoice can take the rate above 100%.
      </p>
    </div>
  );
}
