import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, RefreshCw, UserCheck, XCircle } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { documentService } from '../../../services/documentService';

function normalizeSignatureStatus(rawStatus, hasEnvelope = false, hasSignedAt = false) {
  const s = String(rawStatus || '').trim();
  if (s === 'Signed' || s === 'Executed' || s === 'Completed' || hasSignedAt) return 'Signed';
  if (/declined|failed|voided/i.test(s)) return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  if (s === 'Sent' || s === 'Pending' || hasEnvelope) return s === 'Pending' ? 'Pending' : 'Sent';
  if (s === 'Approved') return 'Approved';
  return 'Draft';
}

export function SignatureTrackingModal({
  isOpen,
  onClose,
  matterId = null,
  matterNumber = null,
  documentTitle = 'Attorney-Client Engagement Agreement',
  signerName = 'Assigned Signer',
  signerEmail = '',
  envelopeId = null,
  draftId = null,
  documentId = null,
  initialStatus = 'Draft',
  initialSignedAt = null,
  initialSignatureEvidence = null,
  onStatusUpdated = null,
  onSignedSuccessfully = null,
}) {
  const { addToast } = useToast();

  const [status, setStatus] = useState(() =>
    normalizeSignatureStatus(initialStatus, Boolean(envelopeId), Boolean(initialSignedAt || initialSignatureEvidence?.signedAt))
  );
  const [signedAt, setSignedAt] = useState(initialSignedAt || initialSignatureEvidence?.signedAt || null);
  const [signatureEvidence, setSignatureEvidence] = useState(initialSignatureEvidence || null);
  const [liveEnvelopeId, setLiveEnvelopeId] = useState(envelopeId || null);
  const [resolvedMatterId, setResolvedMatterId] = useState(matterId || null);
  const [resolvedDocumentId, setResolvedDocumentId] = useState(documentId || null);
  const [editableSignerName, setEditableSignerName] = useState(signerName || '');
  const [editableSignerEmail, setEditableSignerEmail] = useState(signerEmail || '');
  const [executionDate, setExecutionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [executionNotes, setExecutionNotes] = useState('');
  const [selectedPdfFile, setSelectedPdfFile] = useState(null);

  const [loadingDraft, setLoadingDraft] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [recordingOffline, setRecordingOffline] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;

    const initialSigTime = initialSignedAt || initialSignatureEvidence?.signedAt || null;
    setStatus(normalizeSignatureStatus(initialStatus, Boolean(envelopeId), Boolean(initialSigTime)));
    setSignedAt(initialSigTime);
    setSignatureEvidence(initialSignatureEvidence || null);
    setLiveEnvelopeId(envelopeId || null);
    setResolvedMatterId(matterId || null);
    setResolvedDocumentId(documentId || null);
    setEditableSignerName(signerName || '');
    setEditableSignerEmail(signerEmail || '');
    setExecutionDate(new Date().toISOString().slice(0, 10));
    setExecutionNotes('');
    setSelectedPdfFile(null);
    setErrorMessage('');

    if (!draftId) return undefined;

    let active = true;
    setLoadingDraft(true);
    documentService
      .getDraftById(draftId)
      .then((draft) => {
        if (!active || !draft) return;
        const tx = draft.transmissionEvidence || null;
        const sig = draft.signatureEvidence || null;
        const env = tx?.envelopeId || envelopeId || null;
        const sigAt = sig?.signedAt || initialSigTime || null;
        setResolvedMatterId(draft.matterId || matterId || null);
        setResolvedDocumentId(draft.finalDocumentId || documentId || null);
        setLiveEnvelopeId(env);
        setSignatureEvidence(sig);
        setSignedAt(sigAt);
        setStatus(normalizeSignatureStatus(draft.status, Boolean(env), Boolean(sigAt)));
      })
      .catch(() => {
        // Keep passed props if draft refresh fails cleanly
      })
      .finally(() => {
        if (active) setLoadingDraft(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, draftId, documentId, matterId, envelopeId, initialStatus, initialSignedAt, initialSignatureEvidence, signerName, signerEmail]);

  const effectiveMatterId = resolvedMatterId || matterId;
  const isFinalSigned = status === 'Signed';
  const isFailedOrDeclined = status === 'Declined' || status === 'Failed' || status === 'Voided';
  const isSentOrPending = status === 'Sent' || status === 'Pending' || isFinalSigned;

  const handleDispatchLiveDocuSign = async () => {
    setErrorMessage('');
    const trimmedName = editableSignerName.trim();
    const trimmedEmail = editableSignerEmail.trim();

    if (!effectiveMatterId) {
      const msg = 'A linked Matter ID is required before dispatching via DocuSign. Convert this intake to a Matter or open an approved Matter document.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }
    if (!trimmedName) {
      const msg = 'Recipient signer name is required before dispatching via DocuSign.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = 'A valid recipient signer email address is required before dispatching via DocuSign.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }
    if (!selectedPdfFile && !draftId && !resolvedDocumentId) {
      const msg = 'Attach a PDF file or select an approved draft/document with a generated PDF before dispatching via DocuSign.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }

    setDispatching(true);
    try {
      let payload;
      if (selectedPdfFile) {
        const formData = new FormData();
        formData.append('matterId', effectiveMatterId);
        formData.append('signerName', trimmedName);
        formData.append('signerEmail', trimmedEmail);
        formData.append('documentTitle', documentTitle);
        if (draftId) formData.append('draftId', draftId);
        if (resolvedDocumentId) formData.append('documentId', resolvedDocumentId);
        formData.append('file', selectedPdfFile);
        payload = formData;
      } else {
        payload = {
          matterId: effectiveMatterId,
          signerName: trimmedName,
          signerEmail: trimmedEmail,
          documentTitle,
          ...(draftId ? { draftId } : {}),
          ...(resolvedDocumentId ? { documentId: resolvedDocumentId } : {}),
        };
      }

      const data = await documentService.dispatchDocuSignEnvelope(payload);
      const envId = data?.envelopeId;
      if (!envId) {
        throw new Error('DocuSign did not return an envelope identifier. Document was not marked sent.');
      }

      setLiveEnvelopeId(envId);
      setStatus('Sent');
      addToast(
        `DocuSign e-signature envelope dispatched (${envId}). Status updates when signed via DocuSign Connect or status check.`,
        'success'
      );
      if (onStatusUpdated) {
        onStatusUpdated({ status: 'Sent', envelopeId: envId, matterId: effectiveMatterId, draftId });
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Unable to dispatch DocuSign envelope. Verify DocuSign OAuth credentials and attached PDF.';
      setErrorMessage(msg);
      addToast(msg, 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleRefreshEnvelopeStatus = async () => {
    if (!liveEnvelopeId) return;
    setCheckingStatus(true);
    setErrorMessage('');
    try {
      const res = await documentService.getDocuSignEnvelopeStatus(liveEnvelopeId);
      const remoteStatus = String(res?.status || '').toLowerCase();
      if (remoteStatus === 'completed' || remoteStatus === 'signed') {
        const completedAt = res?.completedAt || new Date().toISOString();
        setStatus('Signed');
        setSignedAt(completedAt);
        addToast('DocuSign reports this envelope is completed/signed.', 'success');
      } else if (remoteStatus === 'declined' || remoteStatus === 'voided') {
        const nextStatus = remoteStatus === 'declined' ? 'Declined' : 'Voided';
        setStatus(nextStatus);
        addToast(`DocuSign envelope status: ${nextStatus}.`, 'warning');
      } else {
        setStatus('Sent');
        addToast(`DocuSign envelope status: ${res?.status || 'sent'}.`, 'info');
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Unable to query DocuSign envelope status.';
      setErrorMessage(msg);
      addToast(msg, 'error');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleRecordOfflineExecution = async () => {
    setErrorMessage('');
    const trimmedName = editableSignerName.trim();

    if (!effectiveMatterId) {
      const msg = 'A linked Matter ID is required to record wet-ink execution in the database.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }
    if (!trimmedName || trimmedName.length < 2) {
      const msg = 'Signer name is required before recording wet-ink execution.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }
    if (!draftId && !resolvedDocumentId && !selectedPdfFile) {
      const msg = 'Select an approved draft/document or attach the signed wet-ink PDF scan before recording execution.';
      setErrorMessage(msg);
      addToast(msg, 'error');
      return;
    }

    setRecordingOffline(true);
    try {
      const isoDate = executionDate ? new Date(`${executionDate}T12:00:00Z`).toISOString() : new Date().toISOString();
      let payload;
      if (selectedPdfFile) {
        const formData = new FormData();
        formData.append('matterId', effectiveMatterId);
        if (draftId) formData.append('draftId', draftId);
        if (resolvedDocumentId) formData.append('documentId', resolvedDocumentId);
        formData.append('signerName', trimmedName);
        if (editableSignerEmail.trim()) formData.append('signerEmail', editableSignerEmail.trim());
        formData.append('signedAt', isoDate);
        formData.append('documentTitle', documentTitle);
        if (executionNotes.trim()) formData.append('notes', executionNotes.trim());
        formData.append('file', selectedPdfFile);
        payload = formData;
      } else {
        payload = {
          matterId: effectiveMatterId,
          ...(draftId ? { draftId } : {}),
          ...(resolvedDocumentId ? { documentId: resolvedDocumentId } : {}),
          signerName: trimmedName,
          ...(editableSignerEmail.trim() ? { signerEmail: editableSignerEmail.trim() } : {}),
          signedAt: isoDate,
          documentTitle,
          ...(executionNotes.trim() ? { notes: executionNotes.trim() } : {}),
        };
      }

      const result = await documentService.recordWetInkExecution(payload);
      const persistedSignedAt = result?.signedAt || isoDate;
      const persistedEvidence = result?.signatureEvidence || {
        executionMethod: 'WET_INK',
        signerName: trimmedName,
        signedAt: persistedSignedAt,
      };

      setStatus('Signed');
      setSignedAt(persistedSignedAt);
      setSignatureEvidence(persistedEvidence);
      if (result?.document?.id) {
        setResolvedDocumentId(result.document.id);
      }

      addToast(`Wet-ink / offline execution saved for ${trimmedName}.`, 'success');
      if (onStatusUpdated) {
        onStatusUpdated(result?.draft || { status: 'Signed', signedAt: persistedSignedAt, signatureEvidence: persistedEvidence });
      }
      if (onSignedSuccessfully) {
        onSignedSuccessfully(persistedSignedAt, result);
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to persist wet-ink signature status. Status was not changed.';
      setErrorMessage(msg);
      addToast(msg, 'error');
    } finally {
      setRecordingOffline(false);
    }
  };

  const badgeTone = isFinalSigned
    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
    : isFailedOrDeclined
    ? 'bg-rose-100 text-rose-800 border-rose-200'
    : isSentOrPending
    ? 'bg-sky-100 text-sky-800 border-sky-200'
    : 'bg-amber-100 text-amber-800 border-amber-200';

  const badgeLabel = isFinalSigned
    ? 'Signed & Executed'
    : isFailedOrDeclined
    ? status
    : status === 'Sent' || status === 'Pending'
    ? 'Sent / Awaiting Signature'
    : status === 'Approved'
    ? 'Approved (Not Sent)'
    : 'Draft / Not Sent';

  const steps = [
    {
      id: 'Prepared',
      label: status === 'Draft' ? 'Prepared (Attorney Approval Needed for Drafts)' : 'Prepared & Approved',
      time: matterNumber ? `Matter ${matterNumber}` : effectiveMatterId ? 'Linked to Matter' : 'Requires Matter Link',
      done: status !== 'Draft' || Boolean(resolvedDocumentId),
    },
    {
      id: 'Dispatched',
      label: 'E-Signature Dispatch',
      time: liveEnvelopeId
        ? `Envelope ${liveEnvelopeId}`
        : signatureEvidence?.executionMethod === 'WET_INK'
        ? 'Bypassed (Wet-Ink Execution)'
        : 'Not yet dispatched to DocuSign',
      done: isSentOrPending,
    },
    {
      id: 'Signed',
      label: isFailedOrDeclined ? `Signature ${status}` : 'Signed & Executed',
      time: signedAt
        ? `${new Date(signedAt).toLocaleString()}${signatureEvidence?.executionMethod ? ` (${signatureEvidence.executionMethod})` : ''}`
        : isFailedOrDeclined
        ? 'Execution did not complete'
        : 'Awaiting Execution',
      done: isFinalSigned,
      failed: isFailedOrDeclined,
    },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Electronic Signature Tracking & Audit Trail"
      size="md"
    >
      <div className="space-y-4 text-xs text-[#202A35]">
        <div className="p-3 bg-[#F5F0E5]/60 rounded border border-[#D9D6CF] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#06244B] text-xs">{documentTitle}</span>
            <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border whitespace-nowrap ${badgeTone}`}>
              {loadingDraft ? 'Syncing...' : badgeLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div>
              <label className="block text-[10px] uppercase font-semibold text-[#667085] mb-0.5">Signer Name *</label>
              <input
                type="text"
                value={editableSignerName}
                onChange={(e) => setEditableSignerName(e.target.value)}
                disabled={isFinalSigned}
                className="w-full px-2 py-1 bg-white border border-[#D9D6CF] rounded text-[#06244B] disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-semibold text-[#667085] mb-0.5">Signer Email *</label>
              <input
                type="email"
                value={editableSignerEmail}
                onChange={(e) => setEditableSignerEmail(e.target.value)}
                disabled={isFinalSigned}
                className="w-full px-2 py-1 bg-white border border-[#D9D6CF] rounded text-[#06244B] disabled:bg-slate-100"
              />
            </div>
          </div>
        </div>

        {!effectiveMatterId && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              <strong>Matter Link Required:</strong> Convert this intake to a Client &amp; Matter (or open an approved Matter document) before sending a DocuSign envelope or persisting a signed copy.
            </span>
          </div>
        )}

        {errorMessage && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-800">
            {errorMessage}
          </div>
        )}

        <div className="p-4 bg-white rounded border border-[#D9D6CF] space-y-3">
          <h4 className="font-semibold text-[#06244B] text-xs uppercase tracking-wider">
            Signature Status Lifecycle:
          </h4>

          <div className="space-y-3">
            {steps.map((step, idx) => (
              <div key={step.id} className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      step.failed
                        ? 'bg-rose-600 text-white'
                        : step.done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#D9D6CF] text-[#667085]'
                    }`}
                  >
                    {step.failed ? (
                      <XCircle className="w-4 h-4" />
                    ) : step.done ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  <div>
                    <span className={`font-semibold block ${step.done ? 'text-[#06244B]' : 'text-[#667085]'}`}>
                      {step.label}
                    </span>
                    <span className="text-[10px] text-[#667085]">{step.time}</span>
                  </div>
                </div>

                <span
                  className={`text-[10px] font-semibold shrink-0 ${
                    step.failed ? 'text-rose-700' : step.done ? 'text-emerald-700' : 'text-[#667085]'
                  }`}
                >
                  {step.failed ? status : step.done ? 'Recorded' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {!isFinalSigned && (
          <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#06244B] text-[11px] flex items-center gap-1.5">
                <FileUp className="w-3.5 h-3.5 text-[#06244B]" />
                {draftId || resolvedDocumentId
                  ? 'Optional PDF Attachment / Signed Wet-Ink Scan'
                  : 'Required Signed / Execution PDF File (.pdf)'}
              </span>
              {selectedPdfFile && (
                <button
                  type="button"
                  onClick={() => setSelectedPdfFile(null)}
                  className="text-[10px] text-rose-700 hover:underline"
                >
                  Clear file
                </button>
              )}
            </div>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setSelectedPdfFile(e.target.files?.[0] || null)}
              className="block w-full text-[11px] text-[#667085] file:mr-2 file:py-1 file:px-2.5 file:rounded file:border file:border-[#D9D6CF] file:text-[11px] file:font-semibold file:bg-[#F5F0E5] file:text-[#06244B]"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#667085] mb-0.5">Execution Date (Wet-Ink)</label>
                <input
                  type="date"
                  value={executionDate}
                  onChange={(e) => setExecutionDate(e.target.value)}
                  className="w-full px-2 py-1 bg-white border border-[#D9D6CF] rounded text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#667085] mb-0.5">Execution Notes (Optional)</label>
                <input
                  type="text"
                  value={executionNotes}
                  onChange={(e) => setExecutionNotes(e.target.value)}
                  placeholder="e.g. Signed in office"
                  className="w-full px-2 py-1 bg-white border border-[#D9D6CF] rounded text-[11px]"
                />
              </div>
            </div>
          </div>
        )}

        <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-1 text-[11px] text-[#667085]">
          <div className="flex justify-between">
            <span>E-Sign Compliance:</span>
            <span className="font-medium text-[#06244B]">Utah UETA (§ 46-4) • DocuSign Connect Webhook</span>
          </div>
          <div className="flex justify-between">
            <span>DocuSign Envelope ID:</span>
            <span className="font-mono text-[#06244B] text-[10px]">{liveEnvelopeId || 'Not yet dispatched'}</span>
          </div>
          {signatureEvidence?.recordedByName && (
            <div className="flex justify-between">
              <span>Recorded By:</span>
              <span className="font-medium text-[#06244B]">{signatureEvidence.recordedByName}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D9D6CF]">
          <div className="flex items-center gap-2">
            {!isFinalSigned && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={dispatching || recordingOffline || !effectiveMatterId}
                onClick={handleDispatchLiveDocuSign}
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1" />
                {dispatching ? 'Dispatching...' : 'Send via DocuSign'}
              </Button>
            )}
            {liveEnvelopeId && !isFinalSigned && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={checkingStatus}
                onClick={handleRefreshEnvelopeStatus}
              >
                {checkingStatus ? 'Checking...' : 'Check Status'}
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isFinalSigned && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={recordingOffline || dispatching || !effectiveMatterId}
                onClick={handleRecordOfflineExecution}
                className="bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                <UserCheck className="w-3.5 h-3.5 mr-1.5" />
                {recordingOffline ? 'Saving...' : 'Record Wet-Ink / Executed'}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {isFinalSigned ? 'Done' : 'Close'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
