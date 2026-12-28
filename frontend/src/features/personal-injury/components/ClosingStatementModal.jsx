import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Printer, Download, CheckCircle2, FileText, FileCheck2 } from 'lucide-react';
import { formatCurrency } from '../../../utils/formatCurrency';
import { documentService } from '../../../services/documentService';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../hooks/useAuth';
import { usePermissions } from '../../../hooks/usePermissions';
import { localDay } from '../../../utils/formatDate';

export function ClosingStatementModal({
  isOpen,
  onClose,
  settlementModel = null,
  settlement = null,
  settlementData = null,
  matterId = null,
  matterNumber = '',
  settlementVersionNumber = null,
  hasUnsavedChanges = false,
}) {
  const { addToast } = useToast();
  const { currentUser } = useAuth();
  const { hasPermission } = usePermissions();
  const [draftsByCode, setDraftsByCode] = useState({ 'CAT-143': null, 'CAT-150': null });
  const [busyAction, setBusyAction] = useState(null);
  const [modalError, setModalError] = useState('');
  const [openTasks, setOpenTasks] = useState('');
  const [remainingObligations, setRemainingObligations] = useState(
    'None — all known case liens, litigation costs, and client net proceeds are accounted for upon disbursement.'
  );
  const [recordsInstructions, setRecordsInstructions] = useState(
    'Complete closing file and copies of final disbursement records retained per firm retention schedule; contact our office anytime for copies.'
  );

  const canApproveDocuments = Boolean(
    currentUser?.role === 'super_admin' ||
      (Array.isArray(currentUser?.permissions)
        ? currentUser.permissions.includes('documents:approve')
        : hasPermission('documents:approve'))
  );

  const resolvedSelectedVersion =
    settlementVersionNumber ??
    settlementModel?.settlementVersionNumber ??
    settlement?.settlementVersionNumber ??
    settlementData?.settlementVersionNumber ??
    null;

  const loadClosingDrafts = useCallback(async () => {
    if (!isOpen || !matterId) return;
    try {
      const res = await documentService.getDrafts({ matterId, limit: 50 });
      const list = res?.drafts || res?.data?.drafts || (Array.isArray(res) ? res : []);
      const pickDraft = (code) => {
        const forCode = list.filter((d) => (d.templateCode || d.template?.templateCode) === code);
        if (resolvedSelectedVersion !== null && resolvedSelectedVersion !== undefined) {
          const exact = forCode.find((d) => Number(d.settlementVersionNumber) === Number(resolvedSelectedVersion));
          return exact || null;
        }
        return forCode[0] || null;
      };
      setDraftsByCode({ 'CAT-143': pickDraft('CAT-143'), 'CAT-150': pickDraft('CAT-150') });
    } catch {
      // Non-fatal if user lacks draft view or offline
    }
  }, [isOpen, matterId, resolvedSelectedVersion]);

  // What was typed for one client must not reach the next client's letter.
  useEffect(() => setOpenTasks(''), [matterId]);

  useEffect(() => {
    loadClosingDrafts();
  }, [loadClosingDrafts]);

  const model = settlementModel || settlement || settlementData;
  if (!model) return null;

  const handleGenerate = async (templateCode) => {
    if (!matterId) {
      addToast('Select a specific PI matter before generating a document.', 'warning');
      return;
    }
    if (hasUnsavedChanges) {
      const msg = 'You have unsaved settlement calculation edits. Click "Save to Database" first so the generated DOCX/PDF matches your preview.';
      setModalError(msg);
      addToast(msg, 'warning');
      return;
    }
    if (templateCode === 'CAT-150' && !openTasks.trim()) {
      const msg = 'Enter the open tasks to show the client in CAT-150, or "None".';
      setModalError(msg);
      addToast(msg, 'warning');
      return;
    }
    setBusyAction(`gen-${templateCode}`);
    setModalError('');
    try {
      const label = templateCode === 'CAT-143' ? 'Settlement Disbursement Statement' : 'PI Closing Letter & Final Recovery Summary';
      const resolvedVersionNum = settlementVersionNumber ?? model?.settlementVersionNumber ?? null;
      const customOverrides = {
        ...(resolvedVersionNum !== null && resolvedVersionNum !== undefined
          ? { settlementVersionNumber: resolvedVersionNum }
          : {}),
        ...(templateCode === 'CAT-150'
          ? {
              open_tasks: openTasks.trim(),
              remaining_obligations: remainingObligations.trim() || 'None remaining.',
              records_instructions: recordsInstructions.trim() || 'File retained per firm retention policy.',
            }
          : {}),
      };
      const createdRes = await documentService.generateDraft({
        templateId: templateCode,
        matterId,
        allowIncomplete: false,
        title: `${label} (${templateCode}) - ${matterNumber || model.matterTitle || 'PI Matter'}${resolvedVersionNum ? ` (v${resolvedVersionNum})` : ''}`,
        ...(Object.keys(customOverrides).length > 0 ? { customOverrides } : {}),
      });
      const createdDraft = createdRes?.draft || createdRes?.data?.draft || null;
      if (createdDraft) {
        setDraftsByCode((prev) => ({ ...prev, [templateCode]: createdDraft }));
      }
      await loadClosingDrafts();
      addToast(`${templateCode} DOCX and PDF generated successfully.`, 'success');
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || `Failed to generate ${templateCode}.`;
      setModalError(msg);
      addToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = async (templateCode) => {
    const draft = draftsByCode[templateCode];
    if (!draft?.id) return;
    setBusyAction(`approve-${templateCode}`);
    try {
      await documentService.approveDraft(draft.id, { reviewNotes: `Approved ${templateCode} closing document from PI Settlement Calculator.` });
      await loadClosingDrafts();
      addToast(`${draft.draftCode} (${templateCode}) approved.`, 'success');
    } catch (err) {
      const msg =
        err?.status === 403
          ? 'You do not have permission to approve closing documents.'
          : err?.message || `Failed to approve ${templateCode}.`;
      addToast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async (templateCode, format) => {
    const draft = draftsByCode[templateCode];
    if (!draft?.id) return;
    setBusyAction(`dl-${templateCode}-${format}`);
    try {
      if (format === 'pdf' && !draft.pdfStorageKey) {
        await documentService.convertDraftToPdf(draft.id);
        await loadClosingDrafts();
      }
      await documentService.downloadDraft(draft.id, format, draft);
      addToast(`Downloaded ${draft.draftCode}.${format}`, 'success');
    } catch (err) {
      addToast(err?.message || `Failed to download ${templateCode} ${format.toUpperCase()}.`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const {
    matterTitle,
    clientName,
    attorneyName,
    grossRecovery = 0,
    contingencyFeePercentage = 33.33,
    feeRateLabel,
    contingencyFeeAmount = 0,
    caseExpenses = [],
    totalCaseExpenses = 0,
    medicalLiens = [],
    totalMedicalLiens = 0,
    otherDeductions = [],
    totalOtherDeductions = 0,
    netClientProceeds = 0,
    statementDate = localDay(),
  } = model;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Settlement Distribution & Closing Statement (Official Preview)"
      size="xl"
    >
      <div className="space-y-4 max-h-[75vh] overflow-y-auto px-1">
        {/* Printable Formal Closing Statement Document */}
        <div className="bg-white p-6 sm:p-8 rounded border border-[#D9D6CF] shadow-sm font-sans text-xs text-slate-800 space-y-5">
          {/* Header */}
          <div className="text-center border-b-2 border-[#06244B] pb-4">
            <h2 className="text-lg font-serif font-bold tracking-wider text-[#06244B] uppercase">
              HEUGLY &amp; BLUDWORTH, P.C.
            </h2>
            <p className="text-[11px] text-slate-600">
              Attorneys at Law • 136 E South Temple, Suite 1400, Salt Lake City, UT 84111
            </p>
            <p className="text-[11px] text-[#A4432B] font-semibold">
              Client Trust Accounting Disbursement Division
            </p>
          </div>

          <div className="text-center">
            <h3 className="text-sm font-serif font-bold uppercase tracking-wide text-[#06244B]">
              CONFIDENTIAL SETTLEMENT DISBURSEMENT STATEMENT
            </h3>
            <p className="text-[11px] text-slate-500">
              Pursuant to Rule 1.5(c) of the Utah Rules of Professional Conduct
            </p>
          </div>

          {/* Client & Matter Details Strip */}
          <div className="bg-[#F5F0E5]/60 p-3 rounded border border-[#D9D6CF] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-[#667085] block font-medium">Client / Claimant:</span>
              <span className="font-bold text-[#06244B]">{clientName || 'Client'}</span>
            </div>
            <div>
              <span className="text-[#667085] block font-medium">Legal Action / Matter:</span>
              <span className="font-bold text-[#06244B]">{matterTitle}</span>
            </div>
            <div>
              <span className="text-[#667085] block font-medium">Statement Date:</span>
              <span className="font-bold text-[#06244B]">{statementDate}</span>
            </div>
          </div>

          {/* Financial Breakdown Table */}
          <div className="space-y-3">
            {/* 1. Gross Recovery */}
            <div className="flex justify-between items-center py-2 px-3 bg-[#06244B] text-white rounded font-bold text-sm">
              <span>I. TOTAL GROSS SETTLEMENT RECOVERY</span>
              <span>{formatCurrency(grossRecovery)}</span>
            </div>

            {/* 2. Attorney Contingency Fee */}
            <div className="p-3 bg-slate-50 rounded border border-slate-200 space-y-1">
              <div className="flex justify-between items-center font-bold text-[#06244B]">
                <span>II. ATTORNEY CONTINGENCY FEE ({feeRateLabel || `${Number(contingencyFeePercentage).toFixed(2)}%`})</span>
                <span className="text-[#B42318]">-{formatCurrency(contingencyFeeAmount)}</span>
              </div>
              <p className="text-[11px] text-slate-500 italic">
                Per written retainer agreement dated and approved by client prior to representation.
              </p>
            </div>

            {/* 3. Litigation Case Expenses */}
            <div className="p-3 bg-slate-50 rounded border border-slate-200 space-y-2">
              <div className="flex justify-between items-center font-bold text-[#06244B]">
                <span>III. ITEMIZED LITIGATION COSTS &amp; DISBURSEMENTS</span>
                <span className="text-[#B42318]">-{formatCurrency(totalCaseExpenses)}</span>
              </div>
              <div className="pl-3 border-l-2 border-slate-300 space-y-1 text-[11px]">
                {caseExpenses.map((exp, idx) => (
                  <div key={idx} className="flex justify-between text-slate-600">
                    <span>{exp.description || exp.label || 'Case Expense'}</span>
                    <span className="font-medium text-slate-800">{formatCurrency(exp.amount)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Medical Liens & Health Insurance Subrogation */}
            <div className="p-3 bg-slate-50 rounded border border-slate-200 space-y-2">
              <div className="flex justify-between items-center font-bold text-[#06244B]">
                <span>IV. RESOLVED HEALTHCARE LIENS &amp; PROVIDER BALANCES</span>
                <span className="text-[#B42318]">-{formatCurrency(totalMedicalLiens)}</span>
              </div>
              <div className="pl-3 border-l-2 border-slate-300 space-y-1 text-[11px]">
                {medicalLiens.map((lien, idx) => (
                  <div key={idx} className="flex justify-between text-slate-600">
                    <span>{lien.holder || lien.lienholderName || 'Medical Provider'}</span>
                    <span className="font-medium text-slate-800">{formatCurrency(lien.negotiatedAmount ?? lien.amount ?? 0)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 5. Other Deductions */}
            {totalOtherDeductions > 0 && (
              <div className="p-3 bg-slate-50 rounded border border-slate-200 space-y-2">
                <div className="flex justify-between items-center font-bold text-[#06244B]">
                  <span>V. OTHER AUTHORIZED DEDUCTIONS / CLIENT ADVANCES</span>
                  <span className="text-[#B42318]">-{formatCurrency(totalOtherDeductions)}</span>
                </div>
                <div className="pl-3 border-l-2 border-slate-300 space-y-1 text-[11px]">
                  {otherDeductions.map((ded, idx) => (
                    <div key={idx} className="flex justify-between text-slate-600">
                      <span>{ded.description}</span>
                      <span className="font-medium text-slate-800">{formatCurrency(ded.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Net Client Proceeds Grand Total */}
            <div className="p-4 bg-emerald-50 border-2 border-emerald-500 rounded-lg flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-900 block">
                  VI. FINAL NET PROCEEDS PAYABLE TO CLIENT
                </span>
                <span className="text-[11px] text-emerald-700">
                  Funds will be disbursed via certified IOLTA Trust Account check or direct FedWire.
                </span>
              </div>
              <span className="text-2xl font-serif font-bold text-emerald-800">
                {formatCurrency(netClientProceeds)}
              </span>
            </div>
          </div>

          {/* Utah RPC 1.5 Legal Attestation & Signatures */}
          <div className="pt-4 border-t border-slate-200 space-y-6 text-[11px] text-slate-600">
            <p className="leading-relaxed">
              <strong>CLIENT ACKNOWLEDGMENT &amp; APPROVAL:</strong> I, the undersigned client, hereby acknowledge that I have carefully reviewed this Settlement Disbursement Statement. I verify that the figures above represent a full and accurate accounting of all settlement funds received, attorney fees earned, costs reimbursed, and liens satisfied. I authorize Heugly &amp; Bludworth, P.C. to disburse the proceeds as itemized above.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-4">
              <div className="border-t border-slate-400 pt-1.5 space-y-1">
                <p className="font-bold text-slate-900">{clientName || 'Client'} (Client)</p>
                <p className="text-[10px] text-slate-500">Date Signed: ___________________________</p>
              </div>

              <div className="border-t border-slate-400 pt-1.5 space-y-1">
                <p className="font-bold text-slate-900">{attorneyName || model?.attorneyName || 'Managing Attorney'}</p>
                <p className="text-[10px] text-slate-500">Supervising Counsel • Date: {statementDate}</p>
              </div>
            </div>
          </div>
        </div>

        {/* CAT-143 & CAT-150 Document Automation Actions */}
        {matterId && (
          <div className="bg-slate-50 border border-[#D9D6CF] rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#06244B]">
              <span>Official Word (DOCX) &amp; PDF Deliverables (CAT-143 / CAT-150)</span>
              {resolvedSelectedVersion !== null && resolvedSelectedVersion !== undefined && (
                <span className="bg-[#06244B] text-white px-2 py-0.5 rounded text-[10px]">
                  Settlement Version v{resolvedSelectedVersion}
                </span>
              )}
            </div>
            {modalError && (
              <div className="p-2.5 rounded border border-rose-300 bg-rose-50 text-xs text-rose-800">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-white border border-slate-200 rounded p-2.5">
              <div className="md:col-span-2">
                <label htmlFor="cat150-open-tasks" className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  CAT-150 Open Tasks *
                </label>
                <input
                  id="cat150-open-tasks"
                  type="text"
                  value={openTasks}
                  onChange={(e) => setOpenTasks(e.target.value)}
                  placeholder="Printed in the client's letter. Write None if nothing is open."
                  className="w-full text-xs px-2 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  CAT-150 Remaining Obligations
                </label>
                <input
                  type="text"
                  value={remainingObligations}
                  onChange={(e) => setRemainingObligations(e.target.value)}
                  className="w-full text-xs px-2 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  CAT-150 Records &amp; File Retention Instructions
                </label>
                <input
                  type="text"
                  value={recordsInstructions}
                  onChange={(e) => setRecordsInstructions(e.target.value)}
                  className="w-full text-xs px-2 py-1.5 border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {['CAT-143', 'CAT-150'].map((code) => {
                const draft = draftsByCode[code];
                const title = code === 'CAT-143' ? 'Settlement Disbursement Statement' : 'PI Closing Letter & Summary';
                const isApproved = draft?.status === 'Approved';
                return (
                  <div key={code} className="bg-white border border-slate-200 rounded p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#06244B]">
                        {code}: {title}
                      </span>
                      {draft && (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            draft.isStale
                              ? 'bg-rose-100 text-rose-800'
                              : isApproved
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {draft.draftCode} • {draft.isStale ? 'Stale (Regenerate)' : draft.status}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleGenerate(code)}
                        className="text-[11px] flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{draft ? 'Regenerate' : 'Generate'}</span>
                      </Button>
                      {draft && !isApproved && canApproveDocuments && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleApprove(code)}
                          className="text-[11px] flex items-center gap-1 text-emerald-700 border-emerald-300"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </Button>
                      )}
                      {draft && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            onClick={() => handleDownload(code, 'docx')}
                            className="text-[11px] flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>DOCX</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyAction)}
                            onClick={() => handleDownload(code, 'pdf')}
                            className="text-[11px] flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Modal Action Buttons */}
        <div className="flex justify-between items-center pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Statement</span>
          </Button>

          <Button type="button" variant="primary" onClick={onClose}>
            Close Statement
          </Button>
        </div>
      </div>
    </Modal>
  );
}

