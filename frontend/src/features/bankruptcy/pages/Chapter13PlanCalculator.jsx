import React, { useMemo } from 'react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { Chapter13PlanPanel } from '../components/Chapter13PlanPanel';

export function Chapter13PlanCalculator() {
  const { matters } = useMatters();
  const cases = useMemo(
    () => (matters || []).filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-bk') || m.practiceAreaName?.toLowerCase().includes('bankruptcy')),
    [matters]
  );
  const [matterId, setMatterId] = useCaseChoice(cases);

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
        <Chapter13PlanPanel matterId={matterId} />
      </div>
    </div>
  );
}
