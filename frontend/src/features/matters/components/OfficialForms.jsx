import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { documentService } from '../../../services/documentService';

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

/** The official USCIS or bankruptcy court forms of a matter, filled in from its saved records. */
export function OfficialForms({ matterId, onSaved }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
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

  if (list && list.forms.length === 0) return null;

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-serif text-lg font-bold text-[#06244B]">Official Forms</h3>
        <p className="text-xs text-[#667085]">
          The agency’s own PDF, filled in from this matter. Questions, choices and signatures stay open.
          {list && ` Editions checked on ${day(list.checkedOn)}; compare with the official page before filing.`}
        </p>
      </div>

      <div className="bg-white rounded border border-[#D9D6CF] divide-y divide-[#D9D6CF]/50 shadow-subtle max-h-96 overflow-y-auto">
        {!list ? (
          <p className="p-6 text-center text-xs text-[#667085]">{error || 'Loading forms…'}</p>
        ) : (
          list.forms.map((f) => (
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
              <Button onClick={() => download(result.documentId)}>Download PDF</Button>
            ) : (
              <Button onClick={fill} loading={busy === 'fill'} disabled={busy === 'fill'}>
                Fill in and save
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
              <p className="text-xs text-[#667085]">
                Check each value. What you type here is printed on this form only; it does not change the matter.
              </p>
            </div>
            <List title="Whose data is used" items={form.people} />
            <List title="Needs your attention" items={form.notes} />
            <div className="grid sm:grid-cols-2 gap-3">
              {form.facts.map((f) => {
                const value = answers[f.fact] ?? f.value;
                return (
                  <label key={f.fact} className="block text-xs font-semibold text-[#06244B]">
                    {f.label}
                    <input
                      value={value}
                      onChange={(e) => type(f.fact, e.target.value, f.value)}
                      maxLength={200}
                      placeholder="Not saved; stays empty"
                      className={`w-full mt-1 p-2 border rounded font-normal ${value ? 'border-[#D9D6CF]' : 'border-amber-400 bg-amber-50'}`}
                    />
                  </label>
                );
              })}
            </div>
            {form.entries > 0 && <p className="text-xs text-[#202A35]">{form.entries} saved entries are also printed on the numbered lines.</p>}
            <List title="Place these by hand" items={form.toPlace} />
          </div>
        )}
        {result && (
          <div className="space-y-4">
            <p className="text-sm text-[#202A35]" role="status">
              Saved with the matter’s documents as version {result.versionLabel}. {result.filledCount} fields are filled in. An attorney must review and complete the form before
              it is signed or filed.
            </p>
            <List title="Not printed" items={result.notPrinted.map((n) => `${n.label}: ${n.reason}`)} />
            <List title="Place these by hand" items={result.toPlace} />
            <List title="Left empty because nothing is saved" items={result.missing} />
          </div>
        )}
      </Modal>
    </div>
  );
}
