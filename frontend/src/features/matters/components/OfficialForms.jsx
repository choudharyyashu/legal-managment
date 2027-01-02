import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { documentService, saveBlob } from '../../../services/documentService';
import { AnswerField } from '../../../components/shared/AnswerField';
import { BankruptcyFormsPackage } from './BankruptcyFormsPackage';

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC' });

function List({ title, items }) {
  if (!items?.length) return null;
  return (
    <div className="text-xs text-[#202A35]">
      <p className="font-semibold text-[#06244B]">{title}</p>
      <ul className="list-disc pl-5 mt-1 space-y-0.5">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** A question behind another answer is shown once that answer calls for it. The other question may be on another form. */
function isShown(fact, facts, answers) {
  if (!fact.when) return true;
  const [name, ...wanted] = fact.when;
  const before = facts.find((f) => f.fact === name);
  return !before || (wanted.includes(answers[name] ?? before.value) && isShown(before, facts, answers));
}

const savePdf = (base64, fileName) => saveBlob(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'application/pdf' }), fileName);

const MANY = 40; // a longer form shows its questions part by part

/** The questions of one group. In a long form the group opens with a click and says how much is still open. */
function Group({ name, facts, answers, onType, states, folded }) {
  const valueOf = (f) => answers[f.fact] ?? f.value;
  const open = facts.filter((f) => !valueOf(f) && !f.derived).length;
  const fields = (
    <div className="grid sm:grid-cols-2 gap-3">
      {facts.map((f) => (
        <AnswerField
          key={f.fact}
          label={f.page ? `${f.label} (page ${f.page})` : f.label}
          value={valueOf(f)}
          onChange={(value) => onType(f.fact, value, f.value)}
          options={f.options}
          maxLength={f.maxLength}
          source={f.source}
          derived={f.derived}
          states={states}
          placeholder="Not saved; stays empty"
        />
      ))}
    </div>
  );
  if (folded === null) {
    return (
      <fieldset className="space-y-2">
        {name && <legend className="text-sm font-bold text-[#06244B]">{name}</legend>}
        {fields}
      </fieldset>
    );
  }
  return (
    <details open={!folded} className="rounded border border-[#D9D6CF]">
      <summary className="cursor-pointer p-2 text-sm font-bold text-[#06244B]">
        {name} <span className="text-xs font-normal text-[#667085]">{open ? `${open} of ${facts.length} open` : 'all answered'}</span>
      </summary>
      <div className="p-3 pt-1">{fields}</div>
    </details>
  );
}

/**
 * The official USCIS or bankruptcy court forms of a matter, filled in from its saved records.
 * With a catalogId, only the forms that belong to that document of the catalog.
 */
