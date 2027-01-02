import React, { useState, useEffect } from 'react';
import { Calculator, CheckCircle2, AlertTriangle, Scale, DollarSign, Info, Save } from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { evaluateMeansTest, findUtahMedian, MEANS_TEST_STATUS } from '../../../data/utahMeansTestHelper';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { OpenMatterNotice } from '../../../components/shared/OpenMatterNotice';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { bankruptcyService } from '../../../services/bankruptcyService';

export function MeansTestCalculator() {
  const { matters } = useMatters();
  const bankruptcyMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaId === 'pa-bk' || m.practiceAreaName?.toLowerCase().includes('bankruptcy')),
    [matters]
  );
  const [selectedMatterId, setSelectedMatterId] = useCaseChoice(bankruptcyMatters);
  const activeMatterId = selectedMatterId || bankruptcyMatters[0]?.id || '';
  const [householdSize, setHouseholdSize] = useState(1);
  const [grossMonthlyIncome, setGrossMonthlyIncome] = useState('');
  const [filingDate, setFilingDate] = useState('');
  const [annualMedian, setAnnualMedian] = useState('');
  const [medianSource, setMedianSource] = useState('');
  const [saving, setSaving] = useState(false);
  const { addToast } = useToast();

  useEffect(() => {
    if (!activeMatterId) return undefined;
    let current = true;
    // Another debtor's figures must not stay on the screen
    setHouseholdSize(1);
    setGrossMonthlyIncome('');
    setFilingDate('');
    bankruptcyService.getBankruptcyCase(activeMatterId)
      .then((bk) => {
        if (current && bk) {
          if (bk.filingDate) setFilingDate(String(bk.filingDate).slice(0, 10));
          if (bk.householdSize) setHouseholdSize(Number(bk.householdSize));
          if (bk.monthlyGrossIncome !== undefined && bk.monthlyGrossIncome !== null) {
            setGrossMonthlyIncome(Number(bk.monthlyGrossIncome));
          }
        }
      })
      .catch(() => {});
    return () => { current = false; };
  }, [activeMatterId]);

  // The published figure for this household and filing date. The attorney can still change it.
  const published = findUtahMedian(householdSize, filingDate);
  const publishedAmount = published?.amount ?? '';
  const publishedSource = published ? `${published.sourceLabel}, ${published.source}` : '';
  useEffect(() => {
    setAnnualMedian(publishedAmount);
    setMedianSource(publishedSource);
  }, [activeMatterId, householdSize, publishedAmount, publishedSource]);

  const result = grossMonthlyIncome === '' ? null : evaluateMeansTest(Number(householdSize), grossMonthlyIncome, annualMedian);

  const handleSimulateCalculation = async (e) => {
    e.preventDefault();
    if (!result) {
      addToast('Enter the income and the current median family income first.', 'error');
      return;
    }
    if (!activeMatterId) {
      addToast(
        result.isBelowMedian
          ? 'Calculated Below Utah Median (no bankruptcy matter selected to save).'
          : 'Calculated Above Utah Median (no bankruptcy matter selected to save).',
        result.isBelowMedian ? 'success' : 'warning'
      );
      return;
    }
    setSaving(true);
    try {
      const saved = await bankruptcyService.getBankruptcyCase(activeMatterId);
      const record = `Means test ${new Date().toLocaleDateString('en-CA')}: household of ${householdSize}, annualized income $${result.annualizedIncome.toLocaleString()}, median $${result.medianAnnualThreshold.toLocaleString()} (source: ${medianSource.trim()}).`;
      await bankruptcyService.saveBankruptcyCase(activeMatterId, {
        notes: [saved?.notes, record].filter(Boolean).join('\n'),
        householdSize: Number(householdSize),
        monthlyGrossIncome: Number(grossMonthlyIncome),
        meansTestStatus: result.isBelowMedian ? MEANS_TEST_STATUS.below : MEANS_TEST_STATUS.above,
      });
      addToast(
        result.isBelowMedian
          ? 'Saved to Bankruptcy Case: Below Utah Median.'
          : 'Saved to Bankruptcy Case: Above Utah Median (Form 122A-2 required).',
        result.isBelowMedian ? 'success' : 'warning'
      );
    } catch (err) {
      addToast(err?.message || 'Failed to save means test values to database.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <OpenMatterNotice cases={bankruptcyMatters} shownId={activeMatterId} area="a bankruptcy" />
      <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg flex items-center justify-between text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            <strong>Form 122 Means-Test Calculator:</strong> Compares the debtor's annualized income with the U.S. Trustee Program's Utah median for the filing date. The attorney confirms the figure before saving.
          </span>
        </div>
        <span className="bg-[#06244B] text-white font-medium px-2 py-0.5 rounded text-[10px]">
          11 U.S.C. § 707(b)
        </span>
      </div>

      <PageHeader
        title="Form 122 Bankruptcy Means-Test Calculator"
        subtitle="11 U.S.C. § 707(b) median family income benchmark test for District of Utah debtor filings."
        breadcrumbs={[
          { label: 'Clients & Matters', to: '/matters' },
          { label: 'Bankruptcy', to: '/bankruptcy/cases' },
          { label: 'Means-Test Calculator' }
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Input Parameters Form */}
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2 flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#A4432B]" />
            Debtor Financial Inputs
          </h3>

          <form onSubmit={handleSimulateCalculation} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                Target Bankruptcy Matter (for Saving Result)
              </label>
              <select
                value={activeMatterId}
                onChange={(e) => setSelectedMatterId(e.target.value)}
                className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B] bg-slate-50 font-medium"
              >
                {bankruptcyMatters.length === 0 ? (
                  <option value="">Reference Only (No Bankruptcy Matter)</option>
                ) : (
                  bankruptcyMatters.map((m) => (
                    <option key={m.id} value={m.id}>{m.matterNumber} — {m.title}</option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                Household Size (Debtor + Dependents)
              </label>
              <select
                value={householdSize}
                onChange={(e) => setHouseholdSize(Number(e.target.value))}
                className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B] bg-slate-50 font-medium"
              >
                {Array.from({ length: 15 }, (_, i) => i + 1).map(s => (
                  <option key={s} value={s}>
                    {s} {s === 1 ? 'Person (Single Debtor)' : 'Persons Household'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Input
                label="Gross Current Monthly Income (CMI)"
                type="number"
                value={grossMonthlyIncome}
                onChange={(e) => setGrossMonthlyIncome(e.target.value)}
                min="0"
                step="0.01"
                placeholder="6-Month historical average"
                required
              />
              <span className="text-[10px] text-[#667085] mt-1 block">
                Includes wages, gross business income, pensions, and spouse contributions.
              </span>
            </div>

            <Input
              label={`Annual Median Family Income (Household of ${householdSize})`}
              type="number"
              min="1"
              step="0.01"
              value={annualMedian}
              onChange={(e) => setAnnualMedian(e.target.value)}
              helperText={
                published
                  ? `Published figure for ${filingDate ? `the saved filing date ${filingDate}` : 'a case filed today (no filing date is saved)'}.`
                  : 'No stored table covers the filing date. Enter the published figure.'
              }
              required
            />

            <Input
              label="Source and Date of the Median Figure"
              value={medianSource}
              onChange={(e) => setMedianSource(e.target.value)}
              placeholder="Where the figure was published, and its effective date"
              maxLength={250}
              required
            />

            <Button type="submit" variant="primary" size="md" icon={activeMatterId ? Save : Calculator} disabled={saving} className="w-full">
              {saving ? 'Saving...' : activeMatterId ? 'Calculate & Save to Matter' : 'Calculate Reference Benchmark'}
            </Button>
          </form>
        </div>

        {/* Results Card */}
        <div className="lg:col-span-2 space-y-4">
          {!result ? (
            <div className="bg-white p-8 rounded-lg border border-[#D9D6CF] shadow-sm text-center text-sm text-[#667085]">
              Enter the income and the current median family income to see the result.
            </div>
          ) : (
          <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF] pb-3">
              <div>
                <span className="text-[10px] text-[#667085] uppercase font-bold">Calculation Result:</span>
                <div className="flex items-center gap-2 mt-0.5">
                  {result.isBelowMedian ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 text-amber-600" />
                  )}
                  <h2 className="text-lg font-bold text-[#06244B]">
                    {result.isBelowMedian ? 'Below Utah Median Family Income' : 'Above Utah Median Family Income'}
                  </h2>
                </div>
              </div>

              <span
                className={`text-xs font-bold px-3 py-1 rounded-full border ${
                  result.isBelowMedian
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-amber-50 text-amber-900 border-amber-300'
                }`}
              >
                {result.isBelowMedian ? 'Form 122A-2 not needed' : 'Form 122A-2 required'}
              </span>
            </div>

            {/* Income Comparison Meters */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3 bg-slate-50 rounded border border-[#D9D6CF] space-y-1">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">
                  Debtor Annualized Income (CMI × 12):
                </span>
                <span className="text-2xl font-bold text-[#06244B]">
                  ${result.annualizedIncome.toLocaleString()}
                </span>
                <span className="text-[11px] text-[#667085] block">
                  (${result.grossMonthlyIncome.toLocaleString()} per month)
                </span>
              </div>

              <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] space-y-1">
                <span className="text-[10px] text-[#667085] uppercase font-bold block">
                  Utah Median Threshold (Family of {result.householdSize}):
                </span>
                <span className="text-2xl font-bold text-[#A4432B]">
                  ${result.medianAnnualThreshold.toLocaleString()}
                </span>
                <span className="text-[11px] text-[#667085] block">
                  (${Math.round(result.medianMonthlyThreshold).toLocaleString()} per month)
                </span>
              </div>
            </div>

            {/* Legal Analysis Callout */}
            <div
              className={`p-4 rounded-lg border text-xs leading-relaxed space-y-2 ${
                result.isBelowMedian
                  ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50/60 border-amber-200 text-amber-950'
              }`}
            >
              <div className="font-bold text-sm flex items-center gap-1.5">
                <Info className="w-4 h-4" />
                Statutory Legal Analysis:
              </div>
              <p>
                {result.isBelowMedian ? (
                  <>
                    Because the debtor's annualized current monthly income of <strong>${result.annualizedIncome.toLocaleString()}</strong> is less than or equal to the applicable Utah median family income of <strong>${result.medianAnnualThreshold.toLocaleString()}</strong>, the debtor passes the Form 122A-1 preliminary test. <strong>No presumption of abuse arises under 11 U.S.C. § 707(b)(2).</strong> Form 122A-2 expense deductions are not needed.
                  </>
                ) : (
                  <>
                    The debtor's annualized income of <strong>${result.annualizedIncome.toLocaleString()}</strong> exceeds the Utah median family income of <strong>${result.medianAnnualThreshold.toLocaleString()}</strong>. The debtor must complete Form 122A-2 to determine whether disposable income exceeds IRS National and Local Standards. If filing Chapter 13, the applicable commitment period is <strong>60 months</strong>.
                  </>
                )}
              </p>
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}

