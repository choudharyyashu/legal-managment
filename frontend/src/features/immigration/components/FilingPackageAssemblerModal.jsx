import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ShieldCheck } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { describeFee, feeSourceOf, getFormByCode } from '../../../data/uscisFormCatalog';
import { documentService } from '../../../services/documentService';
import { OfficialForms } from '../../matters/components/OfficialForms';

const SCENARIOS = [
  ['adjustment', 'Petition and adjustment of status together'],
  ['petition', 'Petition only; visa through a consulate'],
  ['adjustmentOnly', 'Adjustment of status; petition already filed'],
  ['other', 'Other'],
];
const openOf = (n) => [n.unanswered && `${n.unanswered} not answered`, n.unknown && `${n.unknown} unknown`, n.notApplicable && `${n.notApplicable} do not apply`].filter(Boolean).join(', ') || 'all questions answered';

function Alerts({ title, items }) {
  if (!items?.length) return null;
  return (
    <div className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">
      <p className="font-semibold">{title}</p>
      <ul className="list-disc pl-5 mt-1 space-y-0.5">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </div>
  );
}

/** The forms and exhibits an attorney puts into one USCIS filing, as one download. */
function FilingPackage({ matterId, refresh }) {
  const { addToast } = useToast();
  const { hasPermission, role } = usePermissions();
  const [pack, setPack] = useState(null);
  const [error, setError] = useState('');
  const [forms, setForms] = useState(null); // null: what the program suggests
  const [exhibits, setExhibits] = useState(null);
  const [busy, setBusy] = useState('');

  const asked = useRef(0);
  const load = useCallback(
    async (keys) => {
      const turn = ++asked.current;
      try {
        const p = await documentService.getFormsPackage(matterId, keys || undefined);
        // A slow answer to an earlier choice must not replace a newer one.
        if (turn === asked.current) setPack(p), setError('');
      } catch (err) {
        if (turn === asked.current) setError(err?.message || 'The filing could not be loaded.');
      }
    },
    [matterId]
  );
  useEffect(() => {
    load(forms);
    // A new choice is loaded where it is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, refresh]);

  if (!pack) return <p role={error ? 'alert' : undefined} className={`p-6 text-center ${error ? 'text-[#B42318]' : 'text-[#667085]'}`}>{error || 'Reading the case…'}</p>;

  const chosen = forms || pack.forms.filter((f) => f.suggested).map((f) => f.key);
  const shown = exhibits || pack.exhibits.filter((d) => d.suggested).map((d) => d.id);
  const blocked = pack.forms.filter((f) => chosen.includes(f.key) && f.blocked);
  const flip = (all, id) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]);

  const choose = (key) => {
    const next = flip(chosen, key);
    setForms(next);
    load(next);
  };
  const scenario = async (value) => {
    setBusy('scenario');
    try {
      await documentService.saveImmigrationProfile(matterId, { 'filing.scenario': value });
      setForms(null);
      await load(null);
    } catch (err) {
      addToast(err?.message || 'The choice could not be saved.', 'error');
    } finally {
      setBusy('');
    }
  };
  const make = async () => {
    setBusy('make');
    try {
      await documentService.downloadFormsPackage(matterId, pack.fileName, { forms: chosen, exhibits: shown });
      addToast('The filing was downloaded and saved with the matter’s documents. Nothing was sent to USCIS.', 'success');
      await load(forms);
    } catch (err) {
      addToast(err?.message || 'The filing could not be made.', 'error');
    } finally {
      setBusy('');
    }
  };
  const review = async () => {
    setBusy('review');
    try {
      await documentService.reviewFormsPackage(matterId);
      addToast('Your review of the saved versions was recorded.', 'success');
      await load(forms);
    } catch (err) {
      addToast(err?.message || 'The review could not be recorded.', 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-[#B42318]">{error}</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block font-semibold text-[#06244B]">
          Attorney’s choice of filing
          <select value={pack.scenario || ''} onChange={(e) => scenario(e.target.value)} disabled={!hasPermission('matters:edit') || Boolean(busy)} className="w-full mt-1 p-2 border border-[#D9D6CF] rounded bg-white font-normal">
            <option value="">Not chosen; no form is suggested</option>
            {SCENARIOS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <div>
          <p className="font-semibold text-[#06244B]">Who is who</p>
          <ul className="mt-1 space-y-0.5">
            {pack.parties.map((p) => <li key={`${p.role}-${p.name}`}><span className="text-[#667085]">{p.role}:</span> {p.name}</li>)}
          </ul>
        </div>
      </div>

      <Alerts title="Contradictions and gaps in the answers" items={pack.problems} />
      <Alerts title="Check in the case records" items={pack.notes} />
      <Alerts title="These forms cannot be made" items={blocked.map((f) => f.blocked)} />
      <Alerts title="Editions" items={pack.warning ? [pack.warning] : []} />

      <fieldset>
        <legend className="font-semibold text-[#06244B]">Forms in this filing ({chosen.length})</legend>
        <p className="text-[#667085]">The attorney decides. Editions compared with uscis.gov on {pack.checkedOn}. Fees are for orientation; compare Form G-1055 on the day of filing.</p>
        <ul className="mt-2 rounded border border-[#D9D6CF] divide-y divide-[#D9D6CF]/50 max-h-80 overflow-y-auto">
          {pack.forms.map((f) => {
            const info = getFormByCode(f.number);
            return (
              <li key={f.key} className="p-2">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={chosen.includes(f.key)} onChange={() => choose(f.key)} className="mt-0.5" />
                  <span className="min-w-0">
                    <strong className="text-[#06244B]">{f.number}</strong>: {f.title}
                    <span className="block text-[#667085]">
                      Edition {f.edition}{info && ` • ${describeFee(info)}`}{f.open && ` • ${openOf(f.open)}`}
                    </span>
                    {f.suggested && <span className="block text-emerald-800">Suggested: {f.suggested}</span>}
                    {f.note && <span className="block text-[#667085]">{f.note}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        <p className="mt-1 text-[#667085]">Fees: {feeSourceOf().label}, checked {feeSourceOf().checkedOn}.</p>
      </fieldset>

      <fieldset>
        <legend className="font-semibold text-[#06244B]">Exhibits for the index ({shown.length})</legend>
        {pack.exhibits.length === 0 ? (
          <p className="text-[#667085]">The matter has no other documents yet. Upload evidence in the Evidence tab of the case.</p>
        ) : (
          <ul className="mt-1 max-h-48 overflow-y-auto space-y-1">
            {pack.exhibits.map((d) => (
              <li key={d.id}>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={shown.includes(d.id)} onChange={() => setExhibits(flip(shown, d.id))} className="mt-0.5" />
                  <span>{d.title} <span className="text-[#667085]">({d.category}, {d.documentCode})</span></span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <div className="rounded border border-[#D9D6CF] bg-slate-50 p-3 space-y-2">
        <p>
          The download holds each form as its own PDF, a cover letter, an evidence checklist, an exhibit index, a report of missing information and signature instructions. Social Security numbers are not in it.
          Nothing is signed, filed or paid.
        </p>
        {pack.review ? (
          <div className={pack.review.changed.length ? 'text-amber-900' : 'text-emerald-800'}>
            <p className="font-semibold">Reviewed by {pack.review.by} on {new Date(pack.review.at).toLocaleString()} ({pack.review.files.length} documents){pack.review.changed.length ? '. Changed since:' : '. Nothing changed since.'}</p>
            {pack.review.changed.length > 0 && <ul className="list-disc pl-5">{pack.review.changed.map((c) => <li key={c}>{c}</li>)}</ul>}
          </div>
        ) : (
          <p className="text-amber-900">No attorney has recorded a review of this filing.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {hasPermission('documents:upload') && (
            <Button size="sm" icon={Download} onClick={make} loading={busy === 'make'} disabled={Boolean(busy) || !chosen.length || blocked.length > 0}>
              Download filing (ZIP)
            </Button>
          )}
          {['attorney', 'super_admin'].includes(role) && hasPermission('documents:upload') && (
            <Button size="sm" variant="outline" icon={ShieldCheck} onClick={review} loading={busy === 'review'} disabled={Boolean(busy)}>
              I reviewed the saved versions
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The USCIS forms of one immigration matter: one filing together, or each of the 17 forms alone. */
export function FilingPackageAssemblerModal({ isOpen, onClose, immigrationCase, cases = [], onSelectCase, onOpenCreatePetition }) {
  const [tab, setTab] = useState('filing');
  const [round, setRound] = useState(0);
  if (!isOpen) return null;
  const matterId = immigrationCase?.matterId || immigrationCase?.id;

  return (
    <Modal isOpen onClose={onClose} title="Immigration forms" subtitle={immigrationCase ? `${immigrationCase.matterNumber}: ${immigrationCase.title}` : undefined} size="xl">
      <div className="space-y-4 text-xs text-[#202A35]">
        {cases.length > 0 && onSelectCase && (
          <label className="block font-semibold text-[#06244B]">
            Matter
            <select value={immigrationCase?.id || ''} onChange={(e) => onSelectCase(cases.find((c) => c.id === e.target.value))} className="w-full mt-1 p-2 border border-[#D9D6CF] rounded bg-white font-normal">
              {cases.map((c) => <option key={c.id} value={c.id}>{c.matterNumber}: {c.title}</option>)}
            </select>
          </label>
        )}
        {!matterId ? (
          <div className="p-6 text-center space-y-3">
            <p>There is no immigration matter yet.</p>
            {onOpenCreatePetition && <Button size="sm" onClick={onOpenCreatePetition}>New petition</Button>}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF]">
              <div role="tablist" className="flex gap-4">
                {[['filing', 'Filing package'], ['single', 'Single forms']].map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`pb-2 font-semibold border-b-2 ${tab === id ? 'border-[#A4432B] text-[#A4432B]' : 'border-transparent text-[#667085]'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <Link to={`/immigration/questionnaires?matter=${matterId}`} className="pb-2 font-semibold underline text-[#06244B]">Open the questionnaire</Link>
            </div>
            {tab === 'filing' ? <FilingPackage key={matterId} matterId={matterId} refresh={round} /> : <OfficialForms key={matterId} matterId={matterId} onSaved={() => setRound((n) => n + 1)} />}
          </>
        )}
      </div>
    </Modal>
  );
}
