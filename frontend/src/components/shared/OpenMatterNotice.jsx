import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useMatters } from '../../context/MatterContext';

/** Says so when the matter opened at the top of the app is not in this screen's list, so another one is on the screen. */
export function OpenMatterNotice({ cases = [], shownId, area }) {
  const { activeMatter } = useMatters();
  if (!activeMatter || cases.length === 0 || cases.some((c) => c.id === activeMatter.id)) return null;
  const shown = cases.find((c) => c.id === shownId);
  const shownName = shown && [...new Set([shown.matterNumber, shown.caseNumber, shown.caseTitle || shown.title].filter(Boolean))].join(', ');
  return (
    <div role="alert" className="flex items-start gap-2 p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-900">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span>
        The open matter, <strong>{activeMatter.matterNumber}</strong>, is not {area} matter.{' '}
        {shownName ? <>This page shows <strong>{shownName}</strong> instead.</> : 'Choose a matter on this page.'}
      </span>
    </div>
  );
}
