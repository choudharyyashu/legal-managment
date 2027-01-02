import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DollarSign,
  Plus,
  Search,
  Edit,
  Building,
  TrendingDown,
  ShieldCheck,
  FileText,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import { PINavigationHeader } from '../components/PINavigationHeader';
import { LienModal } from '../components/LienModal';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { StatCard } from '../../../components/shared/StatCard';
import { formatCurrency } from '../../../utils/formatCurrency';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { piService } from '../../../services/piService';
import { lienPayoffAndSavings } from '../../../utils/settlementCalculations';

// API lien records use backend field names and Decimal-as-string amounts; the
// table and totals expect UI field names with numeric amounts.
function normalizeLien(l) {
  const { payoff, savings } = lienPayoffAndSavings(l);
  return {
    ...l,
    payoffAmount: payoff,
    savingsAmount: savings,
    lienHolder: l.lienholderName || l.lienHolder,
    lienType: l.category || l.lienType,
    originalLienAmount: Number(l.assertedAmount ?? l.originalLienAmount ?? 0) || 0,
    verifiedLienAmount: Number(l.verifiedAmount ?? l.verifiedLienAmount ?? 0) || 0,
    finalPayoffAmount: Number(l.finalPayoffAmount ?? 0) || 0,
    confirmationStatus: l.status || l.confirmationStatus || 'ASSERTED',
  };
}

