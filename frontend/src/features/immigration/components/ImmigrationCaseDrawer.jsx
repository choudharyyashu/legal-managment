import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Users, Plane, FileCheck, Clock, Award, Layers } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { ImmigrationEvidenceChecklist } from './ImmigrationEvidenceChecklist';
import { FilingPackageAssemblerModal } from './FilingPackageAssemblerModal';
import { documentService } from '../../../services/documentService';

const usDay = (v) => (v ? new Date(v).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }) : '');

export function ImmigrationCaseDrawer({ isOpen, onClose, immigrationCase }) {
  const [activeTab, setActiveTab] = useState('parties'); // 'parties', 'timeline', 'evidence', 'package', 'deadlines'
  const [isAssemblerOpen, setIsAssemblerOpen] = useState(false);
  const currentCase = immigrationCase;
  const matterId = currentCase?.matterId || currentCase?.id;
  const [facts, setFacts] = useState({});

  useEffect(() => {
    if (!isOpen || !matterId) return undefined;
    let current = true;
    setFacts({});
    Promise.all([documentService.getImmigrationProfile(matterId), documentService.getFormsPackage(matterId, [])])
      .then(([profile, pack]) => current && setFacts({ profile, pack }))
      .catch((err) => current && setFacts({ error: err?.message || 'The answers could not be loaded.' }));
    return () => {
      current = false;
    };
    // Read again after the forms window closes.
  }, [isOpen, matterId, isAssemblerOpen]);

  if (!isOpen || !currentCase) return null;

  const profile = facts.profile?.roles.find((r) => r.role === 'beneficiary')?.questions || [];
  const fact = (name) => {
    const q = profile.find((x) => x.fact === `beneficiary.${name}`);
    return [q?.value || q?.derived].filter((v) => v && !v.startsWith('~'))[0] || '';
  };
  const receipts = currentCase.receipts || [];
  const dates = [
    ['Authorized stay ends', fact('stayUntil')],
    ['Passport expires', fact('passportExpires')],
    ...receipts.flatMap((r) => [
      [`Answer to the request for evidence, ${r.receiptNumber}`, usDay(r.rfeDueDate)],
      [`Biometrics, ${r.receiptNumber}`, usDay(r.biometricsDate)],
      [`Interview, ${r.receiptNumber}`, usDay(r.interviewDate)],
    ]),
  ].filter(([, v]) => v);
  const arrival = [
    ['Last arrival', fact('entryDate')],
    ['Place of arrival', [fact('entryCity'), fact('entryState')].filter(Boolean).join(', ')],
    ['Class of admission', fact('admissionClass') || currentCase.classOfAdmission],
    ['Form I-94 number', currentCase.i94Number],
    ['Authorized stay until', fact('stayUntil')],
    ['Passport, country', fact('passportCountry')],
  ];
  const questionnaire = `/immigration/questionnaires?matter=${matterId}`;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 flex justify-end transition-opacity">
      <div className="w-full max-w-4xl bg-white h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-4 bg-[#06244B] text-white flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs bg-white/10 px-2 py-0.5 rounded">
                {currentCase.matterNumber}
              </span>
              <span className="text-xs bg-[#A4432B] px-2 py-0.5 rounded font-semibold">
                {currentCase.category}
              </span>
            </div>
            <h2 className="text-base font-bold mt-1 text-white truncate max-w-2xl">
              {currentCase.title}
            </h2>
            <div className="text-xs text-slate-300 mt-0.5 flex gap-4">
              <span>Beneficiary: <strong>{currentCase.beneficiaryName}</strong></span>
              <span>A-Number: <strong>{currentCase.alienNumber}</strong></span>
              <span>USCIS Receipt: <strong>{currentCase.receiptNumber}</strong></span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-4 bg-[#F5F0E5] border-b border-[#D9D6CF] overflow-x-auto text-xs">
          {[
            { id: 'parties', label: '1. Parties & Sponsor', icon: Users },
            { id: 'timeline', label: '2. Arrival & I-94', icon: Plane },
            { id: 'evidence', label: '3. Evidence Checklist', icon: FileCheck },
            { id: 'package', label: '4. Forms & Review', icon: Award },
            { id: 'deadlines', label: '5. Dates', icon: Clock },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-3 font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-all ${
                  isActive
                    ? 'border-[#A4432B] text-[#A4432B] bg-white'
                    : 'border-transparent text-[#667085] hover:text-[#06244B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs text-[#202A35]">
          {/* Tab 1: Parties & Sponsor */}
          {activeTab === 'parties' && (
            <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg text-xs space-y-3">
              {facts.error && <p role="alert" className="text-[#B42318]">{facts.error}</p>}
              {!facts.pack && !facts.error && <p className="text-[#667085]">Loading…</p>}
              <dl className="grid sm:grid-cols-2 gap-3">
                {(facts.pack?.parties || []).map((p) => (
                  <div key={`${p.role}-${p.name}`}>
                    <dt className="text-[#667085]">{p.role}</dt>
                    <dd className="font-semibold text-[#06244B]">{p.name}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-[#667085]">Country of citizenship</dt>
                  <dd className="font-semibold text-[#06244B]">{currentCase.countryOfCitizenship || 'Not saved'}</dd>
                </div>
              </dl>
              <p className="text-[#667085]">Each person has their own answers in the <Link to={questionnaire} className="underline">questionnaire</Link>. Compare the sponsor’s income with the current Form I-864P before filing.</p>
            </div>
          )}

          {/* Tab 2: Arrival */}
          {activeTab === 'timeline' && (
            <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg text-xs space-y-3">
              {facts.error && <p role="alert" className="text-[#B42318]">{facts.error}</p>}
              <dl className="grid sm:grid-cols-2 gap-3">
                {arrival.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[#667085]">{label}</dt>
                    <dd className="font-semibold text-[#06244B]">{value || 'Not saved'}</dd>
                  </div>
                ))}
              </dl>
              <Link to={questionnaire} className="underline font-semibold text-[#06244B]">Change or add to this in the questionnaire</Link>
            </div>
          )}

          {/* Tab 3: Evidence Checklist */}
          {activeTab === 'evidence' && (
            <ImmigrationEvidenceChecklist
              matterId={currentCase.matterId || currentCase.id}
              clientId={currentCase.clientId}
              evidenceItems={currentCase.evidenceChecklist || []}
            />
          )}

          {/* Tab 4: Forms & Review */}
          {activeTab === 'package' && (
            <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg text-xs space-y-3">
              {facts.error && <p role="alert" className="text-[#B42318]">{facts.error}</p>}
              {facts.pack?.review ? (
                <div className={facts.pack.review.changed.length ? 'text-amber-900' : 'text-emerald-800'}>
                  <p className="font-semibold">Reviewed by {facts.pack.review.by} on {new Date(facts.pack.review.at).toLocaleString()}{facts.pack.review.changed.length ? '. Changed since:' : '. Nothing changed since.'}</p>
                  {facts.pack.review.changed.length > 0 && <ul className="list-disc pl-5">{facts.pack.review.changed.map((c) => <li key={c}>{c}</li>)}</ul>}
                </div>
              ) : (
                <p>No attorney has recorded a review of this filing.</p>
              )}
              {facts.profile?.problems.length > 0 && <p className="text-amber-900">{facts.profile.problems.length} gaps or contradictions in the answers. See the questionnaire.</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="primary" icon={Layers} onClick={() => setIsAssemblerOpen(true)}>Open the official forms</Button>
                <Link to={questionnaire} className="underline font-semibold text-[#06244B]">Open the questionnaire</Link>
              </div>
            </div>
          )}

          {/* Tab 5: Dates */}
          {activeTab === 'deadlines' && (
            <div className="p-4 bg-white border border-[#D9D6CF] rounded-lg text-xs space-y-3">
              {facts.error && <p role="alert" className="text-[#B42318]">{facts.error}</p>}
              {dates.length > 0 ? (
                <dl className="grid sm:grid-cols-2 gap-3">
                  {dates.map(([label, value]) => {
                    const late = Date.parse(value) < Date.now() - 86_400_000;
                    return (
                      <div key={label}>
                        <dt className="text-[#667085]">{label}</dt>
                        <dd className={`font-semibold ${late ? 'text-[#B42318]' : 'text-[#06244B]'}`}>{value}{late ? ' (past)' : ''}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p>No expiry, biometrics, interview or request-for-evidence date is saved.</p>
              )}
              <p className="text-[#667085]">
                Passport and stay come from the <Link to={questionnaire} className="underline">questionnaire</Link>, the other dates from the <Link to="/immigration/receipts" className="underline">receipt tracker</Link>.
              </p>
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="p-4 bg-slate-50 border-t border-[#D9D6CF] flex justify-between items-center">
          <Button size="sm" variant="outline" onClick={onClose}>
            Close Case File
          </Button>
          <div className="text-[11px] text-[#667085]">
            Attorney: <strong>{currentCase.assignedAttorneyName}</strong>
          </div>
        </div>
      </div>

      {/* Filing Package Assembler Modal */}
      <FilingPackageAssemblerModal
        isOpen={isAssemblerOpen}
        onClose={() => setIsAssemblerOpen(false)}
        immigrationCase={currentCase}
      />
    </div>
  );
}

