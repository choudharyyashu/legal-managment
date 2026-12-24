import React, { useState } from 'react';
import {
  Stethoscope,
  Plus,
  Search,
  Edit,
  DollarSign,
  FileText,
  Calendar,
  Building,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  FileCheck2,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { PINavigationHeader } from '../components/PINavigationHeader';
import { MedicalProviderModal } from '../components/MedicalProviderModal';
import { RecordSignatureModal } from '../components/RecordSignatureModal';
import { UpdateRequestStatusModal } from '../components/UpdateRequestStatusModal';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { StatCard } from '../../../components/shared/StatCard';
import { piService } from '../../../services/piService';
import { documentService } from '../../../services/documentService';
import { formatCurrency } from '../../../utils/formatCurrency';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { matchesPracticeArea } from '../../../data/practiceAreas';

export function MedicalTreatment() {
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
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeCaseId, setActiveCaseId] = useState(() => activeMatter?.id || (cases[0]?.id || 'ALL'));
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [targetProviderForModal, setTargetProviderForModal] = useState(null);
  const [treatmentBills, setTreatmentBills] = useState([]);
  const [treatmentTotals, setTreatmentTotals] = useState({ billed: 0, paid: 0, adjusted: 0, balance: 0 });
  const [newBillForm, setNewBillForm] = useState({ providerId: '', accountNumber: '', serviceCategory: '', totalBilled: '', treatmentStatus: 'ACTIVE' });
  const [paymentModalBill, setPaymentModalBill] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ transactionType: 'PAYMENT', paymentSource: 'HEALTH_INSURANCE', amount: '', paymentDate: new Date().toISOString().split('T')[0], checkOrReferenceNumber: '' });
  const [savingBill, setSavingBill] = useState(false);

  const handleOpenSignatureModal = (provider) => {
    setTargetProviderForModal(provider);
    setIsSignatureModalOpen(true);
  };

  const handleOpenStatusModal = (provider) => {
    setTargetProviderForModal(provider);
    setIsStatusModalOpen(true);
  };

  const handleProviderUpdated = (updatedProvider) => {
    setProviders((prev) => {
      return prev.map((p) =>
        p.id === updatedProvider.id ? { ...p, ...updatedProvider } : p
      );
    });
  };

  const normalizeProvider = (p) => {
    const firstReq = Array.isArray(p?.recordRequests) && p.recordRequests.length > 0 ? p.recordRequests[0] : null;
    const authSigned = Boolean(firstReq?.authorizationSigned ?? p?.authorizationSigned);
    return {
      ...p,
      requestId: firstReq?.id || p?.requestId || p?.id,
      recordRequestId: firstReq?.id || p?.recordRequestId || p?.id,
      recordsStatus: firstReq?.status || p?.recordsStatus || 'Drafted',
      authorizationSigned: authSigned,
      authorizations: authSigned ? 'Signed' : (p?.authorizations || ''),
    };
  };

  React.useEffect(() => {
    if (activeMatter?.id) {
      setActiveCaseId(activeMatter.id);
    }
  }, [activeMatter?.id]);

  const loadBills = React.useCallback((matterId) => {
    if (!matterId || matterId === 'ALL') {
      setTreatmentBills([]);
      setTreatmentTotals({ billed: 0, paid: 0, adjusted: 0, balance: 0 });
      return;
    }
    piService.getTreatmentBills(matterId)
      .then((res) => {
        setTreatmentBills(Array.isArray(res?.bills) ? res.bills : []);
        setTreatmentTotals(res?.totals || { billed: 0, paid: 0, adjusted: 0, balance: 0 });
      })
      .catch(() => {
        setTreatmentBills([]);
        setTreatmentTotals({ billed: 0, paid: 0, adjusted: 0, balance: 0 });
      });
  }, []);

  React.useEffect(() => {
    let isMounted = true;
    if (activeCaseId && activeCaseId !== 'ALL') {
      setLoading(true);
      piService.getProviders(activeCaseId)
        .then((res) => {
          if (isMounted) {
            const list = Array.isArray(res) ? res : (res?.providers || (res ? [res] : []));
            setProviders(list.map(normalizeProvider));
          }
        })
        .catch((err) => {
          console.warn('Could not load medical providers from API:', err?.message);
          if (isMounted) setProviders([]);
        })
        .finally(() => {
          if (isMounted) setLoading(false);
        });
      loadBills(activeCaseId);
    } else {
      setProviders([]);
      setTreatmentBills([]);
      setTreatmentTotals({ billed: 0, paid: 0, adjusted: 0, balance: 0 });
    }
    return () => { isMounted = false; };
  }, [activeCaseId, loadBills]);

  const handleCaseChange = (newCaseId) => {
    setActiveCaseId(newCaseId);
    if (newCaseId !== 'ALL') {
      setActiveMatter(newCaseId);
    }
  };

  const filteredProviders = providers.filter((p) => {
    if (!p) return false;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      searchQuery === '' ||
      p.providerName?.toLowerCase().includes(q) ||
      p.providerType?.toLowerCase().includes(q) ||
      p.recordsStatus?.toLowerCase().includes(q);
    const matchesCase = activeCaseId === 'ALL' || p.matterId === activeCaseId;
    return matchesSearch && matchesCase;
  });

  // Calculate overall financial totals across filtered providers or live treatment bills register
  const totalOriginalBills = treatmentBills.length > 0 ? Number(treatmentTotals.billed || 0) : filteredProviders.reduce((sum, p) => sum + (p.bills?.originalBill || 0), 0);
  const totalInsurancePaid = treatmentBills.length > 0 ? Number(treatmentTotals.paid || 0) : filteredProviders.reduce((sum, p) => sum + (p.bills?.insurancePaid || 0), 0);
  const totalOutstanding = treatmentBills.length > 0 ? Number(treatmentTotals.balance || 0) : filteredProviders.reduce((sum, p) => sum + (p.bills?.outstandingBalance || 0), 0);

  const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}/.test(String(v || ''));

  const handleSaveProvider = async (savedRecord) => {
    if (selectedProvider?.id) {
      const targetMatterId = savedRecord.matterId || selectedProvider.matterId || activeCaseId;
      try {
        const res = await piService.updateProvider(targetMatterId, selectedProvider.id, {
          providerName: savedRecord.providerName,
          providerType: savedRecord.providerType || null,
          facilityAddress: savedRecord.facilityAddress || null,
          phone: savedRecord.phone || null,
          fax: savedRecord.fax || null,
          email: savedRecord.email || null,
          treatmentStartDate: isIsoDate(savedRecord.treatmentStartDate) ? savedRecord.treatmentStartDate : null,
          treatmentEndDate: isIsoDate(savedRecord.treatmentEndDate) ? savedRecord.treatmentEndDate : null,
          notes: savedRecord.treatmentNotes || null,
        });
        const updated = normalizeProvider({ ...selectedProvider, ...savedRecord, ...res });
        setProviders((prev) => prev.map((p) => (p.id === selectedProvider.id ? updated : p)));
        addToast('Medical provider updated (pending drafts marked out of date).', 'success');
      } catch (err) {
        addToast(err?.message || 'Failed to update medical provider.', 'error');
      }
      return;
    }
    try {
      let created = savedRecord;
      if (savedRecord.matterId) {
        const res = await piService.addProvider(savedRecord.matterId, savedRecord);
        if (res) created = normalizeProvider({ ...savedRecord, ...res });
      }
      setProviders((prev) => [created, ...prev]);
      addToast('Medical provider saved to database.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to save medical provider.', 'error');
      return;
    }

    // Event-Driven Auto Draft Triggers (Phase 4)
    if (savedRecord.matterId && savedRecord.providerName) {
      // 1. Provider Added Trigger: Document 113 (Records Request) & 112 (Authorization)
      documentService
        .triggerDocumentEvent('pi.provider.added', savedRecord.matterId, {
          providerName: savedRecord.providerName,
          providerType: savedRecord.providerType,
          treatmentDates: savedRecord.dateOfService,
          recordsStatus: savedRecord.recordsStatus,
          requestRecords: true,
          requestAuthorization: true,
        })
        .then((res) => {
          if (res?.draftsCreated?.length > 0) {
            const titles = res.draftsCreated.map((d) => d.title).join(', ');
            addToast(`Auto-drafts created: ${titles}`, 'info');
          }
        })
        .catch(() => {});

      // 2. Incomplete / Deficient Records Trigger: Document 116 (Incomplete Medical Records Follow-up)
      if (
        savedRecord.recordsStatus === 'Deficient / Missing Billing Ledger' ||
        savedRecord.recordsStatus === 'Missing / Overdue' ||
        savedRecord.recordsStatus?.toLowerCase().includes('deficient') ||
        savedRecord.recordsStatus?.toLowerCase().includes('missing') ||
        savedRecord.recordsStatus?.toLowerCase().includes('incomplete')
      ) {
        documentService
          .triggerDocumentEvent('pi.missing.records', savedRecord.matterId, {
            providerName: savedRecord.providerName,
            requestDate: savedRecord.dateOfService,
            daysOverdue: 30,
            outstandingRecords: savedRecord.outstandingRecords
              ? [savedRecord.outstandingRecords]
              : ['Billing Itemized Ledger', 'Operative & Diagnostic Reports'],
            followUpNotes: savedRecord.outstandingRecords || 'Incomplete packet received from provider.',
          })
          .then((res) => {
            if (res?.draftsCreated?.length > 0) {
              addToast(`Incomplete records follow-up created: ${res.draftsCreated[0].title}`, 'warning');
            }
          })
          .catch(() => {});
      }
    }
  };

  const handleCreateTreatmentBill = async (e) => {
    e.preventDefault();
    if (!activeCaseId || activeCaseId === 'ALL' || !newBillForm.providerId || !newBillForm.totalBilled) return;
    setSavingBill(true);
    try {
      await piService.createTreatmentBill(activeCaseId, {
        providerId: newBillForm.providerId,
        accountNumber: newBillForm.accountNumber.trim() || undefined,
        serviceCategory: newBillForm.serviceCategory.trim() || undefined,
        totalBilled: Number(newBillForm.totalBilled),
        treatmentStatus: newBillForm.treatmentStatus || 'ACTIVE',
      });
      setNewBillForm({ providerId: '', accountNumber: '', serviceCategory: '', totalBilled: '', treatmentStatus: 'ACTIVE' });
      loadBills(activeCaseId);
      addToast('Treatment bill recorded in provider register (non-GL).', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to record treatment bill.', 'error');
    } finally {
      setSavingBill(false);
    }
  };

  const handleAddBillPayment = async (e) => {
    e.preventDefault();
    if (!activeCaseId || !paymentModalBill?.id || !paymentForm.amount) return;
    setSavingBill(true);
    try {
      await piService.addTreatmentBillPayment(activeCaseId, paymentModalBill.id, {
        transactionType: paymentForm.transactionType,
        paymentSource: paymentForm.paymentSource,
        amount: Number(paymentForm.amount),
        paymentDate: paymentForm.paymentDate,
        checkOrReferenceNumber: paymentForm.checkOrReferenceNumber.trim() || undefined,
      });
      setPaymentModalBill(null);
      setPaymentForm({ transactionType: 'PAYMENT', paymentSource: 'HEALTH_INSURANCE', amount: '', paymentDate: new Date().toISOString().split('T')[0], checkOrReferenceNumber: '' });
      loadBills(activeCaseId);
      addToast('Provider bill payment/adjustment recorded.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to record payment/adjustment.', 'error');
    } finally {
      setSavingBill(false);
    }
  };

  const handleReverseBillPayment = async (billId, paymentId) => {
    if (!activeCaseId || savingBill) return;
    const reason = window.prompt('Enter reversal reason (minimum 10 characters):');
    if (!reason || reason.trim().length < 10) {
      if (reason !== null) addToast('Reversal reason must be at least 10 characters.', 'error');
      return;
    }
    setSavingBill(true);
    try {
      await piService.reverseTreatmentBillPayment(activeCaseId, billId, paymentId, reason.trim());
      loadBills(activeCaseId);
      addToast('Treatment bill payment reversed.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to reverse payment.', 'error');
    } finally {
      setSavingBill(false);
    }
  };

  const openAddModal = () => {
    setSelectedProvider(null);
    setIsModalOpen(true);
  };

  const openEditModal = (p) => {
    setSelectedProvider(p);
    setIsModalOpen(true);
  };

  const columns = [
    {
      key: 'providerName',
      label: 'Medical Facility & Specialty',
      sortable: true,
      render: (val, p) => (
        <div>
          <span className="font-bold text-[#06244B] flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-[#A4432B]" />
            {p?.providerName || val || 'Not Available'}
          </span>
          <span className="text-[11px] text-[#667085] block">{p?.providerType || 'General Medical'}</span>
        </div>
      ),
    },
    {
      key: 'dateOfService',
      label: 'Dates of Service & Care Status',
      render: (val, p) => (
        <div>
          <span className="text-xs font-semibold text-slate-800 flex items-center gap-1">
            <Calendar className="w-3 h-3 text-slate-400" />
            {p?.dateOfService || val || 'Not Available'}
          </span>
          <span className="inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
            {p?.treatmentStatus || 'Ongoing'}
          </span>
        </div>
      ),
    },
    {
      key: 'recordsStatus',
      label: 'Medical Records Request & Auth (112/113)',
      render: (val, p) => {
        const status = p?.recordsStatus || val || 'Drafted';
        const isSigned = Boolean(
          p?.authorizationSigned ||
            p?.authorizations?.toLowerCase().includes('signed')
        );
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                  status.includes('Received')
                    ? 'bg-emerald-100 text-emerald-800'
                    : status.includes('Sent')
                    ? 'bg-blue-100 text-blue-800'
                    : status.includes('Ready')
                    ? 'bg-purple-100 text-purple-800'
                    : status.includes('Incomplete')
                    ? 'bg-red-100 text-red-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {status}
              </span>
              <button
                type="button"
                onClick={() => handleOpenStatusModal(p)}
                className="text-[10px] text-[#06244B] hover:text-[#A4432B] font-semibold underline cursor-pointer"
                title="Update Document 113 records request lifecycle status"
              >
                Change
              </button>
            </div>

            <div className="flex items-center gap-1 text-[10px]">
              {isSigned ? (
                <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span className="truncate max-w-[140px]">{p?.authorizations || 'Auth Signed'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <span className="text-amber-700 font-medium">Auth Unsigned</span>
                  <button
                    type="button"
                    onClick={() => handleOpenSignatureModal(p)}
                    className="text-[#A4432B] hover:underline font-bold"
                  >
                    [Record Sig]
                  </button>
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'originalBill',
      label: 'Original Bill',
      align: 'right',
      sortable: true,
      render: (_, p) => (
        <span className="font-semibold text-slate-900">
          {formatCurrency(p?.bills?.originalBill || 0)}
        </span>
      ),
    },
    {
      key: 'insurancePaid',
      label: 'Insurance / PIP Paid',
      align: 'right',
      render: (_, p) => (
        <span className="text-emerald-700 font-medium">
          {formatCurrency(p?.bills?.insurancePaid || 0)}
        </span>
      ),
    },
    {
      key: 'outstandingBalance',
      label: 'Outstanding Balance',
      align: 'right',
      sortable: true,
      render: (_, p) => (
        <div>
          <span className="font-bold text-[#B42318] block">
            {formatCurrency(p?.bills?.outstandingBalance || 0)}
          </span>
          <span className="text-[10px] text-slate-500 block truncate max-w-[120px]">
            {p?.bills?.paymentStatus || 'Pending'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (_, p) => (
        <div className="flex items-center justify-end gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            className="text-[11px] py-1 px-2 text-[#06244B] border-slate-300 hover:bg-slate-50"
            onClick={() => handleOpenSignatureModal(p)}
            title="Record Document 112 Medical Authorization signature evidence"
          >
            <FileCheck2 className="w-3 h-3 mr-1 text-[#A4432B]" /> Sign Auth
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="text-[11px] py-1 px-2 text-[#06244B] border-slate-300 hover:bg-slate-50"
            onClick={() => handleOpenStatusModal(p)}
            title="Update Document 113 records request status & 30-day turnaround follow-up"
          >
            <Send className="w-3 h-3 mr-1 text-[#06244B]" /> Status
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="text-[11px] py-1 px-2 text-[#06244B]"
            onClick={() => openEditModal(p)}
          >
            <Edit className="w-3 h-3 mr-1" /> Edit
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
        title="Medical Treatment & Records Workspace"
        subtitle="Medical provider directory, date-of-service chronologies, HIPAA authorization tracking, certified medical records requests, and master billing ledger."
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={Plus}
            onClick={openAddModal}
          >
            Add Medical Provider
          </Button>
        }
      />

      {/* Financial Summary Top Ribbon */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title="Total Billed Medical Charges"
          value={formatCurrency(totalOriginalBills)}
          subtitle={`${filteredProviders.length} Documented Providers`}
          icon={Receipt}
        />
        <StatCard
          title="Insurance / PIP Paid to Date"
          value={formatCurrency(totalInsurancePaid)}
          subtitle="No-Fault & Private Health"
          icon={CheckCircle2}
          trend={{ value: 'Credits Applied', isPositive: true }}
        />
        <StatCard
          title="Remaining Medical Balance / Liens"
          value={formatCurrency(totalOutstanding)}
          subtitle="Subject to Settlement Lien Payoff"
          icon={DollarSign}
          className="border-red-200"
        />
      </div>

      {/* Main Table Card */}
      <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#D9D6CF]">
          <div>
            <h2 className="text-base font-serif font-bold text-[#06244B]">
              Medical Providers &amp; Treatment Ledger ({filteredProviders.length})
            </h2>
            <p className="text-xs text-[#667085]">
              Every treating hospital, surgeon, physical therapist, and diagnostic imaging clinic.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#667085]" />
            <input
              type="text"
              placeholder="Search provider, specialty, records..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-xs pl-8 pr-3 py-1.5 rounded border border-[#D9D6CF] focus:outline-none focus:ring-1 focus:ring-[#A4432B] w-56 sm:w-72"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredProviders}
          pageSize={10}
          emptyMessage="No medical providers found."
        />
      </div>

      {activeCaseId && activeCaseId !== 'ALL' && (
        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <div>
              <h2 className="text-base font-serif font-bold text-[#06244B]">
                Treatment Billing Register ({treatmentBills.length})
              </h2>
              <p className="text-xs text-[#667085]">
                Tracks medical provider bills, PIP/MedPay/health insurer payments, adjustments, and reversals (kept separate from firm trust/GL).
              </p>
            </div>
            <div className="text-xs font-mono text-[#06244B] flex flex-wrap gap-3">
              <span>Billed: <strong>{formatCurrency(treatmentTotals.billed || 0)}</strong></span>
              <span>Paid: <strong className="text-emerald-700">{formatCurrency(treatmentTotals.paid || 0)}</strong></span>
              <span>Adjusted: <strong>{formatCurrency(treatmentTotals.adjusted || 0)}</strong></span>
              <span>Balance: <strong className="text-[#B42318]">{formatCurrency(treatmentTotals.balance || 0)}</strong></span>
            </div>
          </div>

          <form onSubmit={handleCreateTreatmentBill} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end bg-slate-50 p-3 rounded border border-slate-200 text-xs">
            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">Provider *</label>
              <select
                required
                value={newBillForm.providerId}
                onChange={(e) => setNewBillForm({ ...newBillForm, providerId: e.target.value })}
                className="w-full p-1.5 border border-[#D9D6CF] rounded bg-white"
              >
                <option value="">Select medical provider...</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.providerName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Account #</label>
              <input
                type="text"
                placeholder="Optional"
                value={newBillForm.accountNumber}
                onChange={(e) => setNewBillForm({ ...newBillForm, accountNumber: e.target.value })}
                className="w-full p-1.5 border border-[#D9D6CF] rounded bg-white"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Total Billed ($) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={newBillForm.totalBilled}
                onChange={(e) => setNewBillForm({ ...newBillForm, totalBilled: e.target.value })}
                className="w-full p-1.5 border border-[#D9D6CF] rounded bg-white"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Status</label>
              <select
                value={newBillForm.treatmentStatus}
                onChange={(e) => setNewBillForm({ ...newBillForm, treatmentStatus: e.target.value })}
                className="w-full p-1.5 border border-[#D9D6CF] rounded bg-white"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="CONCLUDED">CONCLUDED</option>
                <option value="DISCHARGED">DISCHARGED</option>
                <option value="RELEASED">RELEASED</option>
              </select>
            </div>
            <Button size="sm" variant="primary" type="submit" disabled={savingBill || providers.length === 0}>
              {savingBill ? 'Saving...' : 'Add Bill'}
            </Button>
          </form>

          {treatmentBills.length === 0 ? (
            <p className="text-xs text-[#667085] text-center py-4">No provider treatment bills recorded for this matter yet.</p>
          ) : (
            <div className="space-y-3">
              {treatmentBills.map((bill) => (
                <div key={bill.id} className="p-3 rounded border border-[#D9D6CF] bg-white space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#06244B]">{bill.provider?.providerName || 'Provider'}</span>
                      <span className="ml-2 text-[#667085]">Acct: {bill.accountNumber || '—'}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold">{bill.treatmentStatus || 'ACTIVE'}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono">
                      <span>Billed: {formatCurrency(bill.totalBilled)}</span>
                      <span className="text-[#B42318] font-bold">Balance: {formatCurrency(bill.currentBalance ?? bill.balance ?? 0)}</span>
                      <Button size="sm" variant="outline" onClick={() => setPaymentModalBill(bill)}>
                        Record Payment / Adj
                      </Button>
                    </div>
                  </div>
                  {Array.isArray(bill.payments) && bill.payments.length > 0 && (
                    <div className="pl-3 border-l-2 border-slate-200 space-y-1">
                      {bill.payments.map((pmt) => (
                        <div key={pmt.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                          <span>
                            <strong>{pmt.transactionType}</strong> ({pmt.paymentSource}) — {formatCurrency(pmt.amount)} on {String(pmt.paymentDate || '').split('T')[0]}
                            {pmt.checkOrReferenceNumber ? ` • Ref ${pmt.checkOrReferenceNumber}` : ''}
                          </span>
                          {pmt.transactionType !== 'REVERSAL' && (
                            <button
                              type="button"
                              onClick={() => handleReverseBillPayment(bill.id, pmt.id)}
                              className="text-rose-700 font-semibold hover:underline"
                            >
                              Reverse
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {paymentModalBill && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-5 space-y-3 shadow-xl text-xs">
            <h3 className="text-base font-bold text-[#06244B]">
              Record Bill Payment / Adjustment — {paymentModalBill.provider?.providerName || 'Provider'}
            </h3>
            <form onSubmit={handleAddBillPayment} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold block mb-1">Type</label>
                  <select
                    value={paymentForm.transactionType}
                    onChange={(e) => setPaymentForm({ ...paymentForm, transactionType: e.target.value })}
                    className="w-full p-2 border border-[#D9D6CF] rounded"
                  >
                    <option value="PAYMENT">PAYMENT</option>
                    <option value="ADJUSTMENT">ADJUSTMENT</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Source</label>
                  <select
                    value={paymentForm.paymentSource}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentSource: e.target.value })}
                    className="w-full p-2 border border-[#D9D6CF] rounded"
                  >
                    <option value="HEALTH_INSURANCE">HEALTH_INSURANCE</option>
                    <option value="PIP">PIP</option>
                    <option value="MEDPAY">MEDPAY</option>
                    <option value="CLIENT">CLIENT</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Amount ($) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                    className="w-full p-2 border border-[#D9D6CF] rounded"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Payment Date *</label>
                  <input
                    type="date"
                    required
                    value={paymentForm.paymentDate}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentDate: e.target.value })}
                    className="w-full p-2 border border-[#D9D6CF] rounded"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold block mb-1">Check / Reference #</label>
                <input
                  type="text"
                  value={paymentForm.checkOrReferenceNumber}
                  onChange={(e) => setPaymentForm({ ...paymentForm, checkOrReferenceNumber: e.target.value })}
                  className="w-full p-2 border border-[#D9D6CF] rounded"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <Button size="sm" variant="outline" type="button" onClick={() => setPaymentModalBill(null)}>Cancel</Button>
                <Button size="sm" variant="primary" type="submit" disabled={savingBill}>{savingBill ? 'Saving...' : 'Save Entry'}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      <MedicalProviderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveProvider}
        provider={selectedProvider}
        cases={cases}
        defaultCaseId={activeCaseId === 'ALL' ? '' : activeCaseId}
      />

      {/* Document 112: Record Signature Evidence Modal */}
      <RecordSignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        provider={targetProviderForModal}
        matter={cases.find((c) => c.id === targetProviderForModal?.matterId) || activeMatter}
        onSignatureRecorded={handleProviderUpdated}
      />

      {/* Document 113: Update Request Status Modal */}
      <UpdateRequestStatusModal
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        provider={targetProviderForModal}
        matter={cases.find((c) => c.id === targetProviderForModal?.matterId) || activeMatter}
        onStatusUpdated={handleProviderUpdated}
        onOpenSignatureModal={handleOpenSignatureModal}
      />
    </div>
  );
}

