import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  FileCheck,
  Sparkles,
  Lock,
  Unlock,
  Layers
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useTasks } from '../../../context/TaskContext';
import { getWorkflowForPracticeArea } from '../../../data/practiceAreaWorkflows';
import { normalizePracticeAreaId } from '../../../data/practiceAreas';
import { workflowService } from '../../../services/workflowService';

export function StageProgressBar({ matter, onStageAdvance }) {
  const { updateMatterStatus } = useMatters();
  const { refreshTasks } = useTasks();
  const { addToast } = useToast();

  const fallbackStages = React.useMemo(
    () => getWorkflowForPracticeArea(matter.practiceAreaId || matter.practiceAreaName, matter.practiceAreaName),
    [matter.practiceAreaId, matter.practiceAreaName]
  );

  const [dbStages, setDbStages] = useState(null);
  const [advancing, setAdvancing] = useState(false);
  const [rules, setRules] = useState([]);
  const [branchTargetId, setBranchTargetId] = useState('');

  useEffect(() => {
    let active = true;
    const paId = normalizePracticeAreaId(matter.practiceAreaId);
    if (!paId) {
      setDbStages(null);
      return;
    }
    workflowService
      .getStages({ practiceAreaId: paId })
      .then((rows) => {
        if (!active) return;
        if (Array.isArray(rows) && rows.length > 0) {
          setDbStages(
            rows
              .filter((s) => s.isActive !== false)
              .sort((a, b) => (a.stageOrder || 0) - (b.stageOrder || 0))
              .map((s) => ({
                id: s.id,
                name: s.stageName,
                code: s.stageCode,
                requiredFields: Array.isArray(s.requiredFields) ? s.requiredFields : [],
                autoTasks: Array.isArray(s.autoTasks) ? s.autoTasks : [],
              }))
          );
        } else {
          setDbStages(null);
        }
      })
      .catch(() => {
        if (active) setDbStages(null);
      });
    workflowService
      .getRules(paId)
      .then((rows) => active && setRules(rows))
      .catch(() => active && setRules([]));
    return () => {
      active = false;
    };
  }, [matter.practiceAreaId]);

  // Dynamically load workflow stages tailored to this matter's practice area (DB authoritative; never send fake IDs to backend)
  const isDbStagesLoaded = Boolean(dbStages && dbStages.length > 0);
  const stages = isDbStagesLoaded ? dbStages : fallbackStages;

  const matchedIndex = stages.findIndex(
    (s) =>
      (matter.currentStageId && s.id === matter.currentStageId) ||
      s.name.toLowerCase() === (matter.stage || '').toLowerCase()
  );
  const currentStageIndex = matchedIndex !== -1 ? matchedIndex : 0;

  const currentStage = stages[currentStageIndex] || stages[0];
  const nextStage = currentStageIndex < stages.length - 1 ? stages[currentStageIndex + 1] : null;
  // Branches the firm has set let a matter go straight to a later stage.
  const branches = rules.filter((r) => r.ruleType === 'BRANCH' && r.isActive && r.stageId === currentStage?.id);
  const branch = branches.find((r) => r.config?.targetStageId === branchTargetId);
  const targetStage = (branch && stages.find((s) => s.id === branchTargetId)) || nextStage;
  const parallelTasks = rules.filter((r) => r.ruleType === 'PARALLEL_TASK' && r.isActive && r.stageId === targetStage?.id);

  const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
  const [completedRequirements, setCompletedRequirements] = useState({});
  const [togglingReq, setTogglingReq] = useState(null);
  const [checklistSyncError, setChecklistSyncError] = useState('');

  useEffect(() => {
    let active = true;
    setChecklistSyncError('');
    if (!matter?.id || !currentStage?.id) {
      setCompletedRequirements({});
      return;
    }
    workflowService
      .getMatterChecklistProgress(matter.id)
      .then((progress) => {
        if (!active) return;
        const stageEntry = (progress?.stages || []).find(
          (st) => st.stageId === currentStage.id || st.stageName?.toLowerCase() === currentStage.name?.toLowerCase()
        );
        const verifiedList = Array.isArray(stageEntry?.verifiedGatekeepers) ? stageEntry.verifiedGatekeepers : [];
        const synced = {};
        (currentStage.requiredFields || []).forEach((req) => {
          synced[req] = verifiedList.includes(req);
        });
        setCompletedRequirements(synced);
      })
      .catch((err) => {
        if (!active) return;
        setCompletedRequirements({});
        setChecklistSyncError(err?.message || 'Could not load persisted stage gatekeeper checklist.');
      });
    return () => {
      active = false;
    };
  }, [matter?.id, currentStage?.id, currentStage?.name]);

  const allRequirementsMet = currentStage?.requiredFields?.every((req) => completedRequirements[req]) ?? true;

  const handleToggleRequirement = async (req) => {
    const nextVal = !completedRequirements[req];
    if (!matter?.id || !currentStage?.id) return;
    setTogglingReq(req);
    setChecklistSyncError('');
    try {
      const updated = await workflowService.toggleMatterChecklist(matter.id, {
        stageId: currentStage.id,
        itemText: req,
        completed: nextVal,
      });
      const stageEntry = (updated?.stages || []).find(
        (st) => st.stageId === currentStage.id || st.stageName?.toLowerCase() === currentStage.name?.toLowerCase()
      );
      const verifiedList = Array.isArray(stageEntry?.verifiedGatekeepers) ? stageEntry.verifiedGatekeepers : null;
      if (verifiedList) {
        const synced = {};
        (currentStage.requiredFields || []).forEach((r) => {
          synced[r] = verifiedList.includes(r);
        });
        setCompletedRequirements(synced);
      } else {
        setCompletedRequirements((prev) => ({ ...prev, [req]: nextVal }));
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to persist checklist gatekeeper update.';
      setChecklistSyncError(msg);
      addToast(msg, 'error');
    } finally {
      setTogglingReq(null);
    }
  };

  // Reaching the last stage does not close the matter: its work, such as paying out money, is still to be done.
  const resolveMatterStatusForStage = (stageName) => {
    const lower = String(stageName || '').toLowerCase();
    if (lower.includes('trial')) return 'Trial Prep';
    if (lower.includes('discovery')) return 'In Discovery';
    return 'Active';
  };

  const handleMoveStage = async (targetStage, targetIdx) => {
    if (!targetStage || advancing || !isDbStagesLoaded) return;
    const isBackward = targetIdx < currentStageIndex;
    if (isBackward && !window.confirm(`Return matter stage back to "${targetStage.name}"?`)) {
      return;
    }
    setAdvancing(true);
    try {
      const targetStatus = resolveMatterStatusForStage(targetStage.name);
      await updateMatterStatus(matter.id, targetStatus, targetStage.id);
      if (onStageAdvance) {
        await onStageAdvance(targetStage.name);
      }
      addToast(`Matter stage updated to "${targetStage.name}" (${targetStatus}).`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to update workflow stage.', 'error');
    } finally {
      setAdvancing(false);
    }
  };

  const handleAdvanceStage = async () => {
    if (!targetStage || advancing) return;
    if (!isDbStagesLoaded) {
      addToast('Database workflow stages could not be loaded for this practice area. Refresh before advancing.', 'error');
      return;
    }
    setAdvancing(true);

    try {
      const status = resolveMatterStatusForStage(targetStage.name);
      const updated = await updateMatterStatus(matter.id, status, targetStage.id, { createStageTasks: true });
      const { created = [], failed = [] } = updated?.stageTasks || {};
      await refreshTasks?.();
      if (onStageAdvance) await onStageAdvance(targetStage.name);

      addToast(`Matter moved to "${targetStage.name}" (${status}). ${created.length} task(s) were created.`, 'success');
      if (failed.length) addToast(`These tasks could not be created, please add them yourself: ${failed.join(', ')}`, 'error');
      setIsAdvanceModalOpen(false);
      setBranchTargetId('');
    } catch (err) {
      addToast(err?.message || 'Failed to advance workflow stage.', 'error');
    } finally {
      setAdvancing(false);
    }
  };

  const isConcluded = matter.status === 'Concluded';
  const canClose = !nextStage && !isConcluded;

  const handleCloseMatter = async () => {
    if (advancing) return;
    setAdvancing(true);
    try {
      await updateMatterStatus(matter.id, 'Concluded');
      addToast(`Matter ${matter.matterNumber} is closed (Concluded).`, 'success');
      setIsAdvanceModalOpen(false);
    } catch (err) {
      addToast(err?.message || 'Failed to close the matter.', 'error');
    } finally {
      setAdvancing(false);
    }
  };

  return (
    <div className="bg-white p-4 rounded border border-[#D9D6CF] shadow-xs space-y-3">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#F5F0E5]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[10px] uppercase font-bold tracking-wider text-[#A4432B]">
            Matter Workflow Phase:
          </span>
          <span className="text-xs font-serif font-bold text-[#06244B]">
            {currentStage.name}
          </span>
          <span className="text-[10px] bg-[#F5F0E5] text-[#06244B] px-2 py-0.5 rounded font-semibold border border-[#D9D6CF]">
            Stage {currentStageIndex + 1} of {stages.length}
          </span>
          <span className="text-[10px] bg-slate-100 text-[#667085] px-2 py-0.5 rounded font-medium border border-slate-200">
            {matter.practiceAreaName || 'Civil Litigation'} Workflow
          </span>
        </div>

        {nextStage && (
          <Button
            size="xs"
            variant="primary"
            disabled={!isDbStagesLoaded}
            onClick={() => setIsAdvanceModalOpen(true)}
            className="self-start sm:self-auto cursor-pointer"
          >
            <span>Advance to {nextStage.name}</span>
            <ChevronRight className="w-3.5 h-3.5 ml-1" />
          </Button>
        )}
        {canClose && (
          <Button
            size="xs"
            variant="primary"
            disabled={!isDbStagesLoaded}
            onClick={() => setIsAdvanceModalOpen(true)}
            className="self-start sm:self-auto cursor-pointer"
          >
            <span>Close Matter</span>
            <Lock className="w-3.5 h-3.5 ml-1" />
          </Button>
        )}
      </div>

      {!isDbStagesLoaded && (
        <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
          Database workflow stages could not be synced for this practice area. Showing stage layout preview only; transitions are disabled until database stages load.
        </div>
      )}

      {/* Horizontal Chevron Pipeline Stepper */}
      <div className={`grid grid-cols-2 sm:grid-cols-3 ${stages.length >= 7 ? 'lg:grid-cols-7' : (stages.length > 5 ? 'lg:grid-cols-6' : (stages.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'))} gap-1.5 pt-1`}>
        {stages.map((stage, idx) => {
          const isCompleted = idx < currentStageIndex;
          const isCurrent = idx === currentStageIndex;

          return (
            <button
              type="button"
              key={stage.id}
              disabled={!isDbStagesLoaded || !isCompleted || advancing}
              onClick={() => isCompleted && handleMoveStage(stage, idx)}
              title={isCompleted && isDbStagesLoaded ? `Return stage back to ${stage.name}` : stage.name}
              className={`p-2 rounded border text-left transition-all ${
                isCompleted
                  ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900 hover:bg-emerald-100/80 cursor-pointer'
                  : isCurrent
                  ? 'bg-[#06244B] border-[#06244B] text-white shadow-xs'
                  : 'bg-[#FAF7F0] border-[#D9D6CF] text-[#667085]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className={`text-[9px] font-mono font-bold uppercase tracking-wider ${
                  isCurrent ? 'text-[#F5F0E5]' : isCompleted ? 'text-emerald-700' : 'text-[#667085]'
                }`}>
                  Phase 0{idx + 1}
                </span>
                {isCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                {isCurrent && <Clock className="w-3.5 h-3.5 text-amber-300 animate-pulse" />}
              </div>

              <span className={`text-[11px] font-semibold block leading-tight truncate ${
                isCurrent ? 'text-white' : isCompleted ? 'text-[#06244B]' : 'text-[#667085]'
              }`} title={stage.name}>
                {stage.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Stage Advance Modal with Stage-Gate Checklist */}
      {isAdvanceModalOpen && (nextStage || canClose) && (
        <Modal
          isOpen={isAdvanceModalOpen}
          onClose={() => setIsAdvanceModalOpen(false)}
          title={nextStage ? `Advance Matter: "${currentStage.name}" → "${targetStage.name}"` : `Close Matter ${matter.matterNumber}`}
          size="md"
        >
          <div className="space-y-4 text-xs text-[#202A35]">
            <div className="p-3 bg-[#F5F0E5]/60 rounded border border-[#D9D6CF] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#06244B] mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-semibold text-[#06244B]">Stage-Gate Compliance Validation:</p>
                <p className="text-[11px] text-[#667085] leading-relaxed mt-0.5">
                  {nextStage ? (
                    <>Under Utah law practice standards, proceeding to <strong>{targetStage.name}</strong> requires all predecessor conditions for <strong>{currentStage.name}</strong> to be satisfied.</>
                  ) : (
                    <>Tick every item of <strong>{currentStage.name}</strong> before you close this matter.</>
                  )}
                </p>
              </div>
            </div>

            {nextStage && branches.length > 0 && (
              <div>
                <label htmlFor="stage-target" className="block font-semibold text-[#06244B] mb-1">Move to</label>
                <select id="stage-target" value={branchTargetId} onChange={(e) => setBranchTargetId(e.target.value)} className="w-full p-2 border border-[#D9D6CF] rounded bg-white">
                  <option value="">{nextStage.name} (next stage)</option>
                  {branches.map((r) => {
                    const target = stages.find((s) => s.id === r.config?.targetStageId);
                    return target && <option key={r.id} value={target.id}>{target.name} – {r.name}</option>;
                  })}
                </select>
                {branch?.config?.action && <p className="mt-1 text-[11px] text-[#667085]">{branch.config.action}</p>}
              </div>
            )}

            {/* Required Checklist Items */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-[#06244B] uppercase tracking-wider block">
                Required Pre-requisites Checklist:
              </span>
              {checklistSyncError && (
                <div className="p-2 rounded border border-red-200 bg-red-50 text-[11px] text-red-800">
                  {checklistSyncError}
                </div>
              )}

              {currentStage.requiredFields.map((req) => (
                <label
                  key={req}
                  className="flex items-start gap-2.5 p-2.5 rounded border border-[#D9D6CF] bg-white hover:bg-[#FAF7F0] cursor-pointer transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={!!completedRequirements[req]}
                    disabled={togglingReq === req}
                    onChange={() => handleToggleRequirement(req)}
                    className="w-4 h-4 mt-0.5 rounded text-[#A4432B] focus:ring-[#A4432B] border-[#D9D6CF]"
                  />
                  <div className="flex-1">
                    <span className={`font-semibold block ${completedRequirements[req] ? 'line-through text-[#667085]' : 'text-[#06244B]'}`}>
                      {req}
                    </span>
                    <span className="text-[10px] text-[#667085]">
                      {togglingReq === req ? 'Saving verification to stage history...' : 'Persisted to matter stage checklist on toggle'}
                    </span>
                  </div>
                </label>
              ))}
            </div>

            {/* Automated Actions Preview */}
            <div className="p-3 bg-blue-50/60 rounded border border-blue-200 text-blue-900 space-y-1 text-[11px]">
              <span className="font-bold flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>What happens when you confirm:</span>
              </span>
              <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-blue-800">
                {nextStage ? (
                  <>
                    <li>The matter moves to <strong>"{targetStage.name}"</strong>, and the audit log records it</li>
                    {targetStage === stages[stages.length - 1] && <li>The matter stays open. You close it yourself when this last stage is done</li>}
                    {[...targetStage.autoTasks.map((t) => t.title), ...parallelTasks.map((r) => r.name)].map((title) => (
                      <li key={title}>Task: {title}</li>
                    ))}
                  </>
                ) : (
                  <>
                    <li>The matter becomes <strong>Concluded</strong> with today's closing date, and the audit log records it</li>
                    <li>If the trust ledger still holds money, the matter is not closed</li>
                    <li>If tasks or invoices are still open, you see them and decide</li>
                  </>
                )}
              </ul>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#D9D6CF]">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsAdvanceModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!allRequirementsMet || advancing}
                onClick={nextStage ? handleAdvanceStage : handleCloseMatter}
                className={allRequirementsMet && !advancing ? '' : 'opacity-50 cursor-not-allowed'}
              >
                <span>{nextStage ? (advancing ? 'Advancing...' : 'Confirm & Advance Stage') : advancing ? 'Closing...' : 'Close Matter'}</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

