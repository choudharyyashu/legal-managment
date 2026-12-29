import React, { useCallback, useEffect, useState } from 'react';
import { PlayCircle, RotateCcw, Save } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { RecordPanel } from '../../../components/shared/RecordPanel';
import { useToast } from '../../../components/ui/Toast';
import { apiClient } from '../../../services/apiClient';

const ROLES = [
  { value: 'attorney', label: 'Attorney' },
  { value: 'paralegal', label: 'Paralegal' },
  { value: 'billing', label: 'Billing' },
  { value: 'supervisor', label: 'Supervising attorney' },
  { value: 'super_admin', label: 'Super admin' },
];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const TRIGGERS = [
  { value: 'TASK_OVERDUE', label: 'A task is overdue' },
  { value: 'STAGE_STALLED', label: 'A matter stays in one stage' },
];
const active = { name: 'isActive', label: 'Rule is on', type: 'checkbox', default: true };
const activeColumn = { name: 'isActive', label: 'Status', render: (row) => <StatusBadge status={row.isActive ? 'Active' : 'Inactive'} /> };

const flatten = ({ config, ...rule }) => ({ ...rule, ...config });
const stageOptions = (stages) => stages.map((s) => ({ value: s.id, label: s.name }));
/** Stages a branch from `fromId` may lead to. The server refuses any other. */
const laterStages = (stages, fromId) => {
  const from = stages.find((s) => s.id === fromId);
  return from ? stages.filter((s) => s.stageOrder > from.stageOrder) : stages;
};
const stageName = (stages, id) => stages.find((s) => s.id === id)?.name || 'Any stage';

/** One kind of workflow rule of a practice area, saved on the server. */
function RulePanel({ practiceAreaId, ruleType, fields, configNames, ...panel }) {
  return (
    <RecordPanel
      path="/workflows/rules"
      params={{ practiceAreaId }}
      permission="templates:manage"
      select={(rule) => rule.ruleType === ruleType}
      fromServer={flatten}
      fields={fields}
      describe={(rule) => rule.name}
      toServerBody={(values) => ({
        practiceAreaId,
        ruleType,
        name: values.name,
        isActive: values.isActive,
        stageId: values.stageId,
        config: Object.fromEntries(configNames.filter((n) => values[n] !== null).map((n) => [n, values[n]])),
      })}
      {...panel}
    />
  );
}

export function ConditionalBranchesPanel({ practiceAreaId, stages }) {
  return (
    <RulePanel
      practiceAreaId={practiceAreaId}
      ruleType="BRANCH"
      configNames={['targetStageId', 'action']}
      title="Conditional Branches"
      description="When a branch is on, a matter in the first stage may go straight to the later stage. The checklist of the first stage still has to be complete."
      addLabel="Add Branch"
      emptyText="No branches. Matters move through every stage in order."
      fields={[
        { name: 'name', label: 'When does it apply?', required: true, wide: true, placeholder: 'For example: Client accepts the settlement offer' },
        { name: 'stageId', label: 'From stage', type: 'select', required: true, options: stageOptions(stages.filter((s) => laterStages(stages, s.id).length > 0)) },
        { name: 'targetStageId', label: 'To stage', type: 'select', required: true, options: (values) => stageOptions(laterStages(stages, values.stageId)), help: 'Must be a later stage.' },
        { name: 'action', label: 'What should the team do?', type: 'textarea' },
        active,
      ]}
      columns={[
        { name: 'name' },
        { name: 'stageId', render: (r) => stageName(stages, r.stageId) },
        { name: 'targetStageId', render: (r) => stageName(stages, r.targetStageId) },
        { name: 'action' },
        activeColumn,
      ]}
    />
  );
}

export function ParallelTasksPanel({ practiceAreaId, stages }) {
  return (
    <RulePanel
      practiceAreaId={practiceAreaId}
      ruleType="PARALLEL_TASK"
      configNames={['role', 'dueDays', 'priority', 'track']}
      title="Parallel Tasks"
      description="Tasks for several people, created together when a matter enters the stage."
      addLabel="Add Task"
      emptyText="No parallel tasks. Only the stage's own automatic tasks are created."
      fields={[
        { name: 'name', label: 'Task title', required: true, wide: true },
        { name: 'stageId', label: 'Created on entering', type: 'select', required: true, options: stageOptions(stages) },
        { name: 'role', label: 'Assigned to', type: 'select', required: true, options: ROLES },
        { name: 'dueDays', label: 'Due after (days)', type: 'number', required: true, default: 7, min: 1, max: 365, step: 1 },
        { name: 'priority', label: 'Priority', type: 'select', required: true, default: 'Medium', options: PRIORITIES },
        { name: 'track', label: 'Group', placeholder: 'For example: Evidence' },
        active,
      ]}
      columns={[{ name: 'name' }, { name: 'stageId', render: (r) => stageName(stages, r.stageId) }, { name: 'role' }, { name: 'dueDays' }, { name: 'priority' }, { name: 'track' }, activeColumn]}
    />
  );
}

