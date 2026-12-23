import React, { useState, useEffect } from 'react';
import {
  X,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  AlertTriangle,
  Landmark,
  ShieldCheck,
  DollarSign,
  FileText,
  User,
  Users,
  Building,
  Car,
  Home,
  FileCheck,
  Flame,
  Info
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useClients } from '../../../context/ClientContext';
import { useAuth } from '../../../hooks/useAuth';
import { useToast } from '../../../components/ui/Toast';
import { matterService } from '../../../services/matterService';
import { bankruptcyService } from '../../../services/bankruptcyService';
import { evaluateMeansTest } from '../../../data/utahMeansTestHelper';
import { calculateExemptionEquity } from '../../../data/utahExemptionsHelper';

export function DebtorIntakeWizardModal({ isOpen, onClose, onComplete }) {
  const { clients } = useClients();
  const { currentUser } = useAuth();
  const { addToast } = useToast();
  const [currentStep, setCurrentStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Debtor & Joint Debtor Demographics
  const [clientId, setClientId] = useState('');
  const [debtorName, setDebtorName] = useState('');
  const [ssnLast4, setSsnLast4] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('Salt Lake City');
  const [state, setState] = useState('UT');
  const [zipCode, setZipCode] = useState('84101');
  const [county, setCounty] = useState('Salt Lake County');
  const [isJointFiling, setIsJointFiling] = useState(false);
  const [jointDebtorName, setJointDebtorName] = useState('');
  const [jointSsnLast4, setJointSsnLast4] = useState('');
  const [maritalStatus, setMaritalStatus] = useState('Single');
  const [employer, setEmployer] = useState('');
  const [yearsEmployed, setYearsEmployed] = useState(0);
  const [meeting341Date, setMeeting341Date] = useState('');

  useEffect(() => {
    if (clients.length > 0 && !clientId) {
      setClientId(clients[0].id);
    }
  }, [clients, clientId]);

  // Step 2: Income, Census & Means-Test
  const [householdSize, setHouseholdSize] = useState(1);
  const [debtorMonthlyGross, setDebtorMonthlyGross] = useState(0);
  const [spouseMonthlyGross, setSpouseMonthlyGross] = useState(0);
  const [annualMedian, setAnnualMedian] = useState(''); // entered by the firm; no figures are stored here
  const [targetChapter, setTargetChapter] = useState('Chapter 7');

  // Step 3: Real & Personal Property Assets
  const [homesteadValue, setHomesteadValue] = useState(0);
  const [mortgageBalance, setMortgageBalance] = useState(0);
  const [homesteadLimit, setHomesteadLimit] = useState('');
  const [vehicleValue, setVehicleValue] = useState(0);
  const [vehicleLien, setVehicleLien] = useState(0);
  const [vehicleLimit, setVehicleLimit] = useState('');
  const [bankCash, setBankCash] = useState(0);
  const [retirementValue, setRetirementValue] = useState(0);
  const [personalProperty, setPersonalProperty] = useState(0);

  // Step 4: Creditor Schedules
  const [priorityDebt, setPriorityDebt] = useState(0);
  const [unsecuredDebt, setUnsecuredDebt] = useState(0);
  const [isEmergencyFiling, setIsEmergencyFiling] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState('Imminent Bank Account Garnishment / Sheriff Sale');

  // Step 5: Section 521 Statutory Checklist
  const [hasCreditCounseling, setHasCreditCounseling] = useState(false);
  const [ccCertNumber, setCcCertNumber] = useState('');
  const [hasPayStubs60Days, setHasPayStubs60Days] = useState(false);
  const [hasTaxReturns2Years, setHasTaxReturns2Years] = useState(false);
  const [hasBankStatements60Days, setHasBankStatements60Days] = useState(false);
  const [hasAffidavitSigned, setHasAffidavitSigned] = useState(false);

  // Computed Values
  const totalMonthlyGross = Number(debtorMonthlyGross) + (isJointFiling ? Number(spouseMonthlyGross) : 0);
  const annualizedIncome = totalMonthlyGross * 12;
  const meansTest = evaluateMeansTest(householdSize, totalMonthlyGross, annualMedian); // null until the median is entered

  // Real estate equity & exemptions
  const realEstateEquity = Math.max(0, Number(homesteadValue) - Number(mortgageBalance));
  const homesteadResult = calculateExemptionEquity({
    fairMarketValue: homesteadValue,
    securedLiens: mortgageBalance,
    exemptionLimit: homesteadLimit,
  });

  // Vehicle equity & exemptions
  const vehicleEquity = Math.max(0, Number(vehicleValue) - Number(vehicleLien));
  const vehicleResult = calculateExemptionEquity({
    fairMarketValue: vehicleValue,
    securedLiens: vehicleLien,
    exemptionLimit: vehicleLimit,
  });

  // Total secured debt
  const totalSecuredDebt = Number(mortgageBalance) + Number(vehicleLien);
  const totalAssets = Number(homesteadValue) + Number(vehicleValue) + Number(bankCash) + Number(retirementValue) + Number(personalProperty);

  if (!isOpen) return null;

  const handleNext = () => {
    if (currentStep === 1 && !debtorName.trim()) {
      addToast('Please enter primary debtor full legal name.', 'error');
      return;
    }
    if (currentStep === 1 && !clientId) {
      addToast('Please select a Client record.', 'error');
      return;
    }
    setCurrentStep(prev => Math.min(prev + 1, 5));
  };

  const handleBack = () => {
    setCurrentStep(prev => Math.max(prev - 1, 1));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!clientId) {
      addToast('Please select a Client record.', 'error');
      setCurrentStep(1);
      return;
    }
    if (!debtorName.trim()) {
      addToast('Please enter primary debtor name.', 'error');
      setCurrentStep(1);
      return;
    }

    setSubmitting(true);
    try {
      const todayIso = new Date().toISOString().split('T')[0];
      const meansStatusText = !meansTest
        ? 'Pending Means-Test'
        : meansTest.isBelowMedian
        ? 'Below Utah Median (Passed Form 122A-1)'
        : 'Above Median (Form 122A-2 Rebuttal)';
      const petitionStatus = isEmergencyFiling
        ? 'Emergency Filing (14-Day Deficiency)'
        : 'Pre-Filing';

      const createdMatter = await matterService.createMatter({
        title: `${targetChapter} Petition - ${debtorName.trim()}`,
        clientId,
        practiceAreaId: 'pa-bk',
        responsibleAttorneyId: currentUser?.id || 'usr-1',
        billingType: 'Flat Fee',
        flatFeeAmount: 0,
        status: 'Active',
        openDate: todayIso,
      });

      await bankruptcyService.saveBankruptcyCase(createdMatter.id, {
        chapter: targetChapter,
        courtDistrict: 'District of Utah',
        courtDivision: county || 'Salt Lake City',
        debtorType: isJointFiling ? 'Joint' : 'Individual',
        filingDate: todayIso,
        meeting341Date: meeting341Date || undefined,
        status: petitionStatus,
        householdSize: Number(householdSize) || 1,
        monthlyGrossIncome: totalMonthlyGross,
        meansTestStatus: meansStatusText,
        totalSecuredDebt,
        totalUnsecuredDebt: Number(unsecuredDebt) || 0,
        totalPriorityDebt: Number(priorityDebt) || 0,
        totalAssets,
        notes: isEmergencyFiling
          ? `Emergency petition filed: ${emergencyReason}`
          : `Comprehensive ${targetChapter} debtor intake completed for ${debtorName.trim()}.`,
      });

      addToast(`Bankruptcy docket ${createdMatter.matterNumber} created and persisted.`, 'success');
      if (onComplete) await onComplete(createdMatter);
      onClose();
    } catch (err) {
      addToast(err?.message || 'Failed to create bankruptcy docket.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    { num: 1, title: 'Demographics & Venue', icon: User },
    { num: 2, title: 'Income & Means-Test', icon: DollarSign },
    { num: 3, title: 'Assets & Exemptions', icon: Home },
    { num: 4, title: 'Creditors & Liabilities', icon: Landmark },
    { num: 5, title: 'Sec 521 & ECF Review', icon: FileCheck },
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 flex items-center justify-center p-2 sm:p-4 transition-opacity">
      <div className="w-full max-w-4xl bg-white rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="p-4 bg-[#06244B] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-[#D9D6CF]">
              <Landmark className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">Structured Debtor Intake &amp; Means-Test Wizard</h3>
                <span className="text-[10px] font-bold bg-[#A4432B] px-2 py-0.5 rounded text-white uppercase tracking-wider">
                  FRBP Form 101/122
                </span>
              </div>
              <p className="text-xs text-slate-300">
                U.S. Bankruptcy Court, District of Utah • Step-by-step statutory qualification
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Wizard Step Navigation Indicator */}
        <div className="flex overflow-x-auto sm:grid sm:grid-cols-5 border-b border-[#D9D6CF] bg-[#F5F0E5] text-xs no-scrollbar">
          {steps.map((s) => {
            const Icon = s.icon;
            const isCompleted = currentStep > s.num;
            const isCurrent = currentStep === s.num;
            return (
              <button
                key={s.num}
                onClick={() => setCurrentStep(s.num)}
                className={`p-3 flex items-center gap-2 text-left border-b-2 transition-all ${
                  isCurrent
                    ? 'border-[#A4432B] bg-white text-[#A4432B] font-bold shadow-sm'
                    : isCompleted
                    ? 'border-emerald-600 bg-white/60 text-emerald-800 font-semibold'
                    : 'border-transparent text-[#667085] hover:bg-white/40'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isCurrent
                      ? 'bg-[#A4432B] text-white'
                      : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.num}
                </div>
                <div className="hidden sm:block truncate">
                  <div className="text-[10px] uppercase tracking-wider opacity-75">Step {s.num}</div>
                  <div className="truncate font-medium">{s.title}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Wizard Step Body */}
        <div className="flex-1 overflow-y-auto p-6 text-xs text-[#202A35]">
          {/* STEP 1: Debtor & Joint Debtor Demographics */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-2 text-blue-900">
                <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Venue &amp; Jurisdiction (28 U.S.C. § 1408):</strong> Debtor must have resided, had principal place of business, or principal assets in the District of Utah for 180 days prior to filing.
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3 p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-slate-200 pb-1.5 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#A4432B]" /> Primary Debtor Information
                  </h4>
                  <div>
                    <label className="block text-xs font-semibold text-[#202A35] mb-1">
                      Client Record *
                    </label>
                    <select
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      required
                      className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                    >
                      <option value="">Select Client...</option>
                      {clients.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.clientNumber || cl.id} — {cl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Input
                      label="Primary Debtor Full Legal Name *"
                      value={debtorName}
                      onChange={(e) => setDebtorName(e.target.value)}
                      placeholder="e.g. Rachel Lynn Walker"
                      required
                    />
                  </div>
                  <div>
                    <Input
                      label="Section 341 Meeting Date (Optional)"
                      type="date"
                      value={meeting341Date}
                      onChange={(e) => setMeeting341Date(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      label="SSN (Last 4 Digits)"
                      value={ssnLast4}
                      onChange={(e) => setSsnLast4(e.target.value)}
                      placeholder="e.g. 4410"
                      maxLength={4}
                    />
                    <Input
                      label="Phone Number"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(801) 555-0100"
                    />
                  </div>
                  <div>
                    <Input
                      label="Email Address"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="rachel.walker@clientmail.org"
                    />
                  </div>
                  <div>
                    <Input
                      label="Street Address"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      placeholder="e.g. 1420 East 3900 South"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Input
                      label="City"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                    <Input
                      label="State"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      disabled
                    />
                    <Input
                      label="ZIP Code"
                      value={zipCode}
                      onChange={(e) => setZipCode(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                        Utah County Venue
                      </label>
                      <select
                        value={county}
                        onChange={(e) => setCounty(e.target.value)}
                        className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                      >
                        <option value="Salt Lake County">Salt Lake County</option>
                        <option value="Utah County">Utah County (Provo/Orem)</option>
                        <option value="Davis County">Davis County</option>
                        <option value="Weber County">Weber County (Ogden)</option>
                        <option value="Washington County">Washington County (St. George)</option>
                        <option value="Cache County">Cache County (Logan)</option>
                        <option value="Summit County">Summit County</option>
                        <option value="Tooele County">Tooele County</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                        Marital Status
                      </label>
                      <select
                        value={maritalStatus}
                        onChange={(e) => setMaritalStatus(e.target.value)}
                        className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                      >
                        <option value="Single">Single / Unmarried</option>
                        <option value="Married Filing Jointly">Married Filing Jointly</option>
                        <option value="Married Filing Separately">Married Filing Separately</option>
                        <option value="Divorced">Divorced / Legally Separated</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <h4 className="font-bold text-xs uppercase text-[#06244B] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#A4432B]" /> Joint Debtor / Spouse
                    </h4>
                    <label className="flex items-center gap-1 text-xs cursor-pointer font-semibold text-[#A4432B]">
                      <input
                        type="checkbox"
                        checked={isJointFiling}
                        onChange={(e) => setIsJointFiling(e.target.checked)}
                        className="rounded border-[#D9D6CF] text-[#A4432B] focus:ring-[#A4432B]"
                      />
                      <span>Joint Petition</span>
                    </label>
                  </div>

                  {isJointFiling ? (
                    <div className="space-y-3">
                      <div>
                        <Input
                          label="Joint Debtor Full Legal Name *"
                          value={jointDebtorName}
                          onChange={(e) => setJointDebtorName(e.target.value)}
                          placeholder="e.g. David Mark Walker"
                          required={isJointFiling}
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <Input
                          label="Joint SSN (Last 4 Digits)"
                          value={jointSsnLast4}
                          onChange={(e) => setJointSsnLast4(e.target.value)}
                          placeholder="e.g. 8831"
                          maxLength={4}
                        />
                        <Input
                          label="Spouse Monthly Gross ($)"
                          type="number"
                          value={spouseMonthlyGross}
                          onChange={(e) => setSpouseMonthlyGross(Number(e.target.value))}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-[#667085] space-y-2">
                      <Users className="w-8 h-8 mx-auto text-slate-300" />
                      <p>Single individual debtor petition selected.</p>
                      <p className="text-[11px] text-slate-400">
                        Check "Joint Petition" above if both spouses are co-petitioners filing under 11 U.S.C. § 302.
                      </p>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <h5 className="font-bold text-[11px] uppercase text-[#06244B]">Primary Debtor Employment</h5>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input
                        label="Employer Name"
                        value={employer}
                        onChange={(e) => setEmployer(e.target.value)}
                        placeholder="e.g. Intermountain Health"
                      />
                      <Input
                        label="Years at Employer"
                        type="number"
                        step="0.5"
                        value={yearsEmployed}
                        onChange={(e) => setYearsEmployed(Number(e.target.value))}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Income, Census & Means Test */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-amber-950">
                <Landmark className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Form 122 Means-Test Screening (11 U.S.C. § 707(b)(7)):</strong> Compare debtor’s annualized Current Monthly Income (CMI) against Utah median family income based on household size.
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-3">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-slate-200 pb-1.5">
                    1. Household Census
                  </h4>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                      Household Family Size
                    </label>
                    <select
                      value={householdSize}
                      onChange={(e) => { setHouseholdSize(Number(e.target.value)); setAnnualMedian(''); }}
                      className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-bold text-[#06244B]"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8].map(size => (
                        <option key={size} value={size}>
                          {size} Person{size > 1 ? 's' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Input
                      label="Primary Debtor Monthly Gross ($)"
                      type="number"
                      value={debtorMonthlyGross}
                      onChange={(e) => setDebtorMonthlyGross(Number(e.target.value))}
                      required
                    />
                  </div>
                  {isJointFiling && (
                    <div>
                      <Input
                        label="Joint Debtor / Spouse Monthly Gross ($)"
                        type="number"
                        value={spouseMonthlyGross}
                        onChange={(e) => setSpouseMonthlyGross(Number(e.target.value))}
                      />
                    </div>
                  )}
                  <Input
                    label="Annual Median Family Income ($)"
                    type="number"
                    min="1"
                    value={annualMedian}
                    onChange={(e) => setAnnualMedian(e.target.value)}
                    helperText="Current U.S. Trustee Program figure for this household size, confirmed by the attorney. Leave blank to do the test later."
                  />
                  <div className="p-2.5 bg-white rounded border border-[#D9D6CF] space-y-1">
                    <div className="flex justify-between text-xs">
                      <span>Total Monthly Gross:</span>
                      <strong>${totalMonthlyGross.toLocaleString()}/mo</strong>
                    </div>
                    <div className="flex justify-between text-xs text-[#06244B]">
                      <span>Annualized CMI:</span>
                      <strong className="text-sm font-bold">${annualizedIncome.toLocaleString()}</strong>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-2 p-4 bg-white border border-[#D9D6CF] rounded-lg space-y-4 shadow-sm">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-[#D9D6CF] pb-1.5 flex justify-between items-center">
                    <span>2. Utah Median Family Comparison (Form 122A-1)</span>
                    <span className="font-mono text-[11px] text-[#667085]">
                      {meansTest ? `Median entered: $${meansTest.medianAnnualThreshold.toLocaleString()}` : 'Median not entered'}
                    </span>
                  </h4>

                  {!meansTest ? (
                    <div className="p-4 rounded-lg border bg-slate-50 border-[#D9D6CF] text-[#667085]">
                      Enter the median family income to compare it with the debtor's income. Without it the case is saved as “Pending Means-Test”.
                    </div>
                  ) : (
                  <div className={`p-4 rounded-lg border ${
                    meansTest.isBelowMedian
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}>
                    <div className="flex items-center gap-2 font-bold text-sm">
                      {meansTest.isBelowMedian ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                          <span>BELOW UTAH MEDIAN — CHAPTER 7 PRESUMPTION OF ABUSE DOES NOT ARISE</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-5 h-5 text-amber-600" />
                          <span>ABOVE UTAH MEDIAN — FORM 122A-2 MEANS-TEST OR CHAPTER 13 REQUIRED</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed">
                      {meansTest.isBelowMedian
                        ? `Debtor annualized gross income ($${annualizedIncome.toLocaleString()}) is below the Utah median family income ($${meansTest.medianAnnualThreshold.toLocaleString()}) for a household of ${householdSize}. Debtor qualifies for expedited Chapter 7 liquidation without expense deductions.`
                        : `Debtor annualized gross income ($${annualizedIncome.toLocaleString()}) exceeds the Utah median ($${meansTest.medianAnnualThreshold.toLocaleString()}). Debtor must submit full IRS National and Local expense deductions or execute a 60-month Chapter 13 repayment plan.`
                      }
                    </p>
                  </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                      Designate Target Bankruptcy Chapter
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        { ch: 'Chapter 7', label: 'Chapter 7 (Liquidation)', sub: 'Fast 90-120 day debt elimination' },
                        { ch: 'Chapter 13', label: 'Chapter 13 (Wage Earner)', sub: '3-5 year cure plan for arrears' },
                        { ch: 'Chapter 11', label: 'Chapter 11 (Subchapter V)', sub: 'Small business reorganization' }
                      ].map(opt => (
                        <div
                          key={opt.ch}
                          onClick={() => setTargetChapter(opt.ch)}
                          className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${
                            targetChapter === opt.ch
                              ? 'border-[#A4432B] bg-[#F5F0E5]/60 text-[#06244B]'
                              : 'border-[#D9D6CF] bg-white hover:border-slate-400'
                          }`}
                        >
                          <div className="font-bold text-xs">{opt.label}</div>
                          <div className="text-[10px] text-[#667085] mt-0.5">{opt.sub}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Assets, Property & Utah Exemptions */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 border border-[#D9D6CF] rounded-lg flex items-center justify-between text-xs">
                <div>
                  <strong className="text-[#06244B]">Property Exemptions:</strong>
                  <span className="text-[#667085] block">Utah is an 'opt-out' state; debtors must claim state exemptions. Enter the current limits as confirmed by the attorney, including any increase for joint debtors.</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Real Property */}
                <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg space-y-3 shadow-sm">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-[#D9D6CF] pb-1.5 flex items-center gap-1.5">
                    <Home className="w-4 h-4 text-[#A4432B]" /> Real Property (Primary Residence)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      label="Fair Market Value ($)"
                      type="number"
                      value={homesteadValue}
                      onChange={(e) => setHomesteadValue(Number(e.target.value))}
                    />
                    <Input
                      label="Mortgage Payoff ($)"
                      type="number"
                      value={mortgageBalance}
                      onChange={(e) => setMortgageBalance(Number(e.target.value))}
                    />
                  </div>
                  <Input
                    label="Homestead Exemption Limit ($)"
                    type="number"
                    min="0"
                    value={homesteadLimit}
                    onChange={(e) => setHomesteadLimit(e.target.value)}
                  />
                  <div className="p-2.5 bg-slate-50 rounded border border-[#D9D6CF] space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>Net Real Estate Equity:</span>
                      <strong>${realEstateEquity.toLocaleString()}</strong>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Utah Homestead Exemption Applied:</span>
                      <strong>{homesteadResult ? `-$${homesteadResult.appliedExemption.toLocaleString()}` : 'Limit not entered'}</strong>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                      <span className={homesteadResult?.unexemptExposedEquity > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        Non-Exempt Trustee Exposure:
                      </span>
                      <span>{homesteadResult ? `$${homesteadResult.unexemptExposedEquity.toLocaleString()}` : '—'}</span>
                    </div>
                  </div>
                </div>

                {/* Motor Vehicles & Cash */}
                <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg space-y-3 shadow-sm">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-[#D9D6CF] pb-1.5 flex items-center gap-1.5">
                    <Car className="w-4 h-4 text-[#A4432B]" /> Vehicles &amp; Liquid Funds
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      label="Vehicle Fair Market Value ($)"
                      type="number"
                      value={vehicleValue}
                      onChange={(e) => setVehicleValue(Number(e.target.value))}
                    />
                    <Input
                      label="Auto Loan Payoff ($)"
                      type="number"
                      value={vehicleLien}
                      onChange={(e) => setVehicleLien(Number(e.target.value))}
                    />
                  </div>
                  <Input
                    label="Motor Vehicle Exemption Limit ($)"
                    type="number"
                    min="0"
                    value={vehicleLimit}
                    onChange={(e) => setVehicleLimit(e.target.value)}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      label="Cash &amp; Bank Checking/Savings ($)"
                      type="number"
                      value={bankCash}
                      onChange={(e) => setBankCash(Number(e.target.value))}
                    />
                    <Input
                      label="401(k) / IRA ($)"
                      type="number"
                      value={retirementValue}
                      onChange={(e) => setRetirementValue(Number(e.target.value))}
                    />
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-[#D9D6CF] space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>Vehicle Net Equity:</span>
                      <strong>${vehicleEquity.toLocaleString()}</strong>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Utah Vehicle Exemption Applied:</span>
                      <strong>{vehicleResult ? `-$${vehicleResult.appliedExemption.toLocaleString()}` : 'Limit not entered'}</strong>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                      <span className={vehicleResult?.unexemptExposedEquity > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        Non-Exempt Vehicle Exposure:
                      </span>
                      <span>{vehicleResult ? `$${vehicleResult.unexemptExposedEquity.toLocaleString()}` : '—'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Creditors & Liabilities */}
          {currentStep === 4 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-3">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-slate-200 pb-1.5">
                    Schedule D - Secured
                  </h4>
                  <div className="text-xl font-bold text-[#06244B]">
                    ${totalSecuredDebt.toLocaleString()}
                  </div>
                  <p className="text-[11px] text-[#667085]">
                    Compiled from Real Estate Mortgage ($ {mortgageBalance.toLocaleString()}) and Auto Liens ($ {vehicleLien.toLocaleString()}).
                  </p>
                </div>

                <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-3">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-slate-200 pb-1.5">
                    Schedule E - Priority Unsecured
                  </h4>
                  <Input
                    label="Taxes &amp; Domestic Support ($)"
                    type="number"
                    value={priorityDebt}
                    onChange={(e) => setPriorityDebt(Number(e.target.value))}
                  />
                  <p className="text-[11px] text-[#667085]">
                    Non-dischargeable tax claims to IRS/Utah State Tax Commission or DSO obligations.
                  </p>
                </div>

                <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-3">
                  <h4 className="font-bold text-xs uppercase text-[#06244B] border-b border-slate-200 pb-1.5">
                    Schedule F - General Unsecured
                  </h4>
                  <Input
                    label="Credit Cards &amp; Medical Debt ($)"
                    type="number"
                    value={unsecuredDebt}
                    onChange={(e) => setUnsecuredDebt(Number(e.target.value))}
                  />
                  <p className="text-[11px] text-[#667085]">
                    Dischargeable unsecured consumer credit, hospital bills, and promissory notes.
                  </p>
                </div>
              </div>

              {/* Emergency Fast-Track Section */}
              <div className={`p-4 rounded-lg border ${
                isEmergencyFiling
                  ? 'bg-red-50 border-red-300 text-red-950'
                  : 'bg-white border-[#D9D6CF]'
              } space-y-3`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Flame className={`w-5 h-5 ${isEmergencyFiling ? 'text-red-600' : 'text-[#667085]'}`} />
                    <div>
                      <span className="font-bold text-sm block">
                        Emergency 'Bare-Bones' Fast-Track Filing (14-Day Deficiency Window)
                      </span>
                      <span className="text-[11px] text-[#667085]">
                        Files Voluntary Petition + Creditor Matrix to invoke immediate 11 U.S.C. § 362 Automatic Stay.
                      </span>
                    </div>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-red-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isEmergencyFiling}
                      onChange={(e) => setIsEmergencyFiling(e.target.checked)}
                      className="rounded border-[#D9D6CF] text-red-600 focus:ring-red-600 w-4 h-4"
                    />
                    <span>TRIGGER EMERGENCY STAY</span>
                  </label>
                </div>

                {isEmergencyFiling && (
                  <div className="space-y-2 pt-2 border-t border-red-200">
                    <label className="block text-[11px] font-semibold text-red-900 uppercase">
                      Exigent Emergency Circumstance
                    </label>
                    <select
                      value={emergencyReason}
                      onChange={(e) => setEmergencyReason(e.target.value)}
                      className="w-full text-xs p-2 rounded border border-red-300 bg-white font-medium"
                    >
                      <option value="Imminent Bank Account Garnishment">Imminent Bank Account Garnishment</option>
                      <option value="Foreclosure Sale Scheduled in < 48 Hours">Foreclosure Sale Scheduled in &lt; 48 Hours</option>
                      <option value="Vehicle Repossession in Progress">Vehicle Repossession in Progress</option>
                      <option value="Eviction Lockout / Sheriff Writ of Restitution">Eviction Lockout / Sheriff Writ of Restitution</option>
                    </select>
                    <div className="text-[11px] text-red-800">
                      * Note: Counsel has <strong>14 calendar days</strong> from petition filing to upload full Schedules A-J, Form 122, and Statement of Financial Affairs to prevent automatic dismissal.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: Section 521 Statutory Checklist & ECF Transmission */}
          {currentStep === 5 && (
            <div className="space-y-4">
              <div className="border border-[#D9D6CF] rounded-lg overflow-hidden bg-white shadow-sm">
                <div className="p-3 bg-[#06244B] text-white flex justify-between items-center">
                  <div className="flex items-center gap-2 font-bold text-xs uppercase">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    11 U.S.C. § 521 Mandatory Filing Requirements Checklist
                  </div>
                  <span className="text-[10px] bg-emerald-700 text-white font-bold px-2 py-0.5 rounded">
                    UTAH DISTRICT LOCAL RULE 1007
                  </span>
                </div>

                <div className="p-4 space-y-3 divide-y divide-[#D9D6CF]">
                  <label className="flex items-start gap-3 cursor-pointer pt-2 first:pt-0">
                    <input
                      type="checkbox"
                      checked={hasCreditCounseling}
                      onChange={(e) => setHasCreditCounseling(e.target.checked)}
                      className="mt-0.5 rounded border-[#D9D6CF] text-emerald-600 focus:ring-emerald-600 w-4 h-4"
                    />
                    <div className="flex-1">
                      <div className="font-bold text-xs text-[#06244B]">
                        1. Pre-Petition Credit Counseling Certificate (11 U.S.C. § 109(h))
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        Debtor must complete counseling from an approved agency within 180 days prior to filing.
                      </div>
                      {hasCreditCounseling && (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-[10px] text-slate-500 font-mono">Agency Cert #:</span>
                          <input
                            type="text"
                            value={ccCertNumber}
                            onChange={(e) => setCcCertNumber(e.target.value)}
                            className="text-[10px] p-1 font-mono border border-[#D9D6CF] rounded bg-white w-48"
                          />
                        </div>
                      )}
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer pt-3">
                    <input
                      type="checkbox"
                      checked={hasPayStubs60Days}
                      onChange={(e) => setHasPayStubs60Days(e.target.checked)}
                      className="mt-0.5 rounded border-[#D9D6CF] text-emerald-600 focus:ring-emerald-600 w-4 h-4"
                    />
                    <div className="flex-1">
                      <div className="font-bold text-xs text-[#06244B]">
                        2. Payment Advices / Pay Stubs for Last 60 Days (§ 521(a)(1)(B)(iv))
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        Copies of all payment advices or other evidence of payment received within 60 days before petition date.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer pt-3">
                    <input
                      type="checkbox"
                      checked={hasTaxReturns2Years}
                      onChange={(e) => setHasTaxReturns2Years(e.target.checked)}
                      className="mt-0.5 rounded border-[#D9D6CF] text-emerald-600 focus:ring-emerald-600 w-4 h-4"
                    />
                    <div className="flex-1">
                      <div className="font-bold text-xs text-[#06244B]">
                        3. Federal Income Tax Returns (Past 2 Years) (§ 521(e)(2))
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        Most recent tax year return must be transmitted to trustee at least 7 days before § 341 meeting.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer pt-3">
                    <input
                      type="checkbox"
                      checked={hasBankStatements60Days}
                      onChange={(e) => setHasBankStatements60Days(e.target.checked)}
                      className="mt-0.5 rounded border-[#D9D6CF] text-emerald-600 focus:ring-emerald-600 w-4 h-4"
                    />
                    <div className="flex-1">
                      <div className="font-bold text-xs text-[#06244B]">
                        4. Bank Account Statements (Past 60 Days Pre-Petition)
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        Includes checking, savings, money market, and electronic payment processor accounts (Venmo/PayPal).
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer pt-3">
                    <input
                      type="checkbox"
                      checked={hasAffidavitSigned}
                      onChange={(e) => setHasAffidavitSigned(e.target.checked)}
                      className="mt-0.5 rounded border-[#D9D6CF] text-emerald-600 focus:ring-emerald-600 w-4 h-4"
                    />
                    <div className="flex-1">
                      <div className="font-bold text-xs text-[#06244B]">
                        5. Debtor Declaration &amp; Attorney Electronic Signature (FRBP 1008)
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        Debtor verification under penalty of perjury for Voluntary Petition Form 101.
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Official Court ECF Transmission Notice */}
              <div className="p-4 bg-[#F5F0E5] border border-[#D9D6CF] rounded-lg text-xs space-y-2">
                <div className="flex items-center gap-2 text-[#06244B] font-bold">
                  <Landmark className="w-4 h-4 text-[#A4432B]" />
                  <span>OFFICIAL COURT CM/ECF TRANSMISSION NOTICE</span>
                </div>
                <p className="text-[#202A35] leading-relaxed">
                  This system organizes and validates debtor schedules and the creditor matrix for counsel review under Federal Rules of Bankruptcy Procedure (FRBP) and District of Utah guidelines. The final electronic filing submission must be verified and executed through the official CM/ECF court portal by counsel of record.
                </p>
                <div className="flex items-center gap-4 text-[11px] font-mono text-[#667085] pt-1">
                  <span>Venue: District of Utah (Salt Lake City)</span>
                  <span>Chapter: {targetChapter}</span>
                  <span>Total Liabilities: ${(totalSecuredDebt + priorityDebt + unsecuredDebt).toLocaleString()}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer / Navigation Controls */}
        <div className="p-4 bg-slate-50 border-t border-[#D9D6CF] flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={currentStep === 1 ? onClose : handleBack}
            icon={currentStep > 1 ? ChevronLeft : undefined}
          >
            {currentStep === 1 ? 'Cancel' : 'Previous Step'}
          </Button>

          <div className="text-xs text-[#667085]">
            Step <span className="font-bold text-[#06244B]">{currentStep}</span> of 5
          </div>

          {currentStep < 5 ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleNext}
            >
              Next Step &rarr;
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={CheckCircle2}
              onClick={handleSubmit}
              disabled={submitting}
              className="bg-emerald-700 hover:bg-emerald-800"
            >
              {submitting ? 'Saving Docket...' : 'Complete Intake & Open Docket'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

