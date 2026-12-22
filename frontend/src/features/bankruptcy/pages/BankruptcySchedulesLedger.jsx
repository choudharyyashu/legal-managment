import React, { useState, useEffect } from 'react';
import { Landmark, FileSpreadsheet, DollarSign, Plus, CheckCircle, AlertTriangle, UserPlus, FileEdit } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { Button } from '../../../components/ui/Button';
import { useMatters } from '../../../context/MatterContext';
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
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const activeMatterId = selectedCaseId || bankruptcyMatters[0]?.id || '';
  const [activeTab, setActiveTab] = useState('AB'); // 'AB', 'D', 'EF', 'IJ'
  const [schedulesMap, setSchedulesMap] = useState({});
  const [isAddCreditorOpen, setIsAddCreditorOpen] = useState(false);
  const [isAddAssetOpen, setIsAddAssetOpen] = useState(false);
  const [assetDesc, setAssetDesc] = useState('');
  const [assetVal, setAssetVal] = useState('');
  const [assetExempt, setAssetExempt] = useState('');
  const [assetLaw, setAssetLaw] = useState('Utah Code § 78B-5-505');
  const [isAmendModalOpen, setIsAmendModalOpen] = useState(false);

  const loadBankruptcySchedules = React.useCallback(async (matterId) => {
    if (!matterId) return;
    try {
      const bkCase = await bankruptcyService.getBankruptcyCase(matterId);
      if (bkCase) {
        const scheduleAB = (bkCase.schedules || []).filter(s => s.scheduleCode === 'A/B').map(s => ({
          id: s.id,
          category: s.scheduleCode || 'A/B',
          description: s.description,
          value: Number(s.valueAmount || 0),
          exemptAmount: Number(s.exemptAmount || 0),
          law: s.statutoryExemptionLaw || 'Utah Code § 78B-5-505',
        }));
        const allCreditors = Array.isArray(bkCase.creditors) ? bkCase.creditors : [];
        const scheduleD = allCreditors
          .filter(c => String(c.claimType || '').toLowerCase().includes('secured') && !String(c.claimType || '').toLowerCase().includes('unsecured'))
          .map(c => {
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
          .filter(c => !String(c.claimType || '').toLowerCase().includes('secured') || String(c.claimType || '').toLowerCase().includes('unsecured'))
          .map(c => ({
            id: c.id,
            priority: c.claimType || 'Non-Priority General Unsecured',
            creditor: c.creditorName,
            address: [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ') || 'On file',
            accountNum: c.accountNumber || '—',
            natureOfDebt: c.collateralDescription || (c.isNoticeOnly ? 'Notice Only' : 'Scheduled Claim'),
            claimAmount: Number(c.claimAmount || 0),
            isNoticeOnly: c.isNoticeOnly,
          }));
        setSchedulesMap(prev => ({
          ...prev,
          [matterId]: {
            scheduleAB,
            scheduleD,
            scheduleEF,
            scheduleIJ: [],
          }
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
  // Schedules I/J (income/expenses) are not returned by the API yet; default every figure to 0
  // so the cash-flow card and the I/J tab render instead of crashing on undefined.
  const EMPTY_SCHEDULE_I = { monthlyGrossWages: 0, payrollDeductionTax: 0, payrollDeductionInsurance: 0, payrollDeduction401k: 0, netMonthlyTakeHomePay: 0 };
  const EMPTY_SCHEDULE_J = { rentOrMortgage: 0, utilitiesElectricGas: 0, foodAndGroceries: 0, transportationGasMaintenance: 0, autoInsurance: 0, totalMonthlyLivingExpenses: 0, netMonthlyDisposableIncome: 0 };
  const loadedSchedules = schedulesMap[activeMatterId] || {};
  const schedules = {
    scheduleAB: loadedSchedules.scheduleAB || [],
    scheduleD: loadedSchedules.scheduleD || [],
    scheduleEF: loadedSchedules.scheduleEF || [],
    scheduleIJ: loadedSchedules.scheduleIJ || [],
    scheduleI: { ...EMPTY_SCHEDULE_I, ...(loadedSchedules.scheduleI || {}) },
    scheduleJ: { ...EMPTY_SCHEDULE_J, ...(loadedSchedules.scheduleJ || {}) },
  };

  const handleAddCreditor = async (newCreditor) => {
    if (!activeMatterId) {
      addToast('Select a bankruptcy matter before adding creditors.', 'error');
      throw new Error('No bankruptcy matter selected');
    }
    await bankruptcyService.createCreditor(activeMatterId, {
      creditorName: newCreditor.creditorName || newCreditor.creditor,
      claimType: newCreditor.claimType || newCreditor.priority || 'Non-Priority General Unsecured',
      claimAmount: Number(newCreditor.claimAmount) || 0,
      accountNumber: newCreditor.accountNumber || newCreditor.accountNum || undefined,
      address: newCreditor.address || undefined,
      collateralDescription: newCreditor.natureOfDebt || undefined,
    });
    await loadBankruptcySchedules(activeMatterId);
  };

  const handleAddScheduleAsset = async (e) => {
    e.preventDefault();
    if (!activeMatterId || !assetDesc.trim()) return;
    try {
      await bankruptcyService.createScheduleItem(activeMatterId, {
        scheduleCode: 'A/B',
        description: assetDesc.trim(),
        valueAmount: Number(assetVal) || 0,
        exemptAmount: Number(assetExempt) || 0,
        statutoryExemptionLaw: assetLaw.trim() || 'Utah Code § 78B-5-505',
      });
      await loadBankruptcySchedules(activeMatterId);
      addToast('Schedule A/B asset/exemption saved to database.', 'success');
      setIsAddAssetOpen(false);
      setAssetDesc('');
      setAssetVal('');
      setAssetExempt('');
    } catch (err) {
      addToast(err?.message || 'Failed to save Schedule A/B asset.', 'error');
    }
  };

  return (
    <div className="space-y-6">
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
            ${schedules.scheduleAB.reduce((sum, item) => sum + item.value, 0).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Real Estate &amp; Personal Belongings</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Secured Debt (Sched D)</span>
          <span className="text-xl font-bold text-red-700 mt-1 block">
            ${schedules.scheduleD.reduce((sum, item) => sum + item.claimAmount, 0).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Mortgages &amp; Vehicle Liens</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Unsecured Debt (Sched E/F)</span>
          <span className="text-xl font-bold text-amber-700 mt-1 block">
            ${schedules.scheduleEF.reduce((sum, item) => sum + item.claimAmount, 0).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#667085]">Taxes, Credit Cards &amp; Medical</span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Net Monthly Cash Flow (I - J)</span>
          <span className="text-xl font-bold text-emerald-700 mt-1 block">
            ${schedules.scheduleJ.netMonthlyDisposableIncome?.toLocaleString() || 0}
          </span>
          <span className="text-[11px] text-emerald-800 font-semibold">
            {schedules.scheduleJ.netMonthlyDisposableIncome > 0
              ? 'Disposable Income for Plan'
              : 'Zero Net Disposable Income'}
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
            <Button size="sm" variant="primary" icon={Plus} onClick={() => setIsAddAssetOpen(true)} disabled={!activeMatterId}>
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
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF]">
                {schedules.scheduleAB.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold text-[#06244B]">{item.category}</td>
                    <td className="p-2.5">{item.description}</td>
                    <td className="p-2.5 font-bold">${item.value.toLocaleString()}</td>
                    <td className="p-2.5 font-bold text-emerald-700">${item.exemptAmount.toLocaleString()}</td>
                    <td className="p-2.5 text-[11px] text-[#667085]">{item.law}</td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'IJ' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 text-xs text-amber-900">
            <strong>Backend Contract Pending:</strong> Line-item Schedules I &amp; J (income/living budget breakdown) do not yet have dedicated persistence endpoints in the Bankruptcy API. Aggregate household income is tracked in the Means Test &amp; Case Drawer.
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
            <h4 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2">Schedule I: Debtor Monthly Income</h4>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span>Gross Monthly Wages:</span>
                <span className="font-bold">${schedules.scheduleI.monthlyGrossWages.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#667085]">
                <span>Payroll Taxes &amp; Social Security:</span>
                <span>-${schedules.scheduleI.payrollDeductionTax.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#667085]">
                <span>Health Insurance Premium:</span>
                <span>-${schedules.scheduleI.payrollDeductionInsurance.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#667085]">
                <span>401(k) Retirement Contribution:</span>
                <span>-${schedules.scheduleI.payrollDeduction401k.toLocaleString()}</span>
              </div>
              <div className="pt-2 border-t border-[#D9D6CF] flex justify-between font-bold text-[#06244B]">
                <span>Net Monthly Take-Home Pay:</span>
                <span className="text-emerald-700">${schedules.scheduleI.netMonthlyTakeHomePay.toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-[#D9D6CF] p-4 space-y-3">
            <h4 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2">Schedule J: Itemized Household Living Expenses</h4>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span>Rent / Mortgage Payment:</span>
                <span>${schedules.scheduleJ.rentOrMortgage.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Utilities (Electric, Gas, Water):</span>
                <span>${schedules.scheduleJ.utilitiesElectricGas.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Food &amp; Groceries:</span>
                <span>${schedules.scheduleJ.foodAndGroceries.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Transportation, Gas &amp; Auto Maintenance:</span>
                <span>${schedules.scheduleJ.transportationGasMaintenance.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Auto &amp; Health Insurance Out-of-Pocket:</span>
                <span>${schedules.scheduleJ.autoInsurance.toLocaleString()}</span>
              </div>
              <div className="pt-2 border-t border-[#D9D6CF] flex justify-between font-bold text-[#06244B]">
                <span>Total Monthly Living Budget:</span>
                <span>${schedules.scheduleJ.totalMonthlyLivingExpenses.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Add Schedule A/B Asset Modal */}
      {isAddAssetOpen && (
        <Modal isOpen={isAddAssetOpen} onClose={() => setIsAddAssetOpen(false)} title="Add Schedule A/B Asset & Exemption" maxWidth="max-w-md">
          <form onSubmit={handleAddScheduleAsset} className="space-y-3 text-xs">
            <Input label="Asset Description *" value={assetDesc} onChange={(e) => setAssetDesc(e.target.value)} placeholder="e.g. Primary Residence / Checking Account" required />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Fair Market Value ($) *" type="number" step="0.01" value={assetVal} onChange={(e) => setAssetVal(e.target.value)} required />
              <Input label="Exempt Amount ($)" type="number" step="0.01" value={assetExempt} onChange={(e) => setAssetExempt(e.target.value)} />
            </div>
            <Input label="Statutory Exemption Citation" value={assetLaw} onChange={(e) => setAssetLaw(e.target.value)} />
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddAssetOpen(false)}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit">Save Asset</Button>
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
        onSaved={() => loadBankruptcySchedules(activeMatterId)}
        caseNumber={caseData?.caseNumber || caseData?.matterNumber || ''}
        debtorName={caseData?.debtorName || caseData?.title || ''}
      />
    </div>
  );
}

