import React, { useState } from 'react';
import { Landmark, ShieldCheck, AlertTriangle, Calculator, DollarSign, CheckCircle } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { UTAH_EXEMPTION_CATEGORIES, calculateExemptionEquity } from '../../../data/utahExemptionsHelper';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { bankruptcyService } from '../../../services/bankruptcyService';

export function UtahExemptionsTool() {
  const [fairMarketValue, setFairMarketValue] = useState('');
  const [securedLiens, setSecuredLiens] = useState('');
  const [exemptionCategory, setExemptionCategory] = useState('homestead');
  const [exemptionLimit, setExemptionLimit] = useState('');
  const [noDollarLimit, setNoDollarLimit] = useState(false);
  const [exemptionLaw, setExemptionLaw] = useState('');
  const { addToast } = useToast();
  const { matters } = useMatters();
  const cases = (matters || []).filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-bk') || m.practiceAreaName?.toLowerCase().includes('bankruptcy'));
  const [caseId, setCaseId] = useCaseChoice(cases);
  const [assetDescription, setAssetDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const result = fairMarketValue === '' ? null : calculateExemptionEquity({
    fairMarketValue,
    securedLiens,
    exemptionLimit: noDollarLimit ? null : exemptionLimit,
  });

  const changeCategory = (id) => {
    // The limit and the law belong to one kind of property
    setExemptionCategory(id);
    setExemptionLimit('');
    setNoDollarLimit(false);
    setExemptionLaw('');
  };

  const handleSimulateAssessment = (e) => {
    e.preventDefault();
    if (!result) return;
    addToast(
      result.isFullyProtected
        ? 'Asset equity is 100% exempt and protected from Chapter 7 liquidation!'
        : `Exposed unexempt equity calculated: $${result.unexemptExposedEquity.toLocaleString()}. Trustee may seek turnover or buyout.`,
      result.isFullyProtected ? 'success' : 'warning'
    );
  };

  const handleSaveToSchedule = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await bankruptcyService.createScheduleItem(caseId, {
        scheduleCode: 'A/B',
        description: assetDescription.trim(),
        valueAmount: result.fairMarketValue,
        exemptAmount: result.appliedExemption,
        statutoryExemptionLaw: exemptionLaw.trim(),
      });
      addToast('Saved to Schedule A/B of the case.', 'success');
      setAssetDescription('');
    } catch (err) {
      addToast(err?.message || 'The asset could not be saved to the case.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <Landmark className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            <strong>Utah Statutory Exemptions Tool:</strong> Works out how much of an asset's equity is covered by the exemption limit you enter.
          </span>
        </div>
        <span className="bg-[#06244B] text-white font-medium px-2 py-0.5 rounded text-[10px]">
          REFERENCE CALCULATOR
        </span>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 text-xs text-amber-900">
        <strong>Reference worksheet:</strong> This software does not store exemption amounts. Enter the current limit and its citation, as confirmed by the attorney, including any increase for joint debtors.
      </div>

      <PageHeader
        title="Utah Statutory Bankruptcy Exemptions Tool"
        subtitle="Calculates debtor equity protections and potential Chapter 7 trustee liquidation exposure under Utah law."
        breadcrumbs={[
          { label: 'Clients & Matters', to: '/matters' },
          { label: 'Bankruptcy', to: '/bankruptcy/cases' },
          { label: 'Utah Exemptions Tool' }
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Input Form */}
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2">
            Asset Equity Assessment
          </h3>

          <form onSubmit={handleSimulateAssessment} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                Exemption Category
              </label>
              <select
                value={exemptionCategory}
                onChange={(e) => changeCategory(e.target.value)}
                className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] bg-slate-50 font-medium"
              >
                {UTAH_EXEMPTION_CATEGORIES.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Input
                label="Asset Fair Market Value (FMV)"
                type="number"
                value={fairMarketValue}
                min="0"
                step="0.01"
                onChange={(e) => setFairMarketValue(e.target.value)}
                required
              />
            </div>

            <div>
              <Input
                label="Total Secured Liens / Mortgages / Auto Loans"
                type="number"
                value={securedLiens}
                min="0"
                step="0.01"
                onChange={(e) => setSecuredLiens(e.target.value)}
                required
              />
            </div>

            <Input
              label="Exemption Limit ($)"
              type="number"
              min="0"
              step="0.01"
              value={noDollarLimit ? '' : exemptionLimit}
              onChange={(e) => setExemptionLimit(e.target.value)}
              disabled={noDollarLimit}
              required={!noDollarLimit}
            />

            <div className="flex items-center gap-2 p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF]">
              <input
                type="checkbox"
                id="noDollarLimitCheck"
                checked={noDollarLimit}
                onChange={(e) => setNoDollarLimit(e.target.checked)}
                className="w-4 h-4 text-[#A4432B] rounded focus:ring-[#A4432B]"
              />
              <label htmlFor="noDollarLimitCheck" className="text-xs font-bold text-[#06244B] cursor-pointer">
                The law sets no dollar limit for this property
              </label>
            </div>

            <Input
              label="Exemption Law (Citation)"
              value={exemptionLaw}
              onChange={(e) => setExemptionLaw(e.target.value)}
              maxLength={150}
              required
            />

            <Button type="submit" variant="primary" size="md" icon={Calculator} className="w-full">
              Assess Equity Exposure
            </Button>
          </form>
        </div>

        {/* Right Output Panel */}
        <div className="lg:col-span-2 space-y-4">
          {!result ? (
            <div className="bg-white p-8 rounded-lg border border-[#D9D6CF] shadow-sm text-center text-sm text-[#667085]">
              Enter the asset value and the exemption limit to see the result.
            </div>
          ) : (
          <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF] pb-3">
              <div>
                <span className="text-[10px] text-[#667085] uppercase font-bold">Statutory Protection Status:</span>
                <div className="flex items-center gap-2 mt-0.5">
                  {result.isFullyProtected ? (
                    <ShieldCheck className="w-6 h-6 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 text-amber-600" />
                  )}
                  <h2 className="text-lg font-bold text-[#06244B]">
                    {result.isFullyProtected ? 'Asset Equity Fully Protected' : 'Exposed Non-Exempt Equity Identified'}
                  </h2>
                </div>
              </div>

              <span
                className={`text-xs font-bold px-3 py-1 rounded-full border ${
                  result.isFullyProtected
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-amber-50 text-amber-900 border-amber-300'
                }`}
              >
                {result.isFullyProtected ? '100% Exempt ✓' : 'Trustee Exposure Risk ⚠️'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded border border-[#D9D6CF]">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">Asset FMV:</span>
                <span className="text-base font-bold text-[#06244B] mt-1 block">${result.fairMarketValue.toLocaleString()}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded border border-[#D9D6CF]">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">Secured Liens:</span>
                <span className="text-base font-bold text-red-700 mt-1 block">-${result.securedLiens.toLocaleString()}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded border border-[#D9D6CF]">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">Gross Equity:</span>
                <span className="text-base font-bold text-[#06244B] mt-1 block">${result.rawEquity.toLocaleString()}</span>
              </div>
              <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF]">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">Applied Exemption:</span>
                <span className="text-base font-bold text-emerald-700 mt-1 block">${result.appliedExemption.toLocaleString()}</span>
              </div>
            </div>

            {/* Final Exposure Calculation */}
            <div className="p-4 bg-slate-50 rounded-lg border border-[#D9D6CF] flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-bold text-xs uppercase text-[#06244B] block">
                  Net Non-Exempt Equity Exposed to Chapter 7 Trustee:
                </span>
                <span className="text-[11px] text-[#667085]">
                  Citation: {exemptionLaw.trim() || 'not entered yet'}
                </span>
              </div>
              <div className="text-right">
                <span className={`text-2xl font-bold ${result.isFullyProtected ? 'text-emerald-700' : 'text-red-700'}`}>
                  ${result.unexemptExposedEquity.toLocaleString()}
                </span>
              </div>
            </div>

            <form onSubmit={handleSaveToSchedule} className="pt-4 border-t border-[#D9D6CF] space-y-3 text-xs">
              <h3 className="font-bold text-sm text-[#06244B]">Save this asset to a case</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exemption-case" className="block text-xs font-semibold text-[#202A35] uppercase mb-1">Case</label>
                  <select id="exemption-case" value={caseId} onChange={(e) => setCaseId(e.target.value)} required className="w-full p-2.5 rounded border border-[#D9D6CF] bg-white">
                    <option value="">Choose a case…</option>
                    {cases.map((m) => (
                      <option key={m.id} value={m.id}>{m.matterNumber} – {m.title}</option>
                    ))}
                  </select>
                </div>
                <Input label="Asset description" value={assetDescription} onChange={(e) => setAssetDescription(e.target.value)} required />
              </div>
              <Button type="submit" size="sm" variant="secondary" loading={saving} disabled={!exemptionLaw.trim()}>Save to Schedule A/B</Button>
            </form>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}