export function LienRegister() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters, loading: mattersLoading, activeMatter, setActiveMatter } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || []).filter(
      (m) =>
        matchesPracticeArea(m.practiceAreaId, 'pa-pi') ||
        m.practiceArea?.code === 'PI' ||
        m.practiceAreaName?.toLowerCase().includes('personal injury') ||
        m.matterNumber?.toUpperCase().includes('-PI-')
    );
  }, [matters]);
  const [liens, setLiens] = useState([]);
  const [loading, setLoading] = useState(false);
  // Matters whose liens could not be read. The totals leave them out, so the page must say so.
  const [unread, setUnread] = useState([]);
  const [activeCaseId, setActiveCaseId] = useState(() => activeMatter?.id || 'ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLien, setSelectedLien] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Sync activeCaseId when global activeMatter changes
  useEffect(() => {
    if (activeMatter?.id && activeMatter.id !== activeCaseId) {
      setActiveCaseId(activeMatter.id);
    }
  }, [activeMatter]);

  // The server lists the liens of one matter, so "All" asks for each matter in turn.
  const shownIds = activeCaseId === 'ALL' ? cases.map((c) => c.id).join(',') : activeCaseId || '';
  useEffect(() => {
    let isMounted = true;
    const ids = shownIds.split(',').filter(Boolean);
    setLiens([]);
    setUnread([]);
    setLoading(ids.length > 0);
    Promise.allSettled(ids.map((id) => piService.getLiens(id))).then((results) => {
      if (!isMounted) return;
      setLiens(results.flatMap((r) => (r.status === 'fulfilled' ? (Array.isArray(r.value) ? r.value : r.value?.data || []) : [])).map(normalizeLien));
      setUnread(ids.filter((_, i) => results[i].status === 'rejected'));
      setLoading(false);
    });
    return () => { isMounted = false; };
  }, [shownIds]);

  const matterOf = (l) => cases.find((c) => c.id === l?.matterId);
  const matterLabel = (l) => {
    const m = matterOf(l);
    return m ? [m.matterNumber, m.clientName].filter(Boolean).join(' – ') : '';
  };

  const handleCaseChange = (newCaseId) => {
    setActiveCaseId(newCaseId);
    if (newCaseId && newCaseId !== 'ALL') {
      setActiveMatter(newCaseId);
    }
  };

  const filteredLiens = liens.filter((l) => {
    if (!l) return false;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      searchQuery === '' ||
      l.lienHolder?.toLowerCase().includes(q) ||
      l.lienType?.toLowerCase().includes(q) ||
      matterLabel(l).toLowerCase().includes(q) ||
      l.confirmationStatus?.toLowerCase().includes(q);
    const matchesCase = activeCaseId === 'ALL' || l.matterId === activeCaseId;
    return matchesSearch && matchesCase;
  });

  // Calculate totals
  const totalOriginal = filteredLiens.reduce((sum, l) => sum + (l.originalLienAmount || 0), 0);
  const totalVerified = filteredLiens.reduce((sum, l) => sum + (l.verifiedLienAmount || 0), 0);
  const totalPayoff = filteredLiens.reduce((sum, l) => sum + l.payoffAmount, 0);
  const totalSavings = filteredLiens.reduce((sum, l) => sum + l.savingsAmount, 0);
  // Until everything has arrived the cards show a dash: $0 would read as "no savings".
  const waiting = loading || (mattersLoading && activeCaseId === 'ALL');
  const money = (amount) => (waiting ? '—' : formatCurrency(amount));

  const handleSaveLien = async (savedRecord) => {
    try {
      // The matter comes from the lien or the form, so saving also works while all matters are shown.
      const existing = liens.find((l) => l.id === savedRecord.id);
      const matterId = existing?.matterId || savedRecord.matterId;
      if (!matterId) throw new Error('Choose the matter of this lien.');
      const stored = existing
        ? await piService.updateLien(matterId, existing.id, savedRecord)
        : await piService.createLien(matterId, savedRecord);
      savedRecord = { ...(stored || savedRecord), matterId };
      addToast(existing ? 'Healthcare lien updated persistently in database.' : 'New healthcare lien registered in database.', 'success');
      setLiens((prev) => {
        const exists = prev.some((l) => l.id === savedRecord.id);
        if (exists) {
          return prev.map((l) => (l.id === savedRecord.id ? normalizeLien({ ...l, ...savedRecord }) : l));
        }
        return [normalizeLien(savedRecord), ...prev];
      });
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Error saving lien', 'error');
    }
  };

  const openAddModal = () => {
    setSelectedLien(null);
    setIsModalOpen(true);
  };

  const openEditModal = (l) => {
    setSelectedLien(l);
    setIsModalOpen(true);
  };

  const columns = [
    {
      key: 'lienHolder',
      label: 'Lien Holder / Recovery Agency',
      sortable: true,
      render: (val, l) => (
        <div>
          <span className="font-bold text-[#06244B] flex items-center gap-1.5">
            <Building className="w-3.5 h-3.5 text-[#A4432B]" />
            {l?.lienHolder || val || 'Not Available'}
          </span>
          <span className="text-[11px] text-[#667085] block">{matterLabel(l) || 'Unassigned'}</span>
        </div>
      ),
    },
    {
      key: 'lienType',
      label: 'Statutory / Plan Classification',
      render: (val, l) => (
        <span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-[#F5F0E5] text-[#06244B]">
          {l?.lienType || val || 'Statutory Healthcare Lien'}
        </span>
      ),
    },
    {
      key: 'originalLienAmount',
      label: 'Original Asserted',
      align: 'right',
      sortable: true,
      render: (val, l) => (
        <span className="text-slate-500 line-through text-xs">
          {formatCurrency(l?.originalLienAmount ?? val ?? 0)}
        </span>
      ),
    },
    {
      key: 'savingsAmount',
      label: 'Negotiated Savings',
      align: 'right',
      render: (_, l) => (
        <span className="text-emerald-700 font-bold text-xs flex items-center justify-end gap-0.5">
          <TrendingDown className="w-3 h-3" />
          {formatCurrency(l?.savingsAmount ?? 0)}
        </span>
      ),
    },
    {
      key: 'payoffAmount',
      label: 'Final Payoff Amount',
      align: 'right',
      sortable: true,
      render: (_, l) => (
        <span className="text-sm font-bold text-[#B42318]">
          {formatCurrency(l?.payoffAmount ?? 0)}
        </span>
      ),
    },
    {
      key: 'confirmationStatus',
      label: 'Payoff Confirmation',
      render: (val, l) => {
        const conf = l?.confirmationStatus || val || 'Unconfirmed';
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
              conf.includes('Confirmed') || conf.includes('Payoff')
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {conf}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (_, l) => (
        <Button
          size="sm"
          variant="outline"
          className="text-xs py-1 text-[#06244B]"
          onClick={() => openEditModal(l)}
        >
          <Edit className="w-3.5 h-3.5 mr-1" /> Audit &amp; Payoff
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PINavigationHeader
        activeCaseId={activeCaseId}
        onCaseChange={handleCaseChange}
        cases={cases}
        title="Healthcare Lien Register & Statutory Reductions"
        subtitle="Manage Medicare (CMS BCRC super-liens), Utah Medicaid statutory subrogation, ERISA self-funded private health plans, hospital liens (UCA § 38-7-1), and common fund fee reductions."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              icon={FileText}
              onClick={() => navigate('/personal-injury/settlement-calculator')}
            >
              Closing Statement
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={Plus}
              onClick={openAddModal}
            >
              Register New Lien
            </Button>
          </div>
        }
      />

      {unread.length > 0 && (
        <p role="alert" className="p-3 rounded border border-amber-300 bg-amber-50 text-xs text-amber-900">
          The liens of {unread.map((id) => cases.find((c) => c.id === id)?.matterNumber || 'this matter').join(', ')} could not be loaded. The totals below do not include them. Reload the page to try again.
        </p>
      )}

      {/* Top 3 Metric Ribbon */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title="Total Initial Asserted Liens"
          value={money(totalOriginal)}
          subtitle="Pre-audit asserted balances"
          icon={DollarSign}
        />
        <StatCard
          title="Total Negotiated Client Savings"
          value={money(totalSavings)}
          subtitle="Attorney common-fund reductions"
          icon={TrendingDown}
          trend={waiting ? undefined : { value: `${Math.round((totalSavings / (totalOriginal || 1)) * 100)}% Saved`, isPositive: true }}
          className="border-emerald-300 bg-emerald-50/20"
        />
        <StatCard
          title="Final Approved Payoff Total"
          value={money(totalPayoff)}
          subtitle="Disbursed from client settlement trust"
          icon={CheckCircle2}
          className="border-[#06244B]"
        />
      </div>

      {/* Main Table Card */}
      <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#D9D6CF]">
          <div>
            <h2 className="text-base font-serif font-bold text-[#06244B]">
              Registered Subrogation &amp; Healthcare Liens ({waiting ? '…' : filteredLiens.length})
            </h2>
            <p className="text-xs text-[#667085]">
              Mandatory statutory subrogation resolution before settlement disbursement.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#667085]" />
            <input
              type="text"
              placeholder="Search lien holder, status, case..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-xs pl-8 pr-3 py-1.5 rounded border border-[#D9D6CF] focus:outline-none focus:ring-1 focus:ring-[#A4432B] w-56 sm:w-72"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredLiens}
          pageSize={10}
          loading={waiting}
          loadingMessage="Loading liens…"
          emptyMessage="No healthcare liens found."
        />
      </div>

      {/* Reference: Utah Common Fund & Made-Whole Principles */}
      <div className="bg-[#F5F0E5]/60 p-4 rounded border border-[#D9D6CF] space-y-2 text-xs text-slate-800">
        <h4 className="font-serif font-bold text-xs text-[#06244B] uppercase tracking-wider flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#A4432B]" /> Common Fund &amp; Fee Apportionment Reference
        </h4>
        <p className="text-[11px] leading-relaxed text-[#667085]">
          Under equitable common-fund principles, lien apportionment or fee reductions depend on the specific subrogation plan, governing statute, and facts of the matter. Verify actual lien reduction terms with supervising counsel before finalizing settlement disbursements.
        </p>
      </div>

      {/* Add / Edit Modal */}
      <LienModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveLien}
        lien={selectedLien}
        cases={cases}
        defaultCaseId={activeCaseId === 'ALL' ? '' : activeCaseId}
      />
    </div>
  );
}

