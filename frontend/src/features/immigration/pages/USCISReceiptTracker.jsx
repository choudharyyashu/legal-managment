import React, { useState, useEffect, useCallback } from 'react';
import { Search, RefreshCw, CheckCircle, Clock, FileText, Plus, Edit3, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { immigrationService } from '../../../services/immigrationService';
import { localDay } from '../../../utils/formatDate';

export function USCISReceiptTracker() {
  const { matters = [] } = useMatters();
  const { addToast } = useToast();
  const [receiptNumber, setReceiptNumber] = useState('');
  const [receipts, setReceipts] = useState([]);
  const [activeTracking, setActiveTracking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newMatterId, setNewMatterId] = useState('');
  const [newReceiptNum, setNewReceiptNum] = useState('');
  const [newFormType, setNewFormType] = useState('I-130');
  const [newCenter, setNewCenter] = useState('National Benefits Center (IOE)');
  const [newFilingDate, setNewFilingDate] = useState(localDay());
  const [savingNew, setSavingNew] = useState(false);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editStatus, setEditStatus] = useState('');
  const [editBiometricsDate, setEditBiometricsDate] = useState('');
  const [editInterviewDate, setEditInterviewDate] = useState('');
  const [editRfeDueDate, setEditRfeDueDate] = useState('');
  const [editDecisionDate, setEditDecisionDate] = useState('');
  const [editServiceCenter, setEditServiceCenter] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const immigrationMatters = matters.filter((m) =>
    (m.practiceAreaName || m.practiceArea || '').toLowerCase().includes('immigration')
  );

  const loadAllReceipts = useCallback(async () => {
    const targets = immigrationMatters.length > 0 ? immigrationMatters : [];
    if (targets.length === 0) {
      setReceipts([]);
      return;
    }
    setLoading(true);
    try {
      const gathered = [];
      for (const m of targets) {
        const [immCase, matterReceipts] = await Promise.all([
          immigrationService.getImmigrationCase(m.id).catch(() => null),
          immigrationService.getReceipts(m.id).catch(() => []),
        ]);
        const list = Array.isArray(matterReceipts) ? matterReceipts : [];
        list.forEach((rec) => {
          gathered.push({
            ...rec,
            matterId: m.id,
            matterTitle: m.title,
            matterNumber: m.matterNumber,
            beneficiaryName: immCase?.beneficiaryName || m.clientName || 'Beneficiary',
            alienNumber: immCase?.alienRegistrationNum || 'Not on file',
            petitionerName: m.clientName || 'Petitioner',
            category: immCase?.visaCategory || 'Immigration Matter',
            assignedAttorneyName: m.assignedAttorneyName || m.leadAttorneyName || 'Assigned Counsel',
          });
        });
      }
      setReceipts(gathered);
      setActiveTracking((prev) => {
        if (!prev) return gathered[0] || null;
        return gathered.find((r) => r.receiptNumber === prev.receiptNumber) || gathered[0] || null;
      });
    } finally {
      setLoading(false);
    }
  }, [immigrationMatters.length]);

  useEffect(() => {
    loadAllReceipts();
  }, [loadAllReceipts]);

  useEffect(() => {
    if (immigrationMatters.length > 0 && !newMatterId) {
      setNewMatterId(immigrationMatters[0].id);
    }
  }, [immigrationMatters, newMatterId]);

  const handleLookup = (e) => {
    e.preventDefault();
    const q = receiptNumber.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!q) {
      addToast('Please enter a 13-character USCIS receipt number (e.g. IOE9821401928).', 'error');
      return;
    }
    const found = receipts.find(
      (r) => String(r.receiptNumber || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === q
    );
    if (found) {
      setActiveTracking(found);
      addToast(`Loaded live database record for USCIS receipt ${found.receiptNumber}.`, 'success');
    } else {
      addToast(`Receipt "${q}" is not yet logged in any active immigration matter. You can add it below.`, 'info');
    }
  };

  const handleRefresh = async () => {
    if (!activeTracking?.matterId) return;
    setIsRefreshing(true);
    try {
      await loadAllReceipts();
      addToast(`Synced live receipt record ${activeTracking.receiptNumber} from database.`, 'success');
    } catch {
      addToast('Failed to refresh USCIS receipt from database.', 'error');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreateReceipt = async (e) => {
    e.preventDefault();
    if (!newMatterId || !newReceiptNum.trim()) {
      addToast('Select an immigration matter and enter the USCIS receipt number.', 'error');
      return;
    }
    setSavingNew(true);
    try {
      const created = await immigrationService.createReceipt(newMatterId, {
        receiptNumber: newReceiptNum.trim().toUpperCase(),
        formType: newFormType,
        serviceCenter: newCenter,
        filingDate: newFilingDate,
        currentStatus: 'Case Was Received',
      });
      await loadAllReceipts();
      if (created?.receiptNumber) {
        setReceiptNumber(created.receiptNumber);
      }
      setNewReceiptNum('');
      setIsAddOpen(false);
      addToast(`USCIS receipt ${created?.receiptNumber || newReceiptNum} saved to matter database.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to save USCIS receipt.', 'error');
    } finally {
      setSavingNew(false);
    }
  };

  const openEditReceipt = () => {
    if (!activeTracking) return;
    setEditStatus(activeTracking.currentStatus || 'Case Was Received');
    setEditServiceCenter(activeTracking.serviceCenter || '');
    setEditBiometricsDate(activeTracking.biometricsDate ? String(activeTracking.biometricsDate).slice(0, 10) : '');
    setEditInterviewDate(activeTracking.interviewDate ? String(activeTracking.interviewDate).slice(0, 10) : '');
    setEditRfeDueDate(activeTracking.rfeDueDate ? String(activeTracking.rfeDueDate).slice(0, 10) : '');
    setEditDecisionDate(activeTracking.decisionDate ? String(activeTracking.decisionDate).slice(0, 10) : '');
    setIsEditOpen(true);
  };

  const handleUpdateReceipt = async (e) => {
    e.preventDefault();
    if (!activeTracking?.matterId || !activeTracking?.id) return;
    setSavingEdit(true);
    try {
      await immigrationService.updateReceipt(activeTracking.matterId, activeTracking.id, {
        currentStatus: editStatus.trim() || undefined,
        serviceCenter: editServiceCenter.trim() || undefined,
        biometricsDate: editBiometricsDate || null,
        interviewDate: editInterviewDate || null,
        rfeDueDate: editRfeDueDate || null,
        decisionDate: editDecisionDate || null,
      });
      await loadAllReceipts();
      setIsEditOpen(false);
      addToast(`Updated USCIS receipt ${activeTracking.receiptNumber}.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to update USCIS receipt.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteReceipt = async () => {
    if (!activeTracking?.matterId || !activeTracking?.id) return;
    if (!window.confirm(`Delete USCIS receipt ${activeTracking.receiptNumber}?`)) return;
    try {
      await immigrationService.deleteReceipt(activeTracking.matterId, activeTracking.id);
      setActiveTracking(null);
      setReceiptNumber('');
      await loadAllReceipts();
      addToast('USCIS receipt deleted from database.', 'info');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to delete USCIS receipt.', 'error');
    }
  };

  const formatDt = (val) => (val ? new Date(val).toISOString().split('T')[0] : 'Pending');

  const milestones = activeTracking
    ? [
        {
          id: 1,
          title: 'Case Received (Form I-797C)',
          desc: `Form ${activeTracking.formType} filed at ${activeTracking.serviceCenter || 'USCIS'}.`,
          date: formatDt(activeTracking.filingDate),
          done: Boolean(activeTracking.filingDate),
        },
        {
          id: 2,
          title: 'Biometrics Appointment',
          desc: activeTracking.biometricsDate ? 'Biometrics date recorded on docket.' : 'Awaiting ASC biometrics appointment notice.',
          date: formatDt(activeTracking.biometricsDate),
          done: Boolean(activeTracking.biometricsDate),
        },
        {
          id: 3,
          title: 'Interview / RFE Review',
          desc: activeTracking.rfeDueDate
            ? `RFE response due ${formatDt(activeTracking.rfeDueDate)}.`
            : activeTracking.interviewDate
            ? `Interview scheduled for ${formatDt(activeTracking.interviewDate)}.`
            : 'Under USCIS adjudication / review.',
          date: formatDt(activeTracking.interviewDate || activeTracking.rfeDueDate),
          done: Boolean(activeTracking.interviewDate),
        },
        {
          id: 4,
          title: 'Final Decision',
          desc: activeTracking.currentStatus || 'Pending final USCIS decision.',
          date: formatDt(activeTracking.decisionDate),
          done: Boolean(activeTracking.decisionDate),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="USCIS 13-Character Receipt Tracker"
        subtitle="Live database tracking for LIN, WAC, EAC, SRC, and IOE filings linked to active Immigration matters."
        breadcrumbs={[
          { label: 'Clients & Matters', to: '/matters' },
          { label: 'Immigration', to: '/immigration/cases' },
          { label: 'Receipt Tracker' }
        ]}
        actions={
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setIsAddOpen((v) => !v)}>
            Log USCIS Receipt
          </Button>
        }
      />

      {isAddOpen && (
        <form onSubmit={handleCreateReceipt} className="bg-white p-4 rounded-lg border border-[#06244B]/30 shadow-sm max-w-2xl space-y-3 text-xs">
          <div className="font-bold text-[#06244B]">Record Live USCIS Receipt in Matter Database</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Immigration Matter</label>
              <select
                value={newMatterId}
                onChange={(e) => setNewMatterId(e.target.value)}
                className="w-full p-2 border border-[#D9D6CF] rounded bg-white"
                required
              >
                <option value="">Select matter...</option>
                {immigrationMatters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.matterNumber} — {m.title}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Receipt Number (13 chars)"
              value={newReceiptNum}
              onChange={(e) => setNewReceiptNum(e.target.value)}
              placeholder="e.g. IOE9821401928"
              required
            />
            <Input
              label="Form Type"
              value={newFormType}
              onChange={(e) => setNewFormType(e.target.value)}
              placeholder="I-130, I-485, I-765..."
              required
            />
            <Input
              label="Filing Date"
              type="date"
              value={newFilingDate}
              onChange={(e) => setNewFilingDate(e.target.value)}
              required
            />
          </div>
          <Input
            label="Service Center"
            value={newCenter}
            onChange={(e) => setNewCenter(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" type="button" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={savingNew}>
              {savingNew ? 'Saving...' : 'Save Receipt Record'}
            </Button>
          </div>
        </form>
      )}

      {/* Search Bar Container */}
      <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm max-w-2xl">
        <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="flex-1">
            <Input
              label="Search Stored USCIS Receipt Number"
              value={receiptNumber}
              onChange={(e) => setReceiptNumber(e.target.value)}
              placeholder="e.g. IOE9821401928, LIN2690150234"
              required
            />
          </div>
          <Button type="submit" variant="primary" icon={Search}>
            Find Receipt
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t border-slate-100">
          <span className="text-[10px] uppercase font-bold text-[#667085] mr-1">Tracked DB Receipts ({receipts.length}):</span>
          {loading ? (
            <span className="text-[11px] text-[#667085]">Loading...</span>
          ) : receipts.length === 0 ? (
            <span className="text-[11px] text-[#667085]">No USCIS receipt numbers logged yet.</span>
          ) : (
            receipts.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => { setReceiptNumber(r.receiptNumber); setActiveTracking(r); }}
                className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                  activeTracking?.id === r.id
                    ? 'bg-[#06244B] text-white border-[#06244B]'
                    : 'bg-slate-50 text-[#06244B] border-[#D9D6CF] hover:bg-[#F5F0E5]'
                }`}
              >
                {r.receiptNumber} ({r.formType})
              </button>
            ))
          )}
        </div>
      </div>

      {/* Case Overview Card */}
      {activeTracking && (
        <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
          <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-bold text-[#06244B]">
                  {activeTracking.receiptNumber}
                </span>
                <span className="text-xs bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded border border-emerald-300">
                  {activeTracking.currentStatus}
                </span>
              </div>
              <span className="text-xs text-[#667085] block mt-0.5">
                Form <strong>{activeTracking.formType}</strong> • Service Center: <strong>{activeTracking.serviceCenter || 'USCIS'}</strong> • Matter: <strong>{activeTracking.matterNumber}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                icon={Edit3}
                onClick={openEditReceipt}
              >
                Edit Status
              </Button>
              <Button
                size="sm"
                variant="outline"
                icon={Trash2}
                onClick={handleDeleteReceipt}
                className="text-rose-700 border-rose-200 hover:bg-rose-50"
              >
                Delete
              </Button>
              <Button
                size="sm"
                variant="outline"
                icon={RefreshCw}
                onClick={handleRefresh}
                disabled={isRefreshing}
              >
                {isRefreshing ? 'Refreshing...' : 'Refresh from DB'}
              </Button>
            </div>
          </div>

          {isEditOpen && (
            <form onSubmit={handleUpdateReceipt} className="p-4 bg-white border-b border-[#D9D6CF] space-y-3 text-xs">
              <div className="font-bold text-[#06244B]">Update USCIS Receipt Status &amp; Milestones</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input label="Current USCIS Status *" value={editStatus} onChange={(e) => setEditStatus(e.target.value)} required />
                <Input label="Service Center" value={editServiceCenter} onChange={(e) => setEditServiceCenter(e.target.value)} />
                <Input label="Biometrics Date" type="date" value={editBiometricsDate} onChange={(e) => setEditBiometricsDate(e.target.value)} />
                <Input label="Interview Date" type="date" value={editInterviewDate} onChange={(e) => setEditInterviewDate(e.target.value)} />
                <Input label="RFE Due Date" type="date" value={editRfeDueDate} onChange={(e) => setEditRfeDueDate(e.target.value)} />
                <Input label="Decision Date" type="date" value={editDecisionDate} onChange={(e) => setEditDecisionDate(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" type="button" onClick={() => setIsEditOpen(false)}>Cancel</Button>
                <Button size="sm" variant="primary" type="submit" disabled={savingEdit}>
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          )}

          <div className="p-5 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[#667085] font-bold block uppercase text-[10px]">Beneficiary Foreign National:</span>
                <span className="font-bold text-sm text-[#06244B] block">{activeTracking.beneficiaryName}</span>
                <span className="text-[11px] text-[#667085]">A-Number: {activeTracking.alienNumber}</span>
              </div>
              <div>
                <span className="text-[#667085] font-bold block uppercase text-[10px]">Petitioner / Sponsor:</span>
                <span className="font-bold text-sm text-[#06244B] block">{activeTracking.petitionerName}</span>
                <span className="text-[11px] text-[#667085]">Category: {activeTracking.category}</span>
              </div>
              <div>
                <span className="text-[#667085] font-bold block uppercase text-[10px]">Responsible Firm Counsel:</span>
                <span className="font-bold text-sm text-[#06244B] block">{activeTracking.assignedAttorneyName}</span>
                <span className="text-[11px] text-[#667085] flex items-center gap-1"><FileText className="w-3 h-3" /> {activeTracking.matterTitle}</span>
              </div>
            </div>

            <div>
              <span className="font-bold text-xs uppercase text-[#06244B] block mb-3">
                Adjudication Milestone Timeline (Live Matter Record):
              </span>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {milestones.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-lg border text-xs space-y-1 relative ${
                      m.done ? 'border-emerald-300 bg-emerald-50/40' : 'border-[#D9D6CF] bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[10px] uppercase text-[#667085]">
                        Milestone {m.id}
                      </span>
                      {m.done ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-[#667085]" />}
                    </div>
                    <div className="font-bold text-sm text-[#06244B]">{m.title}</div>
                    <div className="text-[11px] text-[#667085] leading-relaxed">{m.desc}</div>
                    <div className="text-[10px] font-semibold text-[#06244B] pt-1">{m.date}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

