import React, { useState, useEffect } from 'react';
import { Landmark, FileSpreadsheet, DollarSign, Plus, CheckCircle, AlertTriangle, UserPlus, FileEdit, Printer } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { formatMoney } from '../../../components/shared/RecordPanel';
import { printList } from '../../../utils/printList';
import { Button } from '../../../components/ui/Button';
import { useMatters } from '../../../context/MatterContext';
import { OpenMatterNotice } from '../../../components/shared/OpenMatterNotice';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { useToast } from '../../../components/ui/Toast';
import { AddCreditorModal } from '../components/AddCreditorModal';
import { AmendedSchedulesModal } from '../components/AmendedSchedulesModal';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { bankruptcyService } from '../../../services/bankruptcyService';

export function BankruptcySchedulesLedger() {
  const { matters } = useMatters();
  const { addToast } = useToast();
  const bankruptcyMatters = (matters || []).filter(
    (m) => m.practiceAreaId === 'pa-bk' || m.practiceAreaName?.toLowerCase().includes('bankruptcy')
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(bankruptcyMatters);
  const activeMatterId = selectedCaseId || bankruptcyMatters[0]?.id || '';
  const [activeTab, setActiveTab] = useState('AB'); // 'AB', 'D', 'EF', 'IJ'
  const [schedulesMap, setSchedulesMap] = useState({});
  const [isAddCreditorOpen, setIsAddCreditorOpen] = useState(false);
  const [editingCreditor, setEditingCreditor] = useState(null);
  const [isAddAssetOpen, setIsAddAssetOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState(null);
  const [assetScheduleCode, setAssetScheduleCode] = useState('A/B');
  const [assetDesc, setAssetDesc] = useState('');
  const [assetVal, setAssetVal] = useState('');
  const [assetExempt, setAssetExempt] = useState('');
  const [assetLaw, setAssetLaw] = useState('');
  const [isAddIJOpen, setIsAddIJOpen] = useState(false);
  const [editingIJId, setEditingIJId] = useState(null);
  const [ijCode, setIjCode] = useState('I');
  const [ijDesc, setIjDesc] = useState('');
  const [ijAmount, setIjAmount] = useState('');
  const [isAmendModalOpen, setIsAmendModalOpen] = useState(false);

  const loadBankruptcySchedules = React.useCallback(async (matterId) => {
    if (!matterId) return;
    try {
      const bkCase = await bankruptcyService.getBankruptcyCase(matterId);
      if (bkCase) {
        const rawSchedules = Array.isArray(bkCase.schedules) ? bkCase.schedules : [];
        const scheduleAB = rawSchedules
          .filter((s) => ['A/B', 'C', 'G', 'H'].includes(s.scheduleCode))
          .map((s) => ({
            id: s.id,
            category: s.scheduleCode || 'A/B',
            description: s.description,
            value: Number(s.valueAmount || 0),
            exemptAmount: Number(s.exemptAmount || 0),
            law: s.statutoryExemptionLaw || '',
          }));
        const scheduleIItems = rawSchedules
          .filter((s) => s.scheduleCode === 'I')
          .map((s) => ({ id: s.id, description: s.description, amount: Number(s.valueAmount || 0) }));
        const scheduleJItems = rawSchedules
          .filter((s) => s.scheduleCode === 'J')
          .map((s) => ({ id: s.id, description: s.description, amount: Number(s.valueAmount || 0) }));
        const allCreditors = Array.isArray(bkCase.creditors) ? bkCase.creditors : [];
        const scheduleD = allCreditors
          .filter((c) => c.scheduleCode === 'D' || (String(c.claimType || '').toLowerCase().includes('secured') && !String(c.claimType || '').toLowerCase().includes('unsecured')))
          .map((c) => {
            const total = Number(c.claimAmount || 0);
            const colVal = Number(c.collateralValue || total);
            const securedPortion = Math.min(total, colVal);
            return {
              id: c.id,
              creditor: c.creditorName,
              address: [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ') || 'On file',
              collateral: c.collateralDescription || 'Secured Collateral',
              accountNum: c.accountNumber || '—',
              claimAmount: total,
              securedPortion,
              unsecuredPortion: Math.max(0, total - securedPortion),
            };
          });
        const scheduleEF = allCreditors
          .filter((c) => c.scheduleCode === 'E/F' || (!String(c.claimType || '').toLowerCase().includes('secured') || String(c.claimType || '').toLowerCase().includes('unsecured')))
          .map((c) => ({
            id: c.id,
            priority: c.claimType || 'Non-Priority General Unsecured',
            creditor: c.creditorName,
            address: [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ') || 'On file',
            accountNum: c.accountNumber || '—',
            natureOfDebt: c.collateralDescription || (c.isNoticeOnly ? 'Notice Only' : 'Scheduled Claim'),
            claimAmount: Number(c.claimAmount || 0),
            isNoticeOnly: c.isNoticeOnly,
          }));
        const totalIncome = scheduleIItems.reduce((sum, x) => sum + x.amount, 0);
        const totalExpenses = scheduleJItems.reduce((sum, x) => sum + x.amount, 0);
        setSchedulesMap((prev) => ({
          ...prev,
          [matterId]: {
            recordedTotals: bkCase.recordedTotals || null,
            scheduleAB,
            scheduleD,
            scheduleEF,
            scheduleIItems,
            scheduleJItems,
            totalIncome,
            totalExpenses,
            netDisposable: totalIncome - totalExpenses,
          },
        }));
      }
    } catch {
      // Leave empty map if no bankruptcy profile exists yet
    }
  }, []);

  useEffect(() => {
    if (activeMatterId) {
      if (!selectedCaseId) setSelectedCaseId(activeMatterId);
      loadBankruptcySchedules(activeMatterId);
    }
  }, [activeMatterId, selectedCaseId, loadBankruptcySchedules]);

  const caseData = bankruptcyMatters.find(c => c.id === activeMatterId) || bankruptcyMatters[0] || null;
  const loadedSchedules = schedulesMap[activeMatterId] || {};
  const schedules = {
    recordedTotals: loadedSchedules.recordedTotals || null,
    scheduleAB: loadedSchedules.scheduleAB || [],
    scheduleD: loadedSchedules.scheduleD || [],
    scheduleEF: loadedSchedules.scheduleEF || [],
    scheduleIItems: loadedSchedules.scheduleIItems || [],
    scheduleJItems: loadedSchedules.scheduleJItems || [],
    totalIncome: loadedSchedules.totalIncome || 0,
    totalExpenses: loadedSchedules.totalExpenses || 0,
    netDisposable: loadedSchedules.netDisposable || 0,
  };

  const handleAddCreditor = async (newCreditor) => {
    if (!activeMatterId) {
      addToast('Select a bankruptcy matter before adding creditors.', 'error');
      throw new Error('No bankruptcy matter selected');
    }
    const payload = {
      creditorName: newCreditor.creditorName || newCreditor.creditor,
      claimType: newCreditor.claimType || newCreditor.priority || 'Non-Priority General Unsecured',
      claimAmount: Number(newCreditor.claimAmount) || 0,
      accountNumber: newCreditor.accountNumber || newCreditor.accountNum || undefined,
      address: newCreditor.address || undefined,
      collateralDescription: newCreditor.natureOfDebt || newCreditor.collateralDescription || undefined,
    };
    if (editingCreditor?.id) {
      await bankruptcyService.updateCreditor(activeMatterId, editingCreditor.id, payload);
      setEditingCreditor(null);
      addToast('Creditor record updated.', 'success');
    } else {
      await bankruptcyService.createCreditor(activeMatterId, payload);
    }
    await loadBankruptcySchedules(activeMatterId);
  };

  // A new entry starts empty, so nothing from an entry that was opened before is saved with it.
  const openAddAsset = () => {
    setEditingScheduleId(null);
    setAssetScheduleCode('A/B');
    setAssetDesc('');
    setAssetVal('');
    setAssetExempt('');
    setAssetLaw('');
    setIsAddAssetOpen(true);
  };

  const handleAddScheduleAsset = async (e) => {
    e.preventDefault();
    if (!activeMatterId || !assetDesc.trim()) return;
    try {
      const payload = {
        scheduleCode: assetScheduleCode || 'A/B',
        description: assetDesc.trim(),
        valueAmount: Number(assetVal) || 0,
        exemptAmount: Number(assetExempt) || 0,
        statutoryExemptionLaw: assetLaw.trim() || null,
      };
      if (editingScheduleId) {
        await bankruptcyService.updateScheduleItem(activeMatterId, editingScheduleId, payload);
        addToast(`Schedule ${assetScheduleCode} item updated.`, 'success');
      } else {
        await bankruptcyService.createScheduleItem(activeMatterId, payload);
        addToast(`Schedule ${assetScheduleCode} item saved to database.`, 'success');
      }
      await loadBankruptcySchedules(activeMatterId);
      setIsAddAssetOpen(false);
      setEditingScheduleId(null);
      setAssetDesc('');
      setAssetVal('');
      setAssetExempt('');
      setAssetLaw('');
    } catch (err) {
      addToast(err?.message || 'Failed to save schedule item.', 'error');
    }
  };

  const handleAddIJEntry = async (e) => {
    e.preventDefault();
    if (!activeMatterId || !ijDesc.trim()) return;
    try {
      const payload = {
        scheduleCode: ijCode,
        description: ijDesc.trim(),
        valueAmount: Number(ijAmount) || 0,
        exemptAmount: 0,
      };
      if (editingIJId) {
        await bankruptcyService.updateScheduleItem(activeMatterId, editingIJId, payload);
        addToast(`Schedule ${ijCode} entry updated.`, 'success');
      } else {
        await bankruptcyService.createScheduleItem(activeMatterId, payload);
        addToast(`Schedule ${ijCode} entry saved to database.`, 'success');
      }
      await loadBankruptcySchedules(activeMatterId);
      setIsAddIJOpen(false);
      setEditingIJId(null);
      setIjDesc('');
      setIjAmount('');
    } catch (err) {
      addToast(err?.message || `Failed to save Schedule ${ijCode} entry.`, 'error');
    }
  };

  const handleDeleteScheduleEntry = async (entryId) => {
    if (!activeMatterId || !window.confirm('Delete this schedule entry?')) return;
    try {
      await bankruptcyService.deleteScheduleItem(activeMatterId, entryId);
      await loadBankruptcySchedules(activeMatterId);
      addToast('Schedule entry removed.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to delete schedule entry.', 'error');
    }
  };

  const handleDeleteCreditorEntry = async (creditorId) => {
    if (!activeMatterId || !window.confirm('Delete this creditor claim?')) return;
    try {
      await bankruptcyService.deleteCreditor(activeMatterId, creditorId);
      await loadBankruptcySchedules(activeMatterId);
      addToast('Creditor removed.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to delete creditor.', 'error');
    }
  };

  const handlePrintSchedules = () => {
    const opened = printList({
      title: `Official Bankruptcy Schedules Working Summary (Form 106A/B–106J) — ${caseData?.matterNumber || ''}`,
      lines: [
        `Debtor / Matter: ${caseData?.title || 'Matter'}   Docket: ${caseData?.caseNumber || caseData?.matterNumber || 'N/A'}`,
        `Total Assets (A/B): ${formatMoney(schedules.recordedTotals?.assets ?? schedules.scheduleAB.reduce((s, i) => s + i.value, 0))}   Total Secured (D): ${formatMoney(schedules.recordedTotals?.secured ?? schedules.scheduleD.reduce((s, i) => s + i.claimAmount, 0))}`,
        `Monthly Income (I): ${formatMoney(schedules.totalIncome)}   Monthly Expenses (J): ${formatMoney(schedules.totalExpenses)}   Net Monthly Disposable (I - J): ${formatMoney(schedules.netDisposable)}`,
        'Working summary prepared from persisted database records for attorney verification prior to court filing.',
      ],
      sections: [
        {
          heading: 'Schedule A/B: Real & Personal Property',
          columns: ['Category', 'Description', 'Value', 'Exempt', 'Exemption Citation'],
          rows: schedules.scheduleAB.map((i) => [i.category, i.description, formatMoney(i.value), formatMoney(i.exemptAmount), i.law]),
        },
        {
          heading: 'Schedule D: Secured Claims',
          columns: ['Creditor', 'Address', 'Collateral', 'Claim Amount'],
          rows: schedules.scheduleD.map((c) => [c.creditor, c.address, c.collateral, formatMoney(c.claimAmount)]),
        },
        {
          heading: 'Schedule E/F: Priority & Nonpriority Unsecured Claims',
          columns: ['Creditor', 'Priority', 'Nature of Debt', 'Claim Amount'],
          rows: schedules.scheduleEF.map((c) => [c.creditor, c.priority, c.natureOfDebt, formatMoney(c.claimAmount)]),
        },
        {
          heading: 'Schedule I & J: Monthly Income & Household Expenses',
          columns: ['Schedule', 'Description', 'Monthly Amount'],
          rows: [
            ...schedules.scheduleIItems.map((i) => ['Schedule I (Income)', i.description, formatMoney(i.amount)]),
            ...schedules.scheduleJItems.map((i) => ['Schedule J (Expense)', i.description, formatMoney(i.amount)]),
          ],
        },
      ],
    });
    if (!opened) addToast('Allow pop-ups to print or save the Bankruptcy Schedules PDF.', 'error');
  };

  return (
    <div className="space-y-6">
      <OpenMatterNotice cases={bankruptcyMatters} shownId={activeMatterId} area="a bankruptcy" />
      <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg flex items-center justify-between text-xs text-slate-800">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-slate-700 shrink-0" />
          <span>
            <strong>Official Schedules Ledger:</strong> Schedules A/B (Property), D (Secured Claims), E/F (Unsecured Debts), and I/J (Income/Living Expenses).
          </span>
        </div>
        <span className="bg-[#06244B] text-white font-bold px-2 py-0.5 rounded text-[10px]">
          F.R.B.P. 1007
        </span>
      </div>

      <PageHeader
        title="Bankruptcy Schedules Ledger (A/B through J)"
        subtitle={`Case: ${caseData?.caseNumber || caseData?.matterNumber || 'N/A'} — ${caseData?.debtorName || caseData?.title || 'Matter'} (${caseData?.chapter || 'Bankruptcy'})`}
        breadcrumbs={[
          { label: 'Clients & Matters', to: '/matters' },
          { label: 'Bankruptcy', to: '/bankruptcy/cases' },
          { label: 'Schedules Ledger' }
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <Button
              size="sm"
              variant="outline"
              icon={Printer}
              onClick={handlePrintSchedules}
              className="text-xs"
            >
              Print / Save PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon={FileEdit}
              onClick={() => setIsAmendModalOpen(true)}
              className="text-xs"
            >
              Amend Schedules (F.R.B.P. 1009)
            </Button>

            <div className="flex items-center gap-2 bg-white p-1 rounded-lg border border-[#D9D6CF] shadow-sm flex-1 sm:flex-initial">
              <span className="text-xs font-semibold text-[#06244B] ml-2 shrink-0">Select Debtor:</span>
              <select
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF] text-[#06244B] bg-slate-50 font-medium w-full sm:w-auto min-w-0"
              >
                {bankruptcyMatters.length === 0 ? (
                  <option value="">No bankruptcy matters</option>
                ) : (
                  bankruptcyMatters.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.matterNumber} - {c.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        }
      />

      {/* Aggregate Financial Metrics Header */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Schedule A/B Assets</span>
          <span className="text-xl font-bold text-[#06244B] mt-1 block">
            ${(schedules.recordedTotals?.assets ?? schedules.scheduleAB.reduce((sum, item) => sum + item.value, 0)).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Real Estate &amp; Personal Belongings</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Secured Debt (Sched D)</span>
          <span className="text-xl font-bold text-red-700 mt-1 block">
            ${(schedules.recordedTotals?.secured ?? schedules.scheduleD.reduce((sum, item) => sum + item.claimAmount, 0)).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Mortgages &amp; Vehicle Liens</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Unsecured Debt (Sched E/F)</span>
          <span className="text-xl font-bold text-amber-700 mt-1 block">
            ${((schedules.recordedTotals?.priority ?? 0) + (schedules.recordedTotals?.unsecured ?? schedules.scheduleEF.reduce((sum, item) => sum + item.claimAmount, 0))).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Taxes, Credit Cards &amp; Medical</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Net Monthly Cash Flow (I - J)</span>
          <span className="text-xl font-bold text-emerald-700 mt-1 block">
            ${schedules.netDisposable.toLocaleString()}
          </span>
          <span className="text-[11px] text-emerald-800 font-semibold">
            {schedules.netDisposable > 0
              ? 'Disposable Income for Plan'
              : 'Zero / Negative Net Disposable Income'}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-[#D9D6CF] pb-2 overflow-x-auto whitespace-nowrap scrollbar-thin">
        {[
          { id: 'AB', label: 'Schedule A/B: Real & Personal Property' },
          { id: 'D', label: 'Schedule D: Secured Creditors' },
          { id: 'EF', label: 'Schedule E/F: Unsecured Creditors' },
          { id: 'IJ', label: 'Schedule I & J: Income & Living Budget' },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-t text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-[#06244B] text-white'
                : 'text-[#667085] hover:text-[#06244B] bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Panels */}
      {activeTab === 'AB' && (
        <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-[#06244B]">Schedule A/B: Real Property &amp; Personal Assets Inventory</h4>
            <Button size="sm" variant="primary" icon={Plus} onClick={openAddAsset} disabled={!activeMatterId}>
              Add Asset / Exemption
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[560px]">
              <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
                <tr>
                  <th className="p-2.5">Category</th>
                  <th className="p-2.5">Asset Description</th>
                  <th className="p-2.5">Fair Market Value</th>
                  <th className="p-2.5">Exempt Amount Claimed</th>
                  <th className="p-2.5">Statutory Exemption Citation</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF]">
                {schedules.scheduleAB.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold text-[#06244B]">{item.category}</td>
                    <td className="p-2.5">{item.description}</td>
                    <td className="p-2.5 font-bold">${item.value.toLocaleString()}</td>
                    <td className="p-2.5 font-bold text-emerald-700">${item.exemptAmount.toLocaleString()}</td>
                    <td className="p-2.5 text-[11px] text-[#667085]">{item.law || 'Not recorded'}</td>
                    <td className="p-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingScheduleId(item.id);
                          setAssetScheduleCode(item.category || 'A/B');
                          setAssetDesc(item.description || '');
                          setAssetVal(String(item.value ?? ''));
                          setAssetExempt(String(item.exemptAmount ?? ''));
                          setAssetLaw(item.law || '');
                          setIsAddAssetOpen(true);
                        }}
                        className="text-[#06244B] font-semibold hover:underline"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteScheduleEntry(item.id)} className="text-rose-700 font-semibold hover:underline">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'D' && (
        <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
          <h4 className="font-bold text-sm text-[#06244B]">Schedule D: Creditors Having Claims Secured by Property</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[560px]">
              <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
                <tr>
                  <th className="p-2.5">Secured Creditor</th>
                  <th className="p-2.5">Collateral Description</th>
                  <th className="p-2.5">Account #</th>
                  <th className="p-2.5">Total Claim</th>
                  <th className="p-2.5">Secured Portion</th>
                  <th className="p-2.5">Unsecured Deficiency</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF]">
                {schedules.scheduleD.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="p-2.5">
                      <span className="font-bold text-[#06244B] block">{item.creditor}</span>
                      <span className="text-[10px] text-[#667085]">{item.address}</span>
                    </td>
                    <td className="p-2.5 font-medium">{item.collateral}</td>
                    <td className="p-2.5 font-mono">{item.accountNum}</td>
                    <td className="p-2.5 font-bold text-red-700">${item.claimAmount.toLocaleString()}</td>
                    <td className="p-2.5 font-semibold">${item.securedPortion.toLocaleString()}</td>
                    <td className="p-2.5 font-semibold text-amber-700">${item.unsecuredPortion.toLocaleString()}</td>
                    <td className="p-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCreditor({
                            id: item.id,
                            creditorName: item.creditor,
                            claimType: 'Secured Claim',
                            claimAmount: item.claimAmount,
                            accountNumber: item.accountNum === '—' ? '' : item.accountNum,
                            address: item.address === 'On file' ? '' : item.address,
                            collateralDescription: item.collateral,
                          });
                        }}
                        className="text-[#06244B] font-semibold hover:underline"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteCreditorEntry(item.id)} className="text-rose-700 font-semibold hover:underline">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'EF' && (
        <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-[#06244B]">Schedule E/F: Priority &amp; Non-Priority Unsecured Claims</h4>
            <Button
              size="sm"
              variant="primary"
              icon={UserPlus}
              onClick={() => setIsAddCreditorOpen(true)}
            >
              Add Creditor Claim
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[560px]">
              <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
                <tr>
                  <th className="p-2.5">Claim Priority</th>
                  <th className="p-2.5">Creditor Name &amp; Address</th>
                  <th className="p-2.5">Account #</th>
                  <th className="p-2.5">Nature of Debt</th>
                  <th className="p-2.5">Claim Amount</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF]">
                {schedules.scheduleEF.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold text-[#A4432B]">{item.priority}</td>
                    <td className="p-2.5">
                      <span className="font-bold text-[#06244B] block">{item.creditor}</span>
                      <span className="text-[10px] text-[#667085]">{item.address}</span>
                    </td>
                    <td className="p-2.5 font-mono">{item.accountNum}</td>
                    <td className="p-2.5">{item.natureOfDebt}</td>
                    <td className="p-2.5 font-bold text-[#06244B]">${item.claimAmount.toLocaleString()}</td>
                    <td className="p-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCreditor({
                            id: item.id,
                            creditorName: item.creditor,
                            claimType: item.priority,
                            claimAmount: item.claimAmount,
                            accountNumber: item.accountNum === '—' ? '' : item.accountNum,
                            address: item.address === 'On file' ? '' : item.address,
                            collateralDescription: item.natureOfDebt,
                          });
                        }}
                        className="text-[#06244B] font-semibold hover:underline"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteCreditorEntry(item.id)} className="text-rose-700 font-semibold hover:underline">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'IJ' && (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
            <span>
              <strong>Persisted Schedule I &amp; J Line Items:</strong> Add monthly income (<code>I</code>) and expense (<code>J</code>) entries directly to <code>BankruptcyScheduleItem</code>.
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" icon={Plus} onClick={() => { setIjCode('I'); setIsAddIJOpen(true); }}>
                Add Income (I)
              </Button>
              <Button size="sm" variant="outline" icon={Plus} onClick={() => { setIjCode('J'); setIsAddIJOpen(true); }}>
                Add Expense (J)
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
            <h4 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2">Schedule I: Debtor Monthly Income ({schedules.scheduleIItems.length})</h4>
            <div className="space-y-2 text-xs">
              {schedules.scheduleIItems.length === 0 ? (
                <p className="text-[#667085]">No Schedule I income entries saved yet.</p>
              ) : (
                schedules.scheduleIItems.map((it) => (
                  <div key={it.id} className="flex items-center justify-between gap-2">
                    <span>{it.description}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-700">${it.amount.toLocaleString()}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIJId(it.id);
                          setIjCode('I');
                          setIjDesc(it.description || '');
                          setIjAmount(String(it.amount ?? ''));
                          setIsAddIJOpen(true);
                        }}
                        className="text-[#06244B] hover:underline"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteScheduleEntry(it.id)} className="text-rose-700 hover:underline">Del</button>
                    </div>
                  </div>
                ))
              )}
              <div className="pt-2 border-t border-[#D9D6CF] flex justify-between font-bold text-[#06244B]">
                <span>Total Monthly Income:</span>
                <span className="text-emerald-700">${schedules.totalIncome.toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
            <h4 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2">Schedule J: Itemized Household Living Expenses ({schedules.scheduleJItems.length})</h4>
            <div className="space-y-2 text-xs">
              {schedules.scheduleJItems.length === 0 ? (
                <p className="text-[#667085]">No Schedule J expense entries saved yet.</p>
              ) : (
                schedules.scheduleJItems.map((it) => (
                  <div key={it.id} className="flex items-center justify-between gap-2">
                    <span>{it.description}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-rose-700">${it.amount.toLocaleString()}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIJId(it.id);
                          setIjCode('J');
                          setIjDesc(it.description || '');
                          setIjAmount(String(it.amount ?? ''));
                          setIsAddIJOpen(true);
                        }}
                        className="text-[#06244B] hover:underline"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDeleteScheduleEntry(it.id)} className="text-rose-700 hover:underline">Del</button>
                    </div>
                  </div>
                ))
              )}
              <div className="pt-2 border-t border-[#D9D6CF] flex justify-between font-bold text-[#06244B]">
                <span>Total Monthly Expenses:</span>
                <span>${schedules.totalExpenses.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Add / Edit Schedule Item Modal */}
      {isAddAssetOpen && (
        <Modal
          isOpen={isAddAssetOpen}
          onClose={() => {
            setIsAddAssetOpen(false);
            setEditingScheduleId(null);
          }}
          title={editingScheduleId ? 'Edit Schedule Item' : 'Add Schedule Item (A/B, C, G, H)'}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddScheduleAsset} className="space-y-3 text-xs">
            <div>
              <label className="text-xs font-semibold text-[#06244B] block mb-1">Schedule Code</label>
              <select value={assetScheduleCode} onChange={(e) => setAssetScheduleCode(e.target.value)} className="w-full p-2 border border-[#D9D6CF] rounded-lg">
                <option value="A/B">Schedule A/B (Real & Personal Property)</option>
                <option value="C">Schedule C (Exemptions)</option>
                <option value="G">Schedule G (Executory Contracts/Leases)</option>
                <option value="H">Schedule H (Codebtors)</option>
              </select>
            </div>
            <Input label="Description *" value={assetDesc} onChange={(e) => setAssetDesc(e.target.value)} placeholder="e.g. Primary Residence / Checking Account" required />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Fair Market Value ($) *" type="number" step="0.01" value={assetVal} onChange={(e) => setAssetVal(e.target.value)} required />
              <Input label="Exempt Amount ($)" type="number" step="0.01" value={assetExempt} onChange={(e) => setAssetExempt(e.target.value)} />
            </div>
            <Input label="Statutory Exemption Citation" value={assetLaw} onChange={(e) => setAssetLaw(e.target.value)} />
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddAssetOpen(false)}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit">Save Entry</Button>
            </div>
          </form>
        </Modal>
      )}

      {isAddIJOpen && (
        <Modal
          isOpen={isAddIJOpen}
          onClose={() => {
            setIsAddIJOpen(false);
            setEditingIJId(null);
          }}
          title={editingIJId ? `Edit Schedule ${ijCode} Entry` : `Add Schedule ${ijCode} Entry`}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddIJEntry} className="space-y-3 text-xs">
            <Input label="Item Description *" value={ijDesc} onChange={(e) => setIjDesc(e.target.value)} placeholder={ijCode === 'I' ? 'e.g. Monthly Net Wages' : 'e.g. Monthly Rent / Utilities'} required />
            <Input label="Monthly Amount ($) *" type="number" step="0.01" value={ijAmount} onChange={(e) => setIjAmount(e.target.value)} required />
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button size="sm" variant="outline" type="button" onClick={() => { setIsAddIJOpen(false); setEditingIJId(null); }}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit">{editingIJId ? 'Update' : 'Save'} Schedule {ijCode} Entry</Button>
            </div>
          </form>
        </Modal>
      )}

      {editingCreditor && (
        <Modal isOpen={Boolean(editingCreditor)} onClose={() => setEditingCreditor(null)} title="Edit Creditor Claim" maxWidth="max-w-md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await handleAddCreditor(editingCreditor);
              } catch (err) {
                addToast(err?.message || 'Failed to update creditor.', 'error');
              }
            }}
            className="space-y-3 text-xs"
          >
            <Input label="Creditor Name *" value={editingCreditor.creditorName} onChange={(e) => setEditingCreditor((p) => ({ ...p, creditorName: e.target.value }))} required />
            <Input label="Claim Type / Priority *" value={editingCreditor.claimType} onChange={(e) => setEditingCreditor((p) => ({ ...p, claimType: e.target.value }))} required />
            <Input label="Claim Amount ($) *" type="number" step="0.01" value={editingCreditor.claimAmount} onChange={(e) => setEditingCreditor((p) => ({ ...p, claimAmount: e.target.value }))} required />
            <Input label="Account #" value={editingCreditor.accountNumber} onChange={(e) => setEditingCreditor((p) => ({ ...p, accountNumber: e.target.value }))} />
            <Input label="Collateral / Nature of Debt" value={editingCreditor.collateralDescription} onChange={(e) => setEditingCreditor((p) => ({ ...p, collateralDescription: e.target.value }))} />
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button size="sm" variant="outline" type="button" onClick={() => setEditingCreditor(null)}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit">Update Creditor</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Creditor Modal */}
      <AddCreditorModal
        isOpen={isAddCreditorOpen}
        onClose={() => setIsAddCreditorOpen(false)}
        onAddCreditor={handleAddCreditor}
      />

      {/* Amended Schedules Modal (F.R.B.P. 1009) */}
      <AmendedSchedulesModal
        isOpen={isAmendModalOpen}
        onClose={() => setIsAmendModalOpen(false)}
        matterId={activeMatterId}
        schedules={schedules}
        onOpenSchedule={setActiveTab}
        onSaved={() => loadBankruptcySchedules(activeMatterId)}
        caseNumber={caseData?.caseNumber || caseData?.matterNumber || ''}
        debtorName={caseData?.debtorName || caseData?.title || ''}
      />
    </div>
  );
}

