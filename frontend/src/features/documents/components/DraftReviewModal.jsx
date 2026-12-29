import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  Download,
  AlertTriangle,
  Clock,
  Send,
  RefreshCw,
  GitCompare,
  Edit3,
  FileCheck,
} from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { documentService } from '../../../services/documentService';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../hooks/useAuth';
import { REVIEW_STATES, gapsOf, isAttorney, isWordingGap, may, reviewStateOf } from '../utils/documentStatus';
import { StatusBadge } from './StatusBadge';
import { DraftEnclosures } from './DraftEnclosures';
import { FactInputs, WordingInputs, filledIn } from './DocumentFields';
import { SignatureTrackingModal } from './SignatureTrackingModal';
import { AiNotice } from '../../../components/shared/AiNotice';

export function DraftReviewModal({ isOpen, onClose, draft: listed, onStatusChanged }) {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { currentUser } = useAuth();

  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'missingFields' | 'versions' | 'transmission'
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [sendRecipientName, setSendRecipientName] = useState('');
  const [sendRecipientEmail, setSendRecipientEmail] = useState('');
  const [sendRecipientAddress, setSendRecipientAddress] = useState('');
  const [sendChannel, setSendChannel] = useState('EMAIL');
  const [sendNotes, setSendNotes] = useState('');
  const [loadingAction, setLoadingAction] = useState(false);

  // Regeneration & diff comparison state
  const [candidateResult, setCandidateResult] = useState(null);
  const [regenerating, setRegenerating] = useState(false);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);

  // The list may be minutes old and does not carry what was typed in, so the draft is read again when it is opened.
  const [loaded, setLoaded] = useState(null);
  const [spec, setSpec] = useState({ requirements: [], sections: [] });
  const [facts, setFacts] = useState({});
  const [draftText, setDraftText] = useState({});
  const draft = loaded && loaded.id === listed?.id ? loaded : listed;

  // Reset local review/form state whenever switching drafts or reopening modal
  useEffect(() => {
    setActiveTab('overview');
    setIsApproving(false);
    setIsRejecting(false);
    setIsSending(false);
    setIsSignatureModalOpen(false);
    setRejectionReason('');
    setApprovalNotes('');
    setSendRecipientName('');
    setSendRecipientEmail('');
    setSendRecipientAddress('');
    setSendChannel('EMAIL');
    setSendNotes('');
    setCandidateResult(null);
    setLoaded(null);
    setSpec({ requirements: [], sections: [] });
    setFacts({});
    setDraftText({});
    if (!isOpen || !listed?.id) return undefined;
    let current = true;
    documentService.getDraftById(listed.id).then((d) => current && d && setLoaded(d)).catch(() => {});
    const code = listed.templateCode || listed.template?.templateCode || '';
    if (/^CAT-\d{3}$/.test(code)) {
      documentService.getAutomationById(code).then((d) => current && setSpec({ requirements: d?.requirements || [], sections: d?.sections || [] })).catch(() => {});
    }
    return () => {
      current = false;
    };
  }, [listed?.id, isOpen]);

  if (!draft) return null;

  const canApprove = may(currentUser, 'documents:approve');
  const canSend = may(currentUser, 'documents:send');
  const canMake = may(currentUser, 'documents:upload');
  const attorney = isAttorney(currentUser);

  const handleApprove = async () => {
    setLoadingAction(true);
    try {
      const res = await documentService.approveDraft(draft.id, {
        notes: approvalNotes.trim() || undefined,
      });
      addToast(
        `Draft '${draft.draftCode}' approved and finalized (${res?.finalDocument?.documentCode || 'Document Created'}).`,
        'success'
      );
      setIsApproving(false);
      onStatusChanged?.(res?.draft || { ...draft, status: 'Approved' });
      onClose();
    } catch (err) {
      addToast(err?.message || 'Approval failed.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleReject = async (needsCorrection) => {
    if (!rejectionReason || rejectionReason.trim().length < 3) {
      addToast('A substantive rejection reason (at least 3 characters) is required.', 'warning');
      return;
    }
    setLoadingAction(true);
    try {
      const res = await documentService.rejectDraft(draft.id, {
        rejectionReason: rejectionReason.trim(),
        needsCorrection,
      });
      addToast(
        needsCorrection ? `Draft '${draft.draftCode}' was sent back for correction.` : `Draft '${draft.draftCode}' was rejected.`,
        'info'
      );
      setIsRejecting(false);
      onStatusChanged?.(res?.draft || { ...draft, status: 'Rejected' });
      onClose();
    } catch (err) {
      addToast(err?.message || 'Rejection failed.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleSend = async () => {
    if (!sendRecipientName.trim()) {
      addToast('Recipient name is required.', 'warning');
      return;
    }
    if (!sendRecipientEmail.trim() && !sendRecipientAddress.trim()) {
      addToast('Recipient email or mailing address/fax is required.', 'warning');
      return;
    }
    setLoadingAction(true);
    try {
      const recipient = {
        name: sendRecipientName.trim(),
        ...(sendRecipientEmail.trim() ? { email: sendRecipientEmail.trim() } : {}),
        ...(sendRecipientAddress.trim() ? { mailingAddress: sendRecipientAddress.trim() } : {}),
      };
      const res = await documentService.sendDraft(draft.id, {
        recipient,
        channel: sendChannel,
        notes: sendNotes.trim() || `Transmitted via ${sendChannel} with immutable evidence log.`,
      });
      addToast(`Draft '${draft.draftCode}' transmitted (${sendChannel}). Evidence recorded.`, 'success');
      setIsSending(false);
    setIsSignatureModalOpen(false);
      onStatusChanged?.(res?.draft || { ...draft, status: 'Sent' });
      onClose();
    } catch (err) {
      addToast(err?.message || 'Send transmission recording failed.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleDownload = async (format) => {
    try {
      await documentService.downloadDraft(draft.id, format, draft);
      addToast(`Draft ${format.toUpperCase()} downloaded successfully!`, 'success');
    } catch (err) {
      addToast(err?.message || 'Download failed.', 'error');
    }
  };

  const handleSubmitForReview = async () => {
    setLoadingAction(true);
    try {
      const res = await documentService.submitDraftForReview(draft.id);
      addToast(`Draft '${draft.draftCode}' was sent to the attorney.`, 'success');
      if (res?.draft) setLoaded(res.draft);
      onStatusChanged?.(res?.draft || draft);
    } catch (err) {
      addToast(err?.message || 'The draft could not be sent for review.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  // Filling in what is missing makes a new version; the file that people have already read is never changed.
  const handleComplete = async () => {
    setLoadingAction(true);
    try {
      const text = attorney ? filledIn(draftText) : {};
      const added = { ...filledIn(facts), ...(Object.keys(text).length ? { approvedWording: text } : {}) };
      let next;
      if (canApprove) {
        const made = await documentService.regenerateCandidate(draft.id, added);
        await documentService.acceptCandidate(draft.id, made.candidateDraftId);
        next = await documentService.getDraftById(made.candidateDraftId);
      } else if (draft.inputs?.approvedWording) {
        const made = await documentService.regenerateCandidate(draft.id, added);
        addToast(`Version '${made.candidateDraftCode}' was made. An attorney has to accept it, because this draft has attorney wording.`, 'info');
        onStatusChanged?.(draft);
        onClose();
        return;
      } else {
        const res = await documentService.generateDraft({
          matterId: draft.matterId,
          templateId: draft.templateId || draft.templateCode,
          title: draft.title,
          allowIncomplete: true,
          customOverrides: { ...(draft.inputs || {}), ...added },
        });
        next = res?.draft;
      }
      addToast(`Saved as '${next?.draftCode}'. The earlier draft stays on record.`, 'success');
      onStatusChanged?.(next);
      onClose();
    } catch (err) {
      addToast(err?.message || 'The new version could not be made.', 'error');
    } finally {
      setLoadingAction(false);
    }
  };

  const handleToggleManualEdits = async () => {
    try {
      const next = !draft.hasManualEdits;
      await documentService.markManualEdits(draft.id, next);
      addToast(
        next ? 'Draft marked as containing attorney manual edits.' : 'Manual edits flag cleared.',
        'info'
      );
      onStatusChanged?.({ ...draft, hasManualEdits: next });
    } catch (err) {
      addToast(err?.message || 'Failed to update manual edit flag.', 'error');
    }
  };

  const handleGenerateCandidate = async () => {
    setRegenerating(true);
    try {
      const res = await documentService.regenerateCandidate(draft.id);
      setCandidateResult(res);
      addToast(`Candidate version '${res.candidateDraftCode}' generated for comparison.`, 'success');
    } catch (err) {
      addToast(err?.message || 'Candidate regeneration failed.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleAcceptCandidate = async () => {
    if (!candidateResult) return;
    setRegenerating(true);
    try {
      const res = await documentService.acceptCandidate(draft.id, candidateResult.candidateDraftId);
      addToast(`Candidate '${candidateResult.candidateDraftCode}' promoted to active draft.`, 'success');
      setCandidateResult(null);
      onStatusChanged?.(res?.acceptedDraft || draft);
      onClose();
    } catch (err) {
      addToast(err?.message || 'Failed to accept candidate.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleRejectCandidate = async () => {
    if (!candidateResult) return;
    setRegenerating(true);
    try {
      await documentService.rejectCandidate(draft.id, candidateResult.candidateDraftId, 'Attorney preserved existing edits.');
      addToast('Candidate rejected. Previous draft preserved.', 'info');
      setCandidateResult(null);
      onStatusChanged?.({ ...draft, isStale: false });
    } catch (err) {
      addToast(err?.message || 'Failed to reject candidate.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const rawFlags = Array.isArray(draft.missingFieldsFlags) ? draft.missingFieldsFlags : [];
  const missingFlags = gapsOf(draft);
  const wordingGaps = missingFlags.filter(isWordingGap);
  const factGaps = missingFlags.filter((f) => !isWordingGap(f));
  // Everything typed in for this draft can be corrected, not only what is still empty.
  const typed = draft.inputs || {};
  const inputSpecs = spec.requirements.filter((r) => r.source === 'input');
  const typedFields = [
    ...inputSpecs,
    ...factGaps
      .filter((f) => f.sourceEntity === 'CustomField' && !inputSpecs.some((r) => r.key === f.sourceField))
      .map((f) => ({ key: f.sourceField, label: f.label || f.sourceField, type: 'text', required: true })),
  ];
  const ownWording = typeof typed.approvedWording === 'object' && typed.approvedWording ? typed.approvedWording : {};
  const titleOf = new Map(spec.sections.map((x) => [x.key, x.title]));
  const wordingSections = [...new Set([...spec.sections.map((x) => x.key), ...wordingGaps.map((g) => g.sourceField)])]
    .filter((key) => ownWording[key] || wordingGaps.some((g) => g.sourceField === key))
    .map((key) => ({ key, title: titleOf.get(key) || wordingGaps.find((g) => g.sourceField === key)?.label || key }));
  const recordGaps = factGaps.filter((f) => f.sourceEntity !== 'CustomField');
  const rejection = [...rawFlags].reverse().find((f) => f && f.type === 'REJECTION_NOTICE');
  const state = reviewStateOf(draft);
  const editable = canMake && !['ATTORNEY_APPROVED', 'REPLACED', 'CANDIDATE'].includes(state);
  const undecided = ['DRAFT', 'TECHNICALLY_GENERATED', 'AWAITING_ATTORNEY_REVIEW'].includes(state);
  const cannotApprove = draft.isStale
    ? 'The matter changed after this draft was made. Make a new version first.'
    : missingFlags.length
    ? `Cannot be approved yet: ${[factGaps.length && `${factGaps.length} field(s) missing`, wordingGaps.length && `attorney wording missing in ${wordingGaps.length} section(s)`].filter(Boolean).join(', ')}.`
    : '';
  const transmissionEvidence = rawFlags.find((f) => f && f.type === 'TRANSMISSION_EVIDENCE') || draft.transmissionEvidence || draft.metadata?.transmissionEvidence;
  const signatureEvidence = rawFlags.find((f) => f && f.type === 'SIGNATURE_EVIDENCE') || draft.signatureEvidence || null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={draft.title || 'Document Draft Review'} size="lg">
      <div className="space-y-4 text-xs">
        {/* Header Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-[#F9FAFB] rounded-lg border border-[#EAECF0]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[#06244B] text-white">
              {draft.draftCode || 'DFT-DRAFT'}
            </span>
            <StatusBadge states={REVIEW_STATES} value={state} />
            {draft.status === 'Sent' && <span className="font-semibold text-emerald-800">Sent</span>}
            {draft.status === 'Signed' && (
              <span className="px-2 py-0.5 rounded font-bold border text-[11px] bg-emerald-100 text-emerald-800 border-emerald-200">
                Signed &amp; Executed
              </span>
            )}
            {draft.hasManualEdits && (
              <span className="px-2 py-0.5 rounded font-bold border text-[11px] bg-purple-100 text-purple-800 border-purple-200">
                Attorney Edits Protected
              </span>
            )}
            {draft.isStale && (
              <span className="px-2 py-0.5 rounded font-bold border text-[11px] bg-orange-100 text-orange-800 border-orange-200">
                Source Data Changed (Stale)
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>Created: {draft.createdAt ? new Date(draft.createdAt).toLocaleDateString() : 'Recent'}</span>
          </div>
        </div>

        <p className="text-slate-700">
          {REVIEW_STATES[state]?.hint}
          {draft.submittedForReview && state === 'AWAITING_ATTORNEY_REVIEW' && ` Sent by ${draft.submittedForReview.byName || 'staff'} on ${new Date(draft.submittedForReview.at).toLocaleString()}.`}
          {rejection && ['REJECTED', 'NEEDS_CORRECTION'].includes(state) && ` Reason: ${rejection.rejectionReason}`}
        </p>

        {/* Tab Navigation */}
        <div className="flex border-b border-[#EAECF0] gap-4 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview & Approval' },
            { id: 'missingFields', label: 'Fill In & Correct', count: missingFlags.length },
            { id: 'versions', label: 'Versioning & Regeneration' },
            { id: 'transmission', label: 'Transmission & Evidence' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`pb-2 font-semibold text-xs border-b-2 transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === t.id
                  ? 'border-[#06244B] text-[#06244B]'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <span>{t.label}</span>
              {t.count > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab 1: Overview */}
        {activeTab === 'overview' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 p-3 bg-white border border-[#EAECF0] rounded-lg">
              <div>
                <span className="text-[11px] font-semibold text-slate-400 block uppercase">Template Code</span>
                <span className="font-mono font-bold text-slate-800 text-xs">{draft.templateCode || draft.template?.templateCode || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 block uppercase">Template Version</span>
                <span className="font-medium text-slate-800 text-xs">{draft.versionNumber || draft.templateVersion?.versionNumber || '—'}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 block uppercase">Associated Matter</span>
                <span className="font-semibold text-[#06244B] text-xs">{draft.matterNumber || draft.matter?.matterNumber || draft.matterId}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-slate-400 block uppercase">Reviewed By</span>
                <span className="font-medium text-slate-800 text-xs">
                  {draft.reviewedByName ? `${draft.reviewedByName}${draft.reviewedAt ? `, ${new Date(draft.reviewedAt).toLocaleDateString()}` : ''}` : 'Nobody yet'}
                </span>
              </div>
            </div>

            {/* Action Box */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <span className="font-semibold text-slate-700 block">Download and Review</span>
              {state !== 'ATTORNEY_APPROVED' && <p className="text-[11px] text-slate-600">Until it is approved, every downloaded copy is marked as a draft.</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" icon={Download} onClick={() => handleDownload('docx')} className="text-xs">
                  Download Word (.DOCX)
                </Button>
                <Button size="sm" variant="outline" icon={Download} onClick={() => handleDownload('pdf')} className="text-xs">
                  Download PDF (.PDF)
                </Button>
                {canMake && ['DRAFT', 'TECHNICALLY_GENERATED'].includes(state) && (
                  <Button size="sm" variant="secondary" icon={Send} onClick={handleSubmitForReview} disabled={loadingAction || factGaps.length > 0} className="text-xs">
                    Send to attorney for review
                  </Button>
                )}
                {canApprove && undecided && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={CheckCircle2}
                    onClick={() => {
                      setIsRejecting(false);
                      setIsApproving(true);
                    }}
                    disabled={Boolean(cannotApprove)}
                    className="text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    Approve Draft
                  </Button>
                )}
                {canApprove && undecided && (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={XCircle}
                    onClick={() => {
                      setIsApproving(false);
                      setIsRejecting(true);
                    }}
                    className="text-xs text-rose-700 border-rose-300 hover:bg-rose-50"
                  >
                    Reject or Send Back
                  </Button>
                )}
                {canSend && draft.status === 'Approved' && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={Send}
                    onClick={() => setIsSending(true)}
                    className="text-xs bg-[#06244B]"
                  >
                    Transmit Approved Draft
                  </Button>
                )}
                {(canSend || canMake) && ['Approved', 'Sent', 'Signed'].includes(draft.status) && (
                  <Button
                    size="sm"
                    variant="outline"
                    icon={FileCheck}
                    onClick={() => setIsSignatureModalOpen(true)}
                    className="text-xs border-[#06244B] text-[#06244B]"
                  >
                    {draft.status === 'Signed' ? 'View Signature Record' : 'E-Sign / Wet-Ink'}
                  </Button>
                )}
              </div>
              {canMake && state === 'DRAFT' && factGaps.length > 0 && <p className="text-[11px] text-amber-800">Fill in {factGaps.length} missing field(s) before sending it to the attorney.</p>}
              {canApprove && undecided && cannotApprove && <p className="text-[11px] text-amber-800">{cannotApprove}</p>}
            </div>

            <DraftEnclosures
              draft={draft}
              canEdit={canMake}
              attorney={attorney}
              onChanged={async () => {
                const fresh = await documentService.getDraftById(draft.id);
                if (fresh) setLoaded(fresh);
              }}
            />

            {/* Approval Form */}
            {isApproving && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2 mt-2">
                <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Attorney Approval Confirmation
                </span>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  By confirming, you state that you have read this document and approve it. Your name and the time are recorded, and the file is stored with the matter unchanged.
                </p>
                <textarea
                  value={approvalNotes}
                  onChange={(e) => setApprovalNotes(e.target.value)}
                  placeholder="Optional review approval notes..."
                  className="w-full text-xs p-2 bg-white border border-emerald-300 rounded focus:outline-none"
                  rows={2}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setIsApproving(false)}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleApprove}
                    disabled={loadingAction}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    {loadingAction ? 'Finalizing...' : 'Confirm Approval'}
                  </Button>
                </div>
              </div>
            )}

            {/* Rejection Form */}
            {isRejecting && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg space-y-2 mt-2">
                <span className="font-bold text-rose-900 flex items-center gap-1.5">
                  <XCircle className="w-4 h-4 text-rose-700" />
                  Reject or Send Back
                </span>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Mandatory rejection reason (at least 3 characters)..."
                  className="w-full text-xs p-2 bg-white border border-rose-300 rounded focus:outline-none"
                  rows={2}
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setIsRejecting(false)}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => handleReject(true)}
                    disabled={loadingAction || rejectionReason.trim().length < 3}
                    className="bg-orange-700 hover:bg-orange-800 text-white"
                  >
                    Send back for correction
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => handleReject(false)}
                    disabled={loadingAction || rejectionReason.trim().length < 3}
                    className="bg-rose-700 hover:bg-rose-800 text-white"
                  >
                    Reject
                  </Button>
                </div>
              </div>
            )}

            {/* Transmission Form */}
            {isSending && (
              <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg space-y-2 mt-2">
                <span className="font-bold text-sky-900 flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-sky-700" />
                  Record Document Transmission Evidence
                </span>
                <p className="text-[11px] text-sky-900">Send the letter{draft.enclosures?.length ? ` and its ${draft.enclosures.length} enclosure(s)` : ''} yourself first. This form only records how and to whom it went.</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-semibold text-sky-800 block">Recipient Name *</label>
                    <input
                      type="text"
                      value={sendRecipientName}
                      onChange={(e) => setSendRecipientName(e.target.value)}
                      placeholder="e.g. State Farm Claims Adjuster"
                      className="w-full text-xs p-1.5 bg-white border border-sky-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-sky-800 block">Transmission Channel *</label>
                    <select
                      value={sendChannel}
                      onChange={(e) => setSendChannel(e.target.value)}
                      className="w-full text-xs p-1.5 bg-white border border-sky-300 rounded"
                    >
                      <option value="EMAIL">Electronic / Secure Email</option>
                      <option value="PORTAL">Direct Insurer / Client Portal</option>
                      <option value="CERTIFIED_MAIL">Certified US Mail</option>
                      <option value="FAX">Secure Facsimile</option>
                      <option value="MANUAL_HAND_DELIVERY">Manual Hand Delivery</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-sky-800 block">Recipient Email</label>
                    <input
                      type="email"
                      value={sendRecipientEmail}
                      onChange={(e) => setSendRecipientEmail(e.target.value)}
                      placeholder="claims@carrier.com"
                      className="w-full text-xs p-1.5 bg-white border border-sky-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-sky-800 block">Mailing Address / Notes</label>
                    <input
                      type="text"
                      value={sendRecipientAddress}
                      onChange={(e) => setSendRecipientAddress(e.target.value)}
                      placeholder="Optional street address or portal ref"
                      className="w-full text-xs p-1.5 bg-white border border-sky-300 rounded"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={sendNotes}
                  onChange={(e) => setSendNotes(e.target.value)}
                  placeholder="Optional transmission notes..."
                  className="w-full text-xs p-1.5 bg-white border border-sky-300 rounded"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <Button size="sm" variant="outline" onClick={() => setIsSending(false)}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleSend}
                    disabled={loadingAction || !sendRecipientName.trim()}
                    className="bg-[#06244B] text-white"
                  >
                    {loadingAction ? 'Recording...' : 'Log Transmission Evidence'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Missing Fields */}
        {activeTab === 'missingFields' && (
          <div className="space-y-2">
            {missingFlags.length === 0 && !(editable && (typedFields.length > 0 || wordingSections.length > 0 || state === 'NEEDS_CORRECTION')) ? (
              <div className="p-6 text-center text-slate-500 bg-slate-50 border border-slate-200 rounded-lg">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                <span className="font-semibold text-slate-800 block">Nothing is missing</span>
                <span className="text-[11px] text-slate-500">This does not mean the document is approved.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {editable && typedFields.length > 0 && (
                  <FactInputs fields={typedFields} values={{ ...typed, ...facts }} onChange={(k, v) => setFacts((x) => ({ ...x, [k]: v }))} />
                )}
                {wordingSections.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-700">{attorney ? 'Your wording for this matter. It is used in this document only.' : 'Written by the attorney:'}</p>
                    <WordingInputs sections={wordingSections} values={{ ...ownWording, ...draftText }} readOnly={!attorney || !editable} onChange={(k, v) => setDraftText((x) => ({ ...x, [k]: v }))} />
                  </div>
                )}
                {editable && (
                  <div className="flex items-center justify-end gap-3">
                    <span className="text-[11px] text-slate-600">The earlier draft stays on record.</span>
                    <Button size="sm" variant="secondary" onClick={handleComplete} disabled={loadingAction || (state !== 'NEEDS_CORRECTION' && Object.keys({ ...filledIn(facts), ...filledIn(draftText) }).length === 0)}>
                      {loadingAction ? 'Saving...' : 'Save as a new version'}
                    </Button>
                  </div>
                )}
                {recordGaps.length > 0 && <div className="flex items-center gap-1.5 text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>{recordGaps.length} field(s)</strong> are missing in the matter’s records. Complete the record, then make a new version.
                  </span>
                </div>}
                {recordGaps.length > 0 && <div className="border border-[#EAECF0] rounded-lg overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-xs">
                    <thead className="bg-[#F9FAFB] text-slate-500 font-semibold border-b border-[#EAECF0]">
                      <tr>
                        <th className="py-2 px-3">Missing Field</th>
                        <th className="py-2 px-3">Entity</th>
                        <th className="py-2 px-3">Remedy</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAECF0]">
                      {recordGaps.map((flag, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-semibold text-[#06244B]">
                            {typeof flag === 'string' ? flag : flag.label || flag.placeholderTag || flag.field}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{flag.sourceEntity || 'Matter'}</td>
                          <td className="py-2 px-3 text-slate-500 text-[11px]">
                            {flag.suggestedTaskTitle || flag.description || 'Update matter record'}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const target = flag.sourceRecordNavigationUrl || flag.navigationUrl || `/matters/${draft.matterId}`;
                                onClose?.();
                                navigate(target);
                              }}
                              className="px-2 py-1 rounded border border-[#06244B]/30 text-[11px] font-semibold text-[#06244B] hover:bg-slate-100"
                            >
                              Complete Record
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await documentService.createFollowUpTask({
                                    matterId: draft.matterId,
                                    missingField: {
                                      placeholderTag: typeof flag === 'string' ? flag : (flag.placeholderTag || flag.field || 'MissingField'),
                                      sourceEntity: flag.sourceEntity || 'Matter',
                                      sourceField: flag.sourceField || flag.field || 'unknown',
                                      description: flag.description,
                                    },
                                    title: flag.suggestedTaskTitle,
                                    description: flag.suggestedTaskDescription,
                                  });
                                  addToast('Follow-up task created for missing field.', 'success');
                                } catch (err) {
                                  addToast(err?.message || 'Could not create follow-up task.', 'error');
                                }
                              }}
                              className="px-2 py-1 rounded border border-amber-300 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                            >
                              Follow-up Task
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Versioning & Safe Regeneration */}
        {activeTab === 'versions' && (
          <div className="space-y-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-slate-800 block">Safe Regeneration &amp; Attorney Edit Protection</span>
                <span className="text-[11px] text-slate-600">
                  Generate a side-by-side candidate version from updated matter facts without overwriting attorney edits.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="xs" variant="outline" icon={Edit3} onClick={handleToggleManualEdits}>
                  {draft.hasManualEdits ? 'Clear Manual Edit Lock' : 'Mark Attorney Edits'}
                </Button>
                <Button
                  size="xs"
                  variant="primary"
                  icon={RefreshCw}
                  onClick={handleGenerateCandidate}
                  disabled={regenerating}
                >
                  {regenerating ? 'Generating...' : 'Generate Candidate Version'}
                </Button>
              </div>
            </div>

            {candidateResult && (
              <div className="p-3 bg-white border border-blue-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#06244B] flex items-center gap-1.5">
                    <GitCompare className="w-4 h-4 text-blue-600" />
                    Candidate Comparison: {candidateResult.previousDraftCode} → {candidateResult.candidateDraftCode}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                    {candidateResult.comparison?.recommendation}
                  </span>
                </div>

                {candidateResult.comparison?.manualEditsWarning && (
                  <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900">
                    {candidateResult.comparison.manualEditsWarning}
                  </div>
                )}

                <div className="text-[11px] text-slate-600">
                  Changed Fields Detected: <strong>{candidateResult.comparison?.changedFieldsCount || 0}</strong>
                </div>

                {candidateResult.comparison?.changedFields?.length > 0 && (
                  <div className="border border-slate-200 rounded overflow-x-auto">
                    <table className="w-full min-w-[380px] text-left text-[11px]">
                      <thead className="bg-slate-50 border-b">
                        <tr>
                          <th className="p-2">Field</th>
                          <th className="p-2">Previous</th>
                          <th className="p-2">Candidate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {candidateResult.comparison.changedFields.map((c, idx) => (
                          <tr key={idx}>
                            <td className="p-2 font-mono">{c.field}</td>
                            <td className="p-2 text-rose-700">{String(c.previousValue ?? '—')}</td>
                            <td className="p-2 text-emerald-700 font-semibold">{String(c.currentValue ?? '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="xs" variant="outline" onClick={handleRejectCandidate} disabled={regenerating}>
                    Keep Previous Version
                  </Button>
                  <Button size="xs" variant="primary" icon={FileCheck} onClick={handleAcceptCandidate} disabled={regenerating}>
                    Accept Candidate Version
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Transmission */}
        {activeTab === 'transmission' && (
          <div className="space-y-3">
            <div className="p-3 bg-white border border-[#EAECF0] rounded-lg space-y-2">
              <span className="font-bold text-slate-800 block">Transmission Log &amp; Signature Execution Evidence</span>
              {draft.status === 'Signed' && signatureEvidence && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded space-y-1 text-xs text-emerald-900">
                  <div className="font-bold">Executed ({signatureEvidence.executionMethod || 'WET_INK'})</div>
                  <div>Signer: {signatureEvidence.signerName}</div>
                  {signatureEvidence.signedAt && <div>Signed At: {new Date(signatureEvidence.signedAt).toLocaleString()}</div>}
                  {signatureEvidence.recordedByName && <div>Recorded By: {signatureEvidence.recordedByName}</div>}
                </div>
              )}
              {draft.status === 'Sent' || draft.status === 'Signed' || transmissionEvidence ? (
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-500">Status:</span>
                    <span className="font-bold text-emerald-700">{draft.status === 'Signed' ? 'SIGNED' : transmissionEvidence?.sendStatus || 'SENT'}</span>
                  </div>
                  {transmissionEvidence && (
                    <div className="mt-2 p-2 bg-slate-50 rounded font-mono text-[11px] text-slate-700 whitespace-pre-wrap">
                      {JSON.stringify(transmissionEvidence, null, 2)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-slate-500 text-[11px] p-3 bg-slate-50 rounded">
                  This document has not been transmitted yet. Approved drafts can be sent via email, portal, certified mail, or fax.
                </div>
              )}
            </div>
          </div>
        )}

        <AiNotice />

        {/* Footer */}
        <div className="flex justify-end pt-3 border-t border-[#EAECF0]">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {isSignatureModalOpen && (
        <SignatureTrackingModal
          isOpen={isSignatureModalOpen}
          onClose={() => setIsSignatureModalOpen(false)}
          matterId={draft.matterId}
          matterNumber={draft.matterNumber || draft.matter?.matterNumber}
          draftId={draft.id}
          documentId={draft.finalDocumentId}
          documentTitle={draft.title}
          signerName={draft.clientName || draft.client?.name || 'Client Signer'}
          initialStatus={draft.status}
          envelopeId={transmissionEvidence?.envelopeId || null}
          initialSignedAt={signatureEvidence?.signedAt || null}
          initialSignatureEvidence={signatureEvidence || null}
          onStatusUpdated={() => {
            documentService
              .getDraftById(draft.id)
              .then((fresh) => {
                if (fresh) {
                  setLoaded(fresh);
                  onStatusChanged?.(fresh);
                }
              })
              .catch(() => {});
          }}
        />
      )}
    </Modal>
  );
}