export function EscalationRulesPanel({ practiceAreaId, stages }) {
  const { addToast } = useToast();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      const res = await apiClient.post('/workflows/escalations/run', { dryRun: true, practiceAreaId });
      const count = (res?.data?.rules || []).reduce((n, r) => n + (r.due ?? 0), 0);
      addToast(count === 0 ? 'Nothing would be escalated right now.' : `${count} item(s) would be escalated at the next hourly check.`, 'info');
    } catch (err) {
      addToast(err?.message || 'The rules could not be checked.', 'error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <RulePanel
      practiceAreaId={practiceAreaId}
      ruleType="ESCALATION"
      configNames={['trigger', 'days', 'role', 'priority']}
      title="Escalation Rules"
      description="Checked by the server every hour. When a rule applies, the chosen person gets a task about it."
      addLabel="Add Rule"
      emptyText="No escalation rules. Overdue tasks and stalled matters are not passed on."
      fields={[
        { name: 'name', label: 'Rule name', required: true, wide: true },
        { name: 'trigger', label: 'When', type: 'select', required: true, options: TRIGGERS },
        { name: 'days', label: 'For how many days', type: 'number', required: true, default: 3, min: 1, step: 1 },
        { name: 'stageId', label: 'Only in stage', type: 'select', options: stageOptions(stages) },
        { name: 'role', label: 'Who is told', type: 'select', required: true, default: 'supervisor', options: ROLES },
        { name: 'priority', label: 'Priority', type: 'select', required: true, default: 'High', options: PRIORITIES },
        active,
      ]}
      columns={[{ name: 'name' }, { name: 'trigger' }, { name: 'days' }, { name: 'stageId', render: (r) => stageName(stages, r.stageId) }, { name: 'role' }, activeColumn]}
    >
      {(rows) => rows.length > 0 && (
        <Button size="sm" variant="outline" icon={PlayCircle} loading={checking} onClick={check}>See what would be escalated now</Button>
      )}
    </RulePanel>
  );
}

export function WorkflowVersionControlPanel({ practiceAreaId, canManage, onRestored }) {
  const { addToast } = useToast();
  const [versions, setVersions] = useState([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(null);
  const path = `/workflows/versions/${practiceAreaId}`;

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get(path);
      setVersions(res?.data || []);
      setError('');
    } catch (err) {
      setVersions([]);
      setError(err?.message || 'The saved versions could not be loaded.');
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.post(path, { note: note.trim() });
      setNote('');
      addToast('The workflow as it is now was saved as a version.', 'success');
      await load();
    } catch (err) {
      addToast(err?.message || 'The version could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const restore = async () => {
    try {
      const res = await apiClient.post(`${path}/${restoring.id}/restore`, {});
      const left = res?.data?.stagesNotRestored || [];
      addToast(left.length ? `Restored, except stages that no longer exist: ${left.join(', ')}.` : 'The version was restored.', left.length ? 'warning' : 'success');
      await load();
      onRestored?.();
    } catch (err) {
      addToast(err?.message || 'The version could not be restored.', 'error');
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#06244B]">Workflow Versions</h2>
        <p className="text-xs text-[#667085]">A version keeps the stages, checklists, automatic tasks and rules. Restoring one first saves the current workflow, so it can be undone.</p>
      </div>
      {canManage && (
        <form onSubmit={save} className="flex flex-col sm:flex-row gap-2 text-xs">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="What is this version? (optional)" aria-label="Note for this version" className="flex-1 p-2 border border-[#D9D6CF] rounded" />
          <Button size="sm" type="submit" icon={Save} loading={saving}>Save Current Version</Button>
        </form>
      )}
      {error && <p className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950" role="alert">{error}</p>}
      <ul className="space-y-2">
        {versions.length === 0 && !error && <li className="p-6 text-center text-xs text-[#667085] bg-white border border-[#D9D6CF] rounded-lg">No versions have been saved yet.</li>}
        {versions.map((v) => (
          <li key={v.id} className="p-3 bg-white border border-[#D9D6CF] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <p className="font-semibold text-[#06244B]">Version {v.number} · {new Date(v.savedAt).toLocaleString('en-US')}</p>
              <p className="text-[#667085]">{v.note || 'No note'}{v.savedBy ? ` · ${v.savedBy}` : ''}</p>
              <p className="text-[#667085]">{v.stageCount} stages, {v.checklistCount} checklist items, {v.taskCount} automatic tasks, {v.ruleCount} rules</p>
            </div>
            {canManage && <Button size="sm" variant="outline" icon={RotateCcw} onClick={() => setRestoring(v)}>Restore</Button>}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={Boolean(restoring)}
        onClose={() => setRestoring(null)}
        onConfirm={restore}
        title={`Restore version ${restoring?.number}?`}
        message="Stages, checklists, automatic tasks and rules of this practice area go back to this version. The current ones are saved first."
        confirmLabel="Restore"
        variant="primary"
      />
    </section>
  );
}