export function OfficialForms({ matterId, onSaved, catalogId = null }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [round, setRound] = useState(0); // the package list is read again after a form was filled in
  const mayFill = hasPermission('documents:upload');

  const load = useCallback(async () => {
    try {
      setList(await documentService.getOfficialForms(matterId));
      setError('');
    } catch (err) {
      setError(err?.message || 'The official forms could not be loaded.');
    }
  }, [matterId]);

  useEffect(() => {
    load();
  }, [load]);

  const close = useCallback(() => {
    setForm(null);
    setResult(null);
    setAnswers({});
    setSearch('');
  }, []);

  const open = async (key) => {
    setBusy(key);
    try {
      setForm(await documentService.getOfficialForm(matterId, key));
    } catch (err) {
      addToast(err?.message || 'The form could not be opened.', 'error');
    } finally {
      setBusy('');
    }
  };

  const fill = async () => {
    setBusy('fill');
    try {
      setResult(await documentService.fillOfficialForm(matterId, form.key, answers));
      load();
      setRound((n) => n + 1);
      onSaved?.();
    } catch (err) {
      addToast(err?.message || 'The form could not be filled in.', 'error');
    } finally {
      setBusy('');
    }
  };

  const download = async (documentId) => {
    try {
      await documentService.downloadDocument(documentId);
    } catch (err) {
      addToast(err?.message || 'Download failed.', 'error');
    }
  };

  const type = (fact, value, saved) =>
    setAnswers((old) => {
      const { [fact]: _dropped, ...rest } = old;
      return value === saved ? rest : { ...rest, [fact]: value };
    });

  const forms = (list?.forms || []).filter((f) => !catalogId || f.catalogId === catalogId);
  if (list && forms.length === 0) return null;
  const petition = forms.some((f) => f.key === 'b101' || f.key === 'b201');
  const shown = (form?.facts || []).filter((f) => isShown(f, form.facts, answers));
  const long = shown.length > MANY;
  const wanted = search.trim().toLowerCase();
  const found = wanted ? shown.filter((f) => `${f.group || ''} ${f.label}`.toLowerCase().includes(wanted)) : shown;
  const groups = [...new Set(found.map((f) => f.group || 'From the matter'))];
  const askedOnForm = (form?.facts || []).some((f) => f.kept);

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-serif text-lg font-bold text-[#06244B]">Official Forms</h3>
        <p className="text-xs text-[#667085]">
          The agency’s own PDF, filled in from this matter. Questions, choices and signatures stay open.
          {list && ` Editions checked on ${day(list.checkedOn)}; compare with the official page before filing.`}
        </p>
      </div>

      {petition && (
        <BankruptcyFormsPackage
          matterId={matterId}
          refresh={round}
          onMade={() => {
            load();
            onSaved?.();
          }}
        />
      )}

      <div className="bg-white rounded border border-[#D9D6CF] divide-y divide-[#D9D6CF]/50 shadow-subtle max-h-96 overflow-y-auto">
        {!list ? (
          <p className="p-6 text-center text-xs text-[#667085]">{error || 'Loading forms…'}</p>
        ) : (
          forms.map((f) => (
            <div key={f.key} className="p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#06244B]">
                  {f.number}: {f.title}
                </p>
                <p className="text-xs text-[#667085] mt-0.5">
                  Edition {f.edition} •{' '}
                  <a href={f.page} target="_blank" rel="noopener noreferrer" className="underline">
                    Official page
                  </a>
                  {f.document && ` • Saved as ${f.document.documentCode}, ${f.document.currentVersion}`}
                </p>
              </div>
              <div className="flex gap-2">
                {f.document && (
                  <Button size="sm" variant="outline" onClick={() => download(f.document.id)}>
                    Download
                  </Button>
                )}
                {mayFill && (
                  <Button size="sm" variant="outline" onClick={() => open(f.key)} loading={busy === f.key} disabled={Boolean(busy)}>
                    Fill in
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        isOpen={Boolean(form)}
        onClose={close}
        title={form ? `Form ${form.number}` : ''}
        size="xl"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close} disabled={busy === 'fill'}>
              {result ? 'Close' : 'Cancel'}
            </Button>
            {result ? (
              <Button onClick={() => (result.pdfBase64 ? savePdf(result.pdfBase64, result.fileName) : download(result.documentId))}>Download PDF</Button>
            ) : (
              <Button onClick={fill} loading={busy === 'fill'} disabled={busy === 'fill' || Boolean(form?.blocked)}>
                {form?.confidential ? 'Fill in' : 'Fill in and save'}
              </Button>
            )}
          </div>
        }
      >
        {form && !result && (
          <div className="space-y-4">
            <div className="text-sm text-[#202A35] space-y-1">
              <p>
                <strong>{form.title}</strong>, edition {form.edition}
              </p>
              {form.note && <p>{form.note}</p>}
              {form.blocked && <p role="alert" className="text-[#B42318] font-semibold">{form.blocked}</p>}
              {form.warning && <p className="text-amber-900">{form.warning}</p>}
              <p className="text-xs text-[#667085]">
                {askedOnForm
                  ? 'Check each value. Answers to questions are kept with the case and used on every form that asks the same. A change to a name, address or other value from the matter is printed on this form only.'
                  : 'Check each value. What you type here is printed on this form only; it does not change the matter.'}
              </p>
            </div>
            <List title="Whose data is used" items={form.people} />
            <List title="Needs your attention" items={form.notes} />
            {long && (
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a question, for example passport"
                aria-label="Find a question"
                className="w-full p-2 border border-[#D9D6CF] rounded text-xs"
              />
            )}
            {long && found.length === 0 && <p className="text-xs text-[#667085]">No question matches.</p>}
            {groups.map((group) => (
              <Group
                key={`${group}-${wanted ? 'found' : 'all'}`}
                name={groups.length > 1 || group !== 'From the matter' ? group : ''}
                facts={found.filter((f) => (f.group || 'From the matter') === group)}
                answers={answers}
                onType={type}
                states={Boolean(form.states)}
                folded={long ? !wanted : null}
              />
            ))}
            {form.entries > 0 && <p className="text-xs text-[#202A35]">{form.entries} saved entries are also printed on the numbered lines.</p>}
            <List title={form.states ? 'Goes to other pages' : 'Place these by hand'} items={form.toPlace} />
          </div>
        )}
        {result && (
          <div className="space-y-4">
            <p className="text-sm text-[#202A35]" role="status">
              {result.documentId === null ? 'The form is ready to download. It was not stored.' : `Saved with the matter’s documents as version ${result.versionLabel}.`} {result.filledCount} fields are
              filled in. An attorney must review and complete the form before it is signed or filed.
            </p>
            {result.answersKept === false && <p className="text-xs text-amber-900">Your answers are printed on this form but were not kept with the case: only someone who may edit the matter can do that.</p>}
            {result.continuations?.length > 0 && (
              <div className="text-xs text-[#202A35]">
                <p className="font-semibold text-[#06244B]">More pages, for entries that did not fit</p>
                {result.continuations.map((c) => (
                  <button key={c.documentId} type="button" onClick={() => download(c.documentId)} className="block underline mt-1">{c.fileName}</button>
                ))}
              </div>
            )}
            <List title="Not printed" items={result.notPrinted.map((n) => `${n.label}: ${n.reason}`)} />
            {result.documentId && result.pdfBase64 && <p className="text-xs text-amber-900">The Social Security number is only in the PDF you download here. The stored copy does not hold it.</p>}
            <List title={form.states ? 'Goes to other pages' : 'Place these by hand'} items={result.toPlace} />
            <List title="Left empty because nothing is saved" items={result.missing} />
            <List title="Left empty: answered “unknown”" items={result.unknown} />
            <List title="Left empty: answered “does not apply”" items={result.notApplicable} />
          </div>
        )}
      </Modal>
    </div>
  );
}
