import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { documentService } from '../../../services/documentService';

const VIEWS = [
  { id: 'record', label: 'Steps to record', test: (s) => s.kind === 'STEP' && !s.draft },
  { id: 'auto', label: 'Start by themselves', test: (s) => s.kind !== 'STEP' },
  { id: 'drafted', label: 'Already drafted', test: (s) => Boolean(s.draft) },
];

const startText = (step) => {
  if (step.kind === 'STEP') return `Step: ${step.trigger}`;
  const text = `Starts when: ${step.startsWhen || step.trigger}`;
  return step.switchedOn ? text : `${text} (not switched on by the firm)`;
};

/** What starts each document of this matter. A step is recorded by a person; everything else starts from saved records. */
export function MatterDocumentSteps({ matterId, onDrafted }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [steps, setSteps] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState('record');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const mayDraft = hasPermission('documents:upload');

  const load = useCallback(async () => {
    try {
      setSteps(await documentService.getMatterSteps(matterId));
      setLoadError('');
    } catch (err) {
      setLoadError(err?.message || 'The document steps could not be loaded.');
    }
  }, [matterId]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    const { test } = VIEWS.find((v) => v.id === view);
    return steps
      .filter((s) => test(s) && (!words || `${s.catalogId} ${s.title} ${s.trigger} ${s.startsWhen || ''}`.toLowerCase().includes(words)))
      .sort((a, b) => Number(a.isGlobal) - Number(b.isGlobal));
  }, [steps, view, search]);

  const close = useCallback(() => {
    setChosen(null);
    setNote('');
  }, []);

  const record = async () => {
    setSaving(true);
    try {
      const result = await documentService.recordMatterStep(matterId, chosen.catalogId, note.trim());
      addToast(
        result?.created ? `Step recorded. Draft ${result.created.draftCode} is ready for review.` : `Step recorded. ${result?.skipped || ''}`,
        'success'
      );
      close();
      onDrafted?.();
    } catch (err) {
      addToast(err?.message || 'The step could not be recorded.', 'error');
    } finally {
      setSaving(false);
      load();
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-serif text-lg font-bold text-[#06244B]">Document Steps</h3>
        <p className="text-xs text-[#667085]">
          Record a decision or finished step and its document is drafted for attorney review. Nothing is sent.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Button key={v.id} size="sm" variant={view === v.id ? 'secondary' : 'outline'} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
            {v.label} ({steps.filter(v.test).length})
          </Button>
        ))}
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search steps"
          aria-label="Search document steps"
          className="flex-1 min-w-[160px] text-xs p-2 border border-[#D9D6CF] rounded bg-white"
        />
      </div>

      <div className="bg-white rounded border border-[#D9D6CF] divide-y divide-[#D9D6CF]/50 shadow-subtle max-h-96 overflow-y-auto">
        {shown.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#667085]">{loadError || 'No steps to show.'}</p>
        ) : (
          shown.map((step) => (
            <div key={step.catalogId} className="p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#06244B]">{step.title}</p>
                <p className="text-xs text-[#667085] mt-0.5">
                  {step.catalogId} • {startText(step)}
                  {step.draft && (
                    <>
                      {' '}
                      • {step.draft.draftCode}: <strong>{step.draft.status}</strong>
                    </>
                  )}
                </p>
              </div>
              {step.kind === 'STEP' && !step.draft && mayDraft &&
                (step.canRecord ? (
                  <Button size="sm" variant="outline" onClick={() => setChosen(step)}>
                    Record step
                  </Button>
                ) : (
                  <span className="text-xs text-[#667085]">Attorney only</span>
                ))}
            </div>
          ))
        )}
      </div>

      <Modal
        isOpen={Boolean(chosen)}
        onClose={close}
        title="Record this step"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={record} loading={saving} disabled={saving}>
              Record and draft
            </Button>
          </div>
        }
      >
        {chosen && (
          <div className="space-y-3 text-sm text-[#202A35]">
            <p>
              <strong>{chosen.trigger}</strong>
            </p>
            <p>
              {chosen.needsAttorney ? 'You confirm this decision as an attorney. ' : ''}
              Your name and the time are kept in the audit log, and “{chosen.title}” is drafted for review.
            </p>
            <label className="block text-xs font-semibold text-[#06244B]">
              Note (optional)
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={3}
                className="w-full mt-1 p-2 border border-[#D9D6CF] rounded font-normal"
              />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}
