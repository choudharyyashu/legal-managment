import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, CheckCircle2, ArrowRight, Database, FileText, CheckSquare, Square } from 'lucide-react';
import { useTime } from '../../../context/TimeContext';
import { useAuth } from '../../../hooks/useAuth';
import { useToast } from '../../../components/ui/Toast';
import { apiClient } from '../../../services/apiClient';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { Button } from '../../../components/ui/Button';
import { SearchBar } from '../../../components/shared/SearchBar';
import { formatDate } from '../../../utils/formatDate';
import { formatCurrency, formatHours } from '../../../utils/formatCurrency';

export function BillableHours() {
  const navigate = useNavigate();
  const { timeEntries, refreshTimeEntries } = useTime();
  const { currentUser } = useAuth();
  const { addToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  // Only show approved or exported hours
  const approvedEntries = useMemo(() => {
    return timeEntries.filter(t => (t.status === 'Approved' || t.status === 'Exported') && t.isBillable);
  }, [timeEntries]);

  const filteredEntries = useMemo(() => {
    return approvedEntries.filter(t =>
      t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.matterTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.userName.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [approvedEntries, searchQuery]);

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const selectAll = () => {
    if (selectedIds.length === filteredEntries.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredEntries.map(e => e.id));
    }
  };

  const [transmittingBatch, setTransmittingBatch] = useState(false);

  const handleExportSelected = async () => {
    if (selectedIds.length === 0) {
      addToast('Please select at least one approved entry to export.', 'warning');
      return;
    }
    try {
      const res = await apiClient.post('/integrations/cosmolex/export-batch', { entryIds: selectedIds });
      const batch = res?.data;
      if (!res?.success || !batch || batch?.status === 'STAGED_AWAITING_CREDENTIALS') {
        addToast(
          batch?.notes ||
            res?.error?.message ||
            'CosmoLex export could not be staged: Partner API credentials and Base URL are required. Entries remain unexported.',
          'error'
        );
        return;
      }
      await refreshTimeEntries?.();
      addToast(
        `Batch ${batch?.batchId || ''} (${batch?.entriesCount || selectedIds.length} entries) staged for CosmoLex sync.`,
        'success'
      );
      setSelectedIds([]);
    } catch (err) {
      addToast(
        err?.response?.data?.error?.message || err?.message || 'Unable to stage CosmoLex export batch.',
        'error'
      );
    }
  };

  const handleTransmitSelected = async () => {
    if (selectedIds.length === 0) {
      addToast('Please select at least one approved entry to transmit.', 'warning');
      return;
    }
    setTransmittingBatch(true);
    try {
      const res = await apiClient.post('/integrations/cosmolex/transmit-batch', { entryIds: selectedIds });
      const data = res?.data || {};
      const isBlockedOrFailed =
        res?.success === false ||
        data.transmitted === false ||
        ['BLOCKED_CREDENTIALS_REQUIRED', 'BLOCKED_PROVIDER_APPROVAL', 'ERROR'].includes(data.status);

      if (isBlockedOrFailed) {
        addToast(
          data.message ||
            data.results?.[0]?.error ||
            'CosmoLex transmission did not run. Verify CosmoLex API credentials, Partner API Base URL, and partner approval.',
          'error'
        );
        return;
      }

      const transmittedCount =
        typeof data.transmitted === 'number'
          ? data.transmitted
          : data.transmitted === true
          ? data.batch?.entriesCount || selectedIds.length
          : 0;
      const failedCount = typeof data.failed === 'number' ? data.failed : 0;

      if (failedCount > 0 && transmittedCount === 0) {
        addToast(
          `CosmoLex transmission failed for ${failedCount} entries. ${data.results?.[0]?.error || 'Verify CosmoLex API credentials and partner approval.'}`,
          'error'
        );
        return;
      }

      if (transmittedCount > 0) {
        await refreshTimeEntries?.();
        addToast(
          `CosmoLex transmit complete: ${transmittedCount} transmitted${failedCount > 0 ? `, ${failedCount} failed` : ''}.`,
          failedCount > 0 ? 'warning' : 'success'
        );
        setSelectedIds([]);
      } else {
        addToast(data.message || 'No entries were transmitted to CosmoLex.', 'warning');
      }
    } catch (err) {
      addToast(
        err?.response?.data?.error?.message || err?.message || 'Unable to transmit batch to CosmoLex.',
        'error'
      );
    } finally {
      setTransmittingBatch(false);
    }
  };

  const columns = [
    {
      key: 'select',
      label: 'Select',
      align: 'center',
      render: (val, row) => (
        <input
          type="checkbox"
          checked={selectedIds.includes(row.id)}
          disabled={row.status === 'Exported'}
          onChange={() => toggleSelect(row.id)}
          className="w-4 h-4 rounded text-[#A4432B] focus:ring-[#A4432B] cursor-pointer disabled:opacity-40"
        />
      ),
    },
    {
      key: 'date',
      label: 'Date',
      sortable: true,
      render: (val) => <span className="text-xs font-semibold text-[#06244B]">{formatDate(val, { short: true })}</span>,
    },
    {
      key: 'userName',
      label: 'Timekeeper',
      sortable: true,
      render: (val) => <span className="text-xs font-semibold text-[#202A35]">{val}</span>,
    },
    {
      key: 'matterTitle',
      label: 'Matter & Client',
      render: (val, row) => (
        <div>
          <span className="font-semibold text-xs text-[#06244B] block max-w-xs truncate">{val}</span>
          <span className="text-[11px] text-[#667085]">{row.clientName}</span>
        </div>
      ),
    },
    {
      key: 'description',
      label: 'Activity Description',
      render: (val) => <span className="text-xs text-[#202A35] max-w-md block line-clamp-2">{val}</span>,
    },
    {
      key: 'hours',
      label: 'Approved Hours',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-bold text-[#A4432B]">{formatHours(val)}</span>,
    },
    {
      key: 'amount',
      label: 'Billable Value',
      sortable: true,
      align: 'right',
      render: (val) => <span className="text-xs font-bold text-[#06244B]">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      label: 'CosmoLex Status',
      sortable: true,
      render: (val) => <StatusBadge status={val} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approved Billable Hours"
        subtitle="Time entries cleared by supervising counsel, ready for client invoice generation and general ledger posting."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Billable Hours' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={FileText}
              onClick={() => navigate('/billing/invoices')}
            >
              Draft Invoice
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={Database}
              disabled={selectedIds.length === 0 || transmittingBatch}
              onClick={handleExportSelected}
            >
              Stage Export ({selectedIds.length})
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Database}
              disabled={selectedIds.length === 0 || transmittingBatch}
              onClick={handleTransmitSelected}
            >
              {transmittingBatch ? 'Transmitting...' : `Transmit to CosmoLex (${selectedIds.length})`}
            </Button>
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="max-w-md w-full">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search approved hours..."
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Button size="sm" variant="outline" onClick={selectAll}>
            {selectedIds.length === filteredEntries.length ? 'Deselect All' : 'Select All Ready'}
          </Button>
          <span className="text-[#667085]">
            {selectedIds.length} of {filteredEntries.length} entries selected
          </span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredEntries}
        pageSize={10}
        emptyMessage="No approved billable hours available for the current filter."
      />
    </div>
  );
}

