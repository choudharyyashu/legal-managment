import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, FileText, Gavel, RefreshCw } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../hooks/useAuth';
import { documentService } from '../../../services/documentService';
import { isAttorney, isWordingGap, may, WORDING_STATES } from '../utils/documentStatus';
import { StatusBadge } from './StatusBadge';
import { FactInputs, WordingInputs, filledIn } from './DocumentFields';
import { OfficialForms } from '../../matters/components/OfficialForms';

const RECIPIENTS = {
  client: 'The client', court: 'The court', insurer: 'The insurance company', provider: 'The medical provider',
  trustee: 'The trustee', internal: 'The firm’s own file', other: 'Named when the draft is made',
};

function List({ title, items, empty }) {
  return (
    <div>
      <h4 className="text-xs font-bold text-slate-800">{title}</h4>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500 mt-1">{empty}</p>
      ) : (
        <ul className="mt-1 list-disc pl-5 text-xs text-slate-700 space-y-0.5">{items.map((x) => <li key={x}>{x}</li>)}</ul>
      )}
    </div>
  );
}

/** One of the 300 documents: what it is and needs, making a draft of it, and the firm's legal text for it. */
export function CatalogDocumentModal({ catalogId, matters = [], defaultMatterId = '', onClose, onGenerated, onWordingChanged }) {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { currentUser } = useAuth();
  const attorney = isAttorney(currentUser);
  const canMake = may(currentUser, 'documents:upload');
  const canDecide = attorney && may(currentUser, 'documents:approve');

  const [tab, setTab] = useState('about');
  const [doc, setDoc] = useState(null);
  const [wording, setWording] = useState(null);
  const [error, setError] = useState('');
  const [matterId, setMatterId] = useState(defaultMatterId);
  const [facts, setFacts] = useState({});
  const [draftText, setDraftText] = useState({});
  const [check, setCheck] = useState(null);
  const [sharedText, setSharedText] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      // A server that is older than this screen has no wording service; the rest is still useful then.
      const [d, w] = await Promise.all([documentService.getAutomationById(catalogId), documentService.getWording(catalogId).catch(() => null)]);
      if (!d?.catalogId) throw new Error('The server sent no details for this document.');
      setDoc({ ...d, sections: d.sections || [], requirements: d.requirements || [], signatures: d.signatures || [], attachments: d.attachments || [] });
      setWording(w?.review ? w : null);
      setSharedText(Object.fromEntries((w?.sections || []).filter((s) => !s.perMatter).map((s) => [s.key, s.text])));
      setConfirmed(false);
      setNotes('');
    } catch (err) {
      setError(err?.message || 'This document could not be loaded.');
    }
  }, [catalogId]);

  useEffect(() => {
    load();
  }, [load]);

  const inputs = (doc?.requirements || []).filter((r) => r.source === 'input');
  const records = (doc?.requirements || []).filter((r) => r.source === 'record');
  const shared = (wording?.sections || []).filter((s) => !s.perMatter);
  const wordingGaps = (check?.missingFields || []).filter(isWordingGap);
  const factGaps = (check?.missingFields || []).filter((x) => !isWordingGap(x));
  const inputKeys = new Set(inputs.map((x) => x.key));
  const recordGaps = factGaps.filter((x) => !inputKeys.has(x.sourceField));
  // Only the sections the template in use still leaves open can be filled in for one draft.
  const openSections = (doc?.sections || []).filter((s) => wordingGaps.some((g) => g.sourceField === s.key) || draftText[s.key]);

  const overrides = () => {
    const text = attorney ? filledIn(draftText) : {};
    return { ...filledIn(facts), ...(Object.keys(text).length ? { approvedWording: text } : {}) };
  };

  const act = async (name, work) => {
    setBusy(name);
    try {
      await work();
    } catch (err) {
      addToast(err?.message || 'That did not work. Try again.', 'error');
    } finally {
      setBusy('');
    }
  };

  const runCheck = () => act('check', async () => setCheck(await documentService.validateDraftPrerequisites({ matterId, templateId: doc.templateCode, customOverrides: overrides() })));

  const makeDraft = () =>
    act('make', async () => {
      const res = await documentService.generateDraft({ matterId, templateId: doc.templateCode, title: doc.title, allowIncomplete: true, customOverrides: overrides() });
      addToast(`Draft ${res?.draft?.draftCode || ''} was made. It is not approved.`, 'success');
      onGenerated?.(res?.draft);
      onClose();
    });

  const saveWording = () =>
    act('save', async () => {
      await documentService.saveWording(catalogId, { sections: filledIn(sharedText), ...(notes.trim() ? { notes: notes.trim() } : {}) });
      addToast('The wording was saved as a new version. It is not in use until it is approved.', 'success');
      await load();
      onWordingChanged?.();
    });

  const decide = (version, decision) =>
    act(decision, async () => {
      if (decision === 'approve') await documentService.approveWording(catalogId, version.id, { confirm: true, notes: notes.trim() || undefined });
      else await documentService.rejectWording(catalogId, version.id, { notes: notes.trim() });
      addToast(decision === 'approve' ? `Version ${version.versionNumber} is approved and in use.` : `Version ${version.versionNumber} was rejected.`, 'success');
      await load();
      onWordingChanged?.();
    });

  const waiting = wording?.versions?.find((v) => v.status === 'Under Review');
  const hasUnsaved = shared.some((s) => (sharedText[s.key] || '') !== s.text);
  const tabs = [
    ['about', 'What it is and needs'],
    ...(canMake ? [['draft', 'Make a draft']] : []),
    ...(doc?.sections?.length ? [['wording', 'Legal wording']] : []),
  ];

  return (
    <Modal isOpen onClose={onClose} title={doc ? doc.title : catalogId} subtitle={doc ? `${doc.catalogId} · ${doc.practiceArea} · ${doc.category}` : undefined} maxWidth="max-w-4xl">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Button size="xs" variant="outline" icon={RefreshCw} onClick={load}>Try again</Button>
        </div>
      )}
      {!doc && !error && <p className="text-xs text-slate-500 p-6 text-center">Loading…</p>}
      {doc && (
        <div className="space-y-4">
          <div className="flex gap-4 border-b border-slate-200 overflow-x-auto" role="tablist">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`pb-2 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${tab === id ? 'border-[#06244B] text-[#06244B]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {doc.activeVersion && !doc.activeVersion.isCurrentContent && (
            <p className="p-2.5 rounded-lg border border-orange-200 bg-orange-50 text-xs text-orange-900">
              Drafts still use template version {doc.activeVersion.versionNumber}. The fields listed here belong to the newer layout, which is used after the firm publishes it.
            </p>
          )}

          {tab === 'about' && (
            <div className="space-y-4">
              {doc.purpose && <p className="text-sm text-slate-800">{doc.purpose}</p>}
              <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div><dt className="text-slate-500">Goes to</dt><dd className="font-semibold text-slate-800">{RECIPIENTS[doc.recipient] || doc.recipient}</dd></div>
                <div><dt className="text-slate-500">Made when</dt><dd className="font-semibold text-slate-800">{doc.trigger}</dd></div>
                <div><dt className="text-slate-500">Formats</dt><dd className="font-semibold text-slate-800">Word and PDF</dd></div>
                <div><dt className="text-slate-500">Legal wording</dt><dd><StatusBadge states={WORDING_STATES} value={doc.attorneyReview?.status} /></dd></div>
              </dl>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <List title="Read from the matter’s records" items={records.map((r) => `${r.label}${r.required ? '' : ' (optional)'}`)} empty="Nothing." />
                <List title="Typed in when the draft is made" items={inputs.map((r) => `${r.label}${r.required ? '' : ' (optional)'}`)} empty="Nothing." />
                <List title="Sections with the attorney’s wording" items={doc.sections.map((s) => `${s.title}${s.perMatter ? ' (written for each matter)' : ''}`)} empty="None. An attorney still approves every finished document." />
                <List title="Signatures and attachments" items={[...doc.signatures.map((s) => `Signature: ${s}`), ...doc.attachments.map((a) => `Attachment: ${a}`)]} empty="None." />
              </div>
            </div>
          )}

          {tab === 'draft' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="catalog-matter" className="block text-[11px] font-semibold text-slate-700 mb-1">Matter</label>
                <select
                  id="catalog-matter"
                  value={matterId}
                  onChange={(e) => {
                    setMatterId(e.target.value);
                    setCheck(null);
                  }}
                  className="w-full text-xs px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">{matters.length === 0 ? 'No matters available' : 'Choose a matter…'}</option>
                  {matters.map((m) => <option key={m.id} value={m.id}>{m.matterNumber} — {m.title}</option>)}
                </select>
              </div>

              {matterId && /bankruptcy|immigration/i.test(doc.practiceArea || '') && (
                <OfficialForms key={matterId} matterId={matterId} catalogId={catalogId} onSaved={onGenerated ? () => onGenerated() : undefined} />
              )}
              {matterId && /^CAT-(159|19[4-9]|20\d|210)$/.test(catalogId) && (
                <p className="text-xs text-slate-600">
                  The official form is filled in above from the saved answers. Nothing has to be copied by hand. The draft below is only the firm’s own review sheet; it is not the official form and is not filed.
                </p>
              )}

              {inputs.length > 0 && <FactInputs fields={inputs} values={facts} onChange={(k, v) => setFacts((x) => ({ ...x, [k]: v }))} />}

              {check && recordGaps.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p className="font-semibold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Missing in the matter’s records</p>
                  <ul className="mt-1.5 space-y-1">
                    {recordGaps.map((g) => (
                      <li key={g.placeholderTag} className="flex flex-wrap items-center justify-between gap-2">
                        <span>{g.label || g.description}</span>
                        {g.sourceRecordNavigationUrl && (
                          <button type="button" onClick={() => { onClose(); navigate(g.sourceRecordNavigationUrl); }} className="font-semibold underline cursor-pointer">Open the record</button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {check && factGaps.length > recordGaps.length && (
                <p className="text-xs text-amber-900">{factGaps.length - recordGaps.length} required field(s) above are still empty or not valid.</p>
              )}

              {check && openSections.length > 0 && (
                <div className="rounded-lg border border-slate-200 p-3 space-y-3">
                  <p className="text-xs text-slate-700">
                    {attorney
                      ? 'These sections have no approved wording. You can write them for this matter now, or leave them open.'
                      : 'These sections wait for an attorney’s wording. The draft can be made now, but it cannot be approved until they are filled in.'}
                  </p>
                  <WordingInputs sections={openSections} values={draftText} readOnly={!attorney} onChange={(k, v) => setDraftText((x) => ({ ...x, [k]: v }))} />
                </div>
              )}

              {check && check.missingFields?.length === 0 && (
                <p className="text-xs text-emerald-800 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Nothing is missing. An attorney still has to approve the document.</p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
                <Button variant="outline" size="sm" onClick={runCheck} loading={busy === 'check'} disabled={!matterId || Boolean(busy)}>Check what is missing</Button>
                <Button variant="secondary" size="sm" icon={FileText} onClick={makeDraft} loading={busy === 'make'} disabled={!matterId || !check || Boolean(busy)}>
                  {check?.missingFields?.length ? 'Make an incomplete draft' : 'Make the draft'}
                </Button>
              </div>
            </div>
          )}

          {tab === 'wording' && !wording && <p className="text-xs text-slate-600">The wording could not be loaded from this server.</p>}
          {tab === 'wording' && wording && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                <StatusBadge states={WORDING_STATES} value={wording.review.status} />
                {wording.review.status === 'APPROVED' && (
                  <span>{wording.review.versionNumber}, approved by {wording.review.reviewerName} on {new Date(wording.review.approvedAt).toLocaleDateString()}</span>
                )}
              </div>
              {shared.length > 0 ? (
                <>
                  <p className="text-xs text-slate-600">
                    This text is the same in every matter. {attorney ? `You may use these fields in it: ${wording.allowedFields.map((x) => `{{${x}}}`).join(', ')}` : 'Only an attorney can write or approve it.'}
                  </p>
                  <WordingInputs sections={shared} values={sharedText} readOnly={!attorney} onChange={(k, v) => setSharedText((x) => ({ ...x, [k]: v }))} />
                </>
              ) : (
                <p className="text-xs text-slate-600">Every section of this document is written for each matter, in the draft itself.</p>
              )}
              {doc.sections.some((s) => s.perMatter) && shared.length > 0 && (
                <p className="text-xs text-slate-600">Written for each matter, in the draft: {doc.sections.filter((s) => s.perMatter).map((s) => s.title).join('; ')}.</p>
              )}
              {attorney && shared.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-slate-200">
                  <div>
                    <label htmlFor="wording-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">Notes (required to reject)</label>
                    <input id="wording-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300" />
                  </div>
                  {waiting && canDecide && !hasUnsaved && (
                    <label className="flex items-start gap-2 text-xs text-slate-800">
                      <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
                      <span>I have read version {waiting.versionNumber} and approve this wording for use by the firm. My name and the time are recorded.</span>
                    </label>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={saveWording} loading={busy === 'save'} disabled={!hasUnsaved || Boolean(busy)}>Save as a new version</Button>
                    {waiting && canDecide && !hasUnsaved && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => decide(waiting, 'reject')} loading={busy === 'reject'} disabled={notes.trim().length < 3 || Boolean(busy)}>Reject</Button>
                        <Button variant="secondary" size="sm" icon={Gavel} onClick={() => decide(waiting, 'approve')} loading={busy === 'approve'} disabled={!confirmed || Boolean(busy)}>Approve wording</Button>
                      </>
                    )}
                  </div>
                </div>
              )}
              {wording.versions.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-800 mb-1">Versions</h4>
                  <ul className="text-xs text-slate-700 divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {wording.versions.map((v) => (
                      <li key={v.id} className="p-2 flex flex-wrap justify-between gap-2">
                        <span><strong>{v.versionNumber}</strong> · {v.status} · saved by {v.savedByName || 'unknown'} on {new Date(v.savedAt).toLocaleDateString()}</span>
                        {v.decision && <span>{v.decision === 'APPROVED' ? 'Approved' : 'Rejected'} by {v.reviewerName} on {new Date(v.reviewedAt).toLocaleDateString()}{v.notes ? `: ${v.notes}` : ''}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
