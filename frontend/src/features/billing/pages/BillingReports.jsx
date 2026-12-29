import React, { useState, useEffect, useMemo } from 'react';
import { FileSpreadsheet, Download, Filter, Calendar, DollarSign, TrendingUp, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency, formatHours } from '../../../utils/formatCurrency';
import { useTime } from '../../../context/TimeContext';
import { useMatters } from '../../../context/MatterContext';
import { reportService } from '../../../services/reportService';
import { localDay } from '../../../utils/formatDate';

const DEFAULT_PRACTICE_GROUPS = [
  'Civil Litigation & Dispute Resolution',
  'Personal Injury & Wrongful Death',
  'Commercial & Corporate Law',
  'Family Law & Domestic Relations',
  'Immigration & Nationality Law',
  'Bankruptcy & Debtor Relief',
  'Real Estate, Water Rights & Land Use',
  'Estate Planning & Trust Admin',
  'Criminal Defense',
];

export function BillingReports() {
  const { addToast } = useToast();
  const { timeEntries, payments = [], invoices = [] } = useTime();
  const { matters } = useMatters();
  const [loading, setLoading] = useState(false);
  const [financials, setFinancials] = useState({
    totalInvoiced: 0,
    totalCollected: 0,
    totalOutstandingAr: 0,
  });

  const loadFinancials = async () => {
    setLoading(true);
    try {
      const res = await reportService.getDashboard();
      if (res?.financials) {
        setFinancials(res.financials);
      }
    } catch (err) {
      console.warn('Could not load billing financials:', err?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinancials();
  }, []);

  // Dynamically compute practice area breakdown from live time entries, matters, and actual payment records
  const reportRows = useMemo(() => {
    const matterMap = new Map();
    matters.forEach((m) => {
      matterMap.set(m.id, m.practiceAreaName || m.practiceArea || 'Civil Litigation & Dispute Resolution');
    });

    const invoiceMatterMap = new Map();
    (invoices || []).forEach((inv) => {
      if (inv?.id && inv?.matterId) invoiceMatterMap.set(inv.id, inv.matterId);
    });

    const groupMap = new Map();
    DEFAULT_PRACTICE_GROUPS.forEach((pg) => {
      groupMap.set(pg, { hoursBilled: 0, totalFees: 0, collected: 0 });
    });

    timeEntries.forEach((entry) => {
      const practiceArea = matterMap.get(entry.matterId) || 'Civil Litigation & Dispute Resolution';
      const existing = groupMap.get(practiceArea) || { hoursBilled: 0, totalFees: 0, collected: 0 };
      const hours = Number(entry.hours) || 0;
      const rate = Number(entry.rate) || 0;
      const amount = Number(entry.amount) || hours * rate;

      existing.hoursBilled += hours;
      existing.totalFees += amount;
      groupMap.set(practiceArea, existing);
    });

    // DEF-D5-012: Attribute Cash Collections strictly from actual PaymentRecords
    (payments || []).forEach((pmt) => {
      const matterId = pmt.matterId || invoiceMatterMap.get(pmt.invoiceId);
      const practiceArea = matterMap.get(matterId) || 'Civil Litigation & Dispute Resolution';
      const existing = groupMap.get(practiceArea) || { hoursBilled: 0, totalFees: 0, collected: 0 };
      existing.collected += Number(pmt.amount) || 0;
      groupMap.set(practiceArea, existing);
    });

    return Array.from(groupMap.entries()).map(([practiceArea, data]) => {
      const realization = data.totalFees > 0
        ? ((data.collected / data.totalFees) * 100).toFixed(1) + '%'
        : '0.0%';
      return {
        practiceArea,
        hoursBilled: Number(data.hoursBilled.toFixed(1)),
        totalFees: data.totalFees,
        collected: data.collected,
        realizationRate: realization,
      };
    });
  }, [timeEntries, payments, invoices, matters]);

  // A settlement fee is taken from trust without an invoice: it is earned and collected at the same time
  const trustFees = Number(financials.uninvoicedTrustFees) || 0;
  const totalBilled = (Number(financials.totalInvoiced) || 0) + trustFees;
  const totalCollected = (Number(financials.totalCollected) || 0) + trustFees;
  const realizationRate = totalBilled > 0
    ? ((totalCollected / totalBilled) * 100).toFixed(1) + '%'
    : '0.0%';

  const columns = [
    {
      key: 'practiceArea',
      label: 'Practice Group',
      sortable: true,
      render: (val) => <span className="font-serif font-bold text-sm text-[#06244B]">{val}</span>,
    },
    {
      key: 'hoursBilled',
      label: 'Billed Hours',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-semibold text-[#A4432B]">{formatHours(val)}</span>,
    },
    {
      key: 'totalFees',
      label: 'Fees Billed',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-bold text-[#06244B]">{formatCurrency(val)}</span>,
    },
    {
      key: 'collected',
      label: 'Cash Collections',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-bold text-[#287A55]">{formatCurrency(val)}</span>,
    },
    {
      key: 'realizationRate',
      label: 'Realization %',
      sortable: true,
      align: 'right',
      render: (val) => (
        <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-50 text-[#287A55] border border-emerald-200">
          {val}
        </span>
      ),
    },
  ];

  const handleExportCSV = () => {
    try {
      const headers = ['Practice Group', 'Billed Hours', 'Fees Billed ($)', 'Cash Collections ($)', 'Realization %'];
      
      const rows = reportRows.map(row => [
        `"${row.practiceArea.replace(/"/g, '""')}"`,
        row.hoursBilled.toFixed(1),
        row.totalFees.toFixed(2),
        row.collected.toFixed(2),
        `"${row.realizationRate}"`,
      ]);

      // Calculate totals
      const totalHours = reportRows.reduce((sum, r) => sum + r.hoursBilled, 0).toFixed(1);
      const totalFees = reportRows.reduce((sum, r) => sum + r.totalFees, 0).toFixed(2);
      const totalCollected = reportRows.reduce((sum, r) => sum + r.collected, 0).toFixed(2);
      const overallRealization = realizationRate;

      rows.push([
        '"Total Firm Summary (YTD)"',
        totalHours,
        totalFees,
        totalCollected,
        `"${overallRealization}"`,
      ]);

      const csvContent = [
        headers.join(','),
        ...rows.map(r => r.join(',')),
      ].join('\r\n');

      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const timestamp = localDay();
      link.href = url;
      link.setAttribute('download', `Heugly_Bludworth_Billing_Report_${timestamp}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      addToast('Billing report exported successfully as CSV!', 'success');
    } catch (err) {
      console.error('Failed to export CSV:', err);
      addToast('Failed to export billing report. Please try again.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing &amp; Revenue Reports"
        subtitle="Practice group fee generation, realization metrics, and accounts receivable aging summaries."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Billing Reports' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={loadFinancials}
              disabled={loading}
            >
              {loading ? 'Refreshing...' : 'Refresh Financials'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={Download}
              onClick={handleExportCSV}
            >
              Export Report (CSV)
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 bg-white rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-xs text-[#667085] uppercase font-semibold">Total Firm Fees Billed (YTD)</span>
          <p className="text-2xl font-serif font-bold text-[#06244B] mt-1">
            {formatCurrency(totalBilled)}
          </p>
          {trustFees > 0 && (
            <span className="text-[11px] text-[#667085]">Includes {formatCurrency(trustFees)} settlement and trust fees without an invoice</span>
          )}
        </div>
        <div className="p-4 bg-white rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-xs text-[#667085] uppercase font-semibold">Total Collections (YTD)</span>
          <p className="text-2xl font-serif font-bold text-[#287A55] mt-1">
            {formatCurrency(totalCollected)}
          </p>
        </div>
        <div className="p-4 bg-white rounded border border-[#D9D6CF] shadow-subtle">
          <span className="text-xs text-[#667085] uppercase font-semibold">Firm Realization Rate</span>
          <p className="text-2xl font-serif font-bold text-[#A4432B] mt-1">
            {realizationRate}
          </p>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={reportRows}
        pageSize={10}
      />
    </div>
  );
}

