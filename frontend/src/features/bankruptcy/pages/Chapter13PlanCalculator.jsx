import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../components/shared/PageHeader';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { OfficialForms } from '../../matters/components/OfficialForms';
import { Chapter13PlanPanel } from '../components/Chapter13PlanPanel';

export function Chapter13PlanCalculator() {
  const { matters } = useMatters();
  const cases = useMemo(
    () => (matters || []).filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-bk') || m.practiceAreaName?.toLowerCase().includes('bankruptcy')),
    [matters]
  );
  const [matterId, setMatterId] = useCaseChoice(cases);
  const [saves, setSaves] = useState(0); // the form is read again after the plan was saved

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chapter 13 Plan"
        subtitle="Work out the monthly payment and save the plan to the client's case."
        breadcrumbs={[
          { label: 'Clients & Matters', to: '/matters' },
          { label: 'Bankruptcy', to: '/bankruptcy/cases' },
          { label: 'Chapter 13 Plan' },
        ]}
      />
      <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
        <div className="max-w-md text-xs">
          <label htmlFor="chapter-13-case" className="block font-semibold text-[#06244B] mb-1">Case</label>
          <select id="chapter-13-case" value={matterId} onChange={(e) => setMatterId(e.target.value)} className="w-full p-2 border border-[#D9D6CF] rounded bg-white">
            <option value="">Only calculate, do not save</option>
            {cases.map((m) => (
              <option key={m.id} value={m.id}>{m.matterNumber} – {m.title}</option>
            ))}
          </select>
        </div>
        <Chapter13PlanPanel matterId={matterId} onSaved={() => setSaves((n) => n + 1)} />
      </div>
      {matterId && (
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-3">
          <p className="text-xs text-[#202A35]">
            Form 113 uses the plan saved above and the saved claims. Choose the place of each claim in the plan, its interest rate and monthly payment in the{' '}
            <Link to="/bankruptcy/schedules" className="underline">Schedules Ledger</Link>, under “What the official form asks”.
          </p>
          <OfficialForms key={`${matterId}-${saves}`} matterId={matterId} catalogId="CAT-171" />
        </div>
      )}
    </div>
  );
}
