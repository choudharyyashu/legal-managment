import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  Search,
  Eye,
  Edit,
  DollarSign,
  Calendar,
  CheckCircle2,
  Clock,
  Printer,
  ShieldCheck,
  Send
} from 'lucide-react';
import { PINavigationHeader } from '../components/PINavigationHeader';
import { DemandPackageModal, DEMAND_CHECKLIST, readChecklist } from '../components/DemandPackageModal';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { piService } from '../../../services/piService';
import { documentService } from '../../../services/documentService';
import { formatCurrency } from '../../../utils/formatCurrency';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { matchesPracticeArea } from '../../../data/practiceAreas';

export function DemandPackages() {
  const { addToast } = useToast();
  const { matters, activeMatter, setActiveMatter } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || []).filter(
      (m) =>
        matchesPracticeArea(m.practiceAreaId, 'pa-pi') ||
        m.practiceArea?.code === 'PI' ||
        m.practiceAreaName?.toLowerCase().includes('personal injury') ||
        m.matterNumber?.toUpperCase().includes('-PI-')
    );
  }, [matters]);
  const [demandPackages, setDemandPackages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeCaseId, setActiveCaseId] = useState(() => activeMatter?.id || (cases[0]?.id || 'ALL'));
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDemand, setSelectedDemand] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Sync activeCaseId when global activeMatter changes
  useEffect(() => {
    if (activeMatter?.id && activeMatter.id !== activeCaseId) {
      setActiveCaseId(activeMatter.id);
    }
  }, [activeMatter]);

  useEffect(() => {
    let isMounted = true;
    if (activeCaseId && activeCaseId !== 'ALL') {
      setLoading(true);
      piService.getDemands(activeCaseId)
        .then((res) => {
          if (isMounted) {
            const list = Array.isArray(res) ? res : (res ? [res] : []);
            setDemandPackages(list);
          }
        })
        .catch((err) => {
          console.warn('Could not load demands from API:', err?.message);
          if (isMounted) setDemandPackages([]);
        })
        .finally(() => {
          if (isMounted) setLoading(false);
        });
    } else {
      setDemandPackages([]);
    }
    return () => { isMounted = false; };
  }, [activeCaseId]);

  const handleCaseChange = (newCaseId) => {
    setActiveCaseId(newCaseId);
    if (newCaseId && newCaseId !== 'ALL') {
      setActiveMatter(newCaseId);
    }
  };

  // The server sends the matter as an id, the deadline as a timestamp, the narrative as notes, and the checklist,
  // review status and prepared date together. The list and the edit form need each under its own name.
  const demandRows = React.useMemo(
    () =>
      demandPackages.filter(Boolean).map((d) => ({
        ...d,
        matterTitle: d.matterTitle || (matters || []).find((m) => m.id === d.matterId)?.title || '',
        responseDeadline: d.responseDeadline || String(d.deadlineDate || '').slice(0, 10),
        checklist: readChecklist(d.checklistState),
        attorneyReviewStatus: d.checklistState?.attorneyReviewStatus || '',
        datePrepared: d.checklistState?.datePrepared || '',
        narrative: d.notes || '',
      })),
    [demandPackages, matters]
  );

  const filteredDemands = demandRows.filter((d) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      searchQuery === '' ||
      d.matterTitle?.toLowerCase().includes(q) ||
      (d.carrierRecipient || d.recipientCarrier)?.toLowerCase().includes(q) ||
      d.attorneyReviewStatus?.toLowerCase().includes(q);
    const matchesCase = activeCaseId === 'ALL' || d.matterId === activeCaseId;
    return matchesSearch && matchesCase;
  });

  /** Returns whether the demand was saved. */
  const handleSaveDemand = async (savedRecord) => {
    if (selectedDemand?.id) {
      const targetMatterId = savedRecord.matterId || selectedDemand.matterId || activeCaseId;
      try {
        // Only what the form shows. The claim number, policy limit, sent date and status are not on it, and sending
        // them empty would erase them. The title names the carrier, so it changes only with the carrier.
        const sameCarrier = savedRecord.recipientCarrier === selectedDemand.recipientCarrier;
        const res = await piService.updateDemand(targetMatterId, selectedDemand.id, {
          demandTitle: sameCarrier ? undefined : savedRecord.demandTitle,
          recipientCarrier: savedRecord.recipientCarrier,
          demandedAmount: savedRecord.demandedAmount,
          deadlineDate: savedRecord.deadlineDate,
          checklistState: savedRecord.checklistState,
          attorneyReviewStatus: savedRecord.attorneyReviewStatus,
          datePrepared: savedRecord.datePrepared,
          notes: savedRecord.notes || null,
        });
        const updated = { ...selectedDemand, ...savedRecord, ...res };
        setDemandPackages((prev) => prev.map((d) => (d.id === selectedDemand.id ? updated : d)));
        addToast('Demand package updated. Pending drafts are marked out of date if its details changed.', 'success');
      } catch (err) {
        addToast(err?.message || 'Failed to update demand package.', 'error');
        return false;
      }
      return true;
    }
    try {
      let created = null;
      if (savedRecord.matterId) {
        created = await piService.createDemand(savedRecord.matterId, savedRecord);
      }
      setDemandPackages((prev) => [created || savedRecord, ...prev]);
      addToast('Demand package saved to database successfully.', 'success');

      // Auto-Draft Event Trigger: Template 140 Settlement Demand Package
      if (savedRecord.matterId) {
        documentService
          .triggerDocumentEvent('pi.demand.ready', savedRecord.matterId, {
            demandTitle: savedRecord.demandTitle || 'Settlement Demand Letter',
            recipientCarrier: savedRecord.recipientCarrier || savedRecord.carrierRecipient,
            demandAmount: savedRecord.demandedAmount || savedRecord.demandAmount,
            deadlineDate: savedRecord.deadlineDate || savedRecord.responseDeadline,
            demandPackageId: created?.id || savedRecord.id,
          })
          .then((res) => {
            if (res?.draftsCreated?.length > 0) {
              const titles = res.draftsCreated.map((d) => d.title).join(', ');
              addToast(`Template 140 auto-draft generated & queued for partner review: ${titles}`, 'info');
            }
          })
          .catch(() => {});
      }
      return true;
    } catch (err) {
      addToast(err?.message || 'Failed to save demand package.', 'error');
      return false;
    }
  };

  const openAddModal = () => {
    setSelectedDemand(null);
    setIsModalOpen(true);
  };

  const openEditModal = (d) => {
    setSelectedDemand(d);
    setIsModalOpen(true);
  };

  const columns = [
    {
      key: 'matterTitle',
      label: 'PI Matter & Carrier Recipient',
      sortable: true,
      render: (val, d) => (
        <div>
          <span className="font-bold text-[#06244B] flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#A4432B]" />
            {d?.matterTitle || val || 'Untitled Matter'}
          </span>
          <span className="text-[11px] text-[#667085] block truncate max-w-sm">
            {d?.carrierRecipient || d?.recipientCarrier || 'Carrier Not Specified'}
          </span>
        </div>
      ),
    },
    {
      key: 'demandAmount',
      label: 'Target Demand Amount',
      align: 'right',
      sortable: true,
      render: (val, d) => (
        <span className="text-sm font-bold text-[#A4432B]">
          {formatCurrency(Number(d?.demandAmount ?? d?.demandedAmount ?? val ?? 0))}
        </span>
      ),
    },
    {
      key: 'checklistProgress',
      label: 'Readiness Checklist (10 Items)',
      render: (_, d) => {
        const completed = Object.values(d?.checklist || {}).filter(Boolean).length;
        const pct = Math.round((completed / DEMAND_CHECKLIST.length) * 100);
        return (
          <div className="w-40 space-y-1">
            <div className="flex justify-between text-[11px] font-semibold text-slate-700">
              <span>{completed} / 10 Exhibits</span>
              <span>{pct}%</span>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
              <div
                className={`h-full ${pct === 100 ? 'bg-[#287A55]' : 'bg-[#A4432B]'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'deadlines',
      label: 'Response Deadline',
      render: (_, d) => (
        <div>
          <span className="text-xs font-semibold text-[#B42318] flex items-center gap-1">
            <Clock className="w-3 h-3" /> {d?.responseDeadline || 'Not Set'}
          </span>
          <span className="text-[10px] text-slate-500 block">Drafted: {d?.datePrepared || 'N/A'}</span>
        </div>
      ),
    },
    {
      key: 'attorneyReviewStatus',
      label: 'Attorney Review Status',
      render: (val, d) => {
        const rev = d?.attorneyReviewStatus || val || 'Draft in Progress';
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${
              rev.includes('Approved') || rev.includes('Sent')
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {rev}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (_, d) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="text-xs py-1"
            onClick={() => openEditModal(d)}
          >
            <Eye className="w-3.5 h-3.5 mr-1" /> Letterhead &amp; Builder
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PINavigationHeader
        activeCaseId={activeCaseId}
        onCaseChange={handleCaseChange}
        cases={cases}
        title="Demand Packages & Readiness Builder"
        subtitle="10-point evidentiary readiness checklist, Utah formal policy limits demand narratives, hyperlinked exhibit indices, and partner approval workflow."
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={Plus}
            onClick={openAddModal}
          >
            Create Demand Package
          </Button>
        }
      />

      {/* Main Table Card */}
      <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#D9D6CF]">
          <div>
            <h2 className="text-base font-serif font-bold text-[#06244B]">
              Active Demand Packages ({filteredDemands.length})
            </h2>
            <p className="text-xs text-[#667085]">
              Settlement demand portfolios prepared for insurance carrier submission.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#667085]" />
            <input
              type="text"
              placeholder="Search demand, carrier, review status..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-xs pl-8 pr-3 py-1.5 rounded border border-[#D9D6CF] focus:outline-none focus:ring-1 focus:ring-[#A4432B] w-56 sm:w-72"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredDemands}
          pageSize={10}
          emptyMessage="No demand packages found."
        />
      </div>

      {/* 10-Item Requirement Checklist Legend Banner */}
      <div className="bg-[#F5F0E5]/60 p-4 rounded border border-[#D9D6CF] space-y-2 text-xs">
        <h4 className="font-serif font-bold text-xs text-[#06244B] uppercase tracking-wider flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#A4432B]" /> Pre-Submission Evidentiary Demand Checklist (10 Items)
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] text-slate-700 pt-1">
          <span>✓ 1. Incident Crash Report</span>
          <span>✓ 2. Liability Scene Evidence</span>
          <span>✓ 3. Witness Statements</span>
          <span>✓ 4. Medical Records Packet</span>
          <span>✓ 5. Itemized Bills Ledger</span>
          <span>✓ 6. Wage Loss Verifications</span>
          <span>✓ 7. Insurance Dec Sheets</span>
          <span>✓ 8. Medical Chronology</span>
          <span>✓ 9. Injury &amp; Scene Photos</span>
          <span>✓ 10. Expert Forensic Reports</span>
        </div>
      </div>

      {/* Add / Edit & Preview Modal */}
      <DemandPackageModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveDemand}
        demandPackage={selectedDemand}
        cases={cases}
        defaultCaseId={activeCaseId === 'ALL' ? '' : activeCaseId}
      />
    </div>
  );
}

