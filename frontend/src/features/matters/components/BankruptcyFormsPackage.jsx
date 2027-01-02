import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { documentService } from '../../../services/documentService';

/** The filled-in petition, schedules and statements of one bankruptcy case as one download. */
export function BankruptcyFormsPackage({ matterId, refresh = 0, onMade }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [pack, setPack] = useState(null);
  const [error, setError] = useState('');
  const [making, setMaking] = useState(false);

  useEffect(() => {
    let current = true;
    setPack(null);
    setError('');
    documentService
      .getFormsPackage(matterId)
      .then((p) => current && setPack(p))
      .catch((err) => current && setError(err?.message || 'The list of official forms could not be loaded.'));
    return () => {
      current = false;
    };
  }, [matterId, refresh]);

  const make = async () => {
    setMaking(true);
    try {
      await documentService.downloadFormsPackage(matterId, pack.fileName);
      addToast('The filled-in official forms were downloaded and saved with the matter’s documents.', 'success');
      onMade?.();
    } catch (err) {
      addToast(err?.message || 'The official forms could not be made.', 'error');
    } finally {
      setMaking(false);
    }
  };

  return (
    <div className="rounded border border-[#D9D6CF] bg-white p-3 space-y-3 text-xs text-[#202A35]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#06244B]">Petition and schedules{pack?.chapter ? `, Chapter ${pack.chapter}` : ''}</p>
          <p className="text-[#667085]">The court’s own PDF forms, filled in from this case, with the creditor matrix and an index. Nothing is signed or sent to the court.</p>
        </div>
        {hasPermission('documents:upload') && (
          <Button size="sm" icon={Download} onClick={make} loading={making} disabled={!pack || making}>
            Download filled-in official forms (ZIP)
          </Button>
        )}
      </div>
      {!pack && <p role={error ? 'alert' : undefined} className={error ? 'text-[#B42318]' : 'text-[#667085]'}>{error || 'Checking which forms apply…'}</p>}
      {pack?.undecided.length > 0 && (
        <div className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
          <p className="font-semibold">Decide first</p>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">{pack.undecided.map((u) => <li key={u}>{u}</li>)}</ul>
        </div>
      )}
      {pack && (
        <ul className="divide-y divide-[#D9D6CF]/50 max-h-64 overflow-y-auto">
          {pack.forms.map((f) => (
            <li key={f.key} className="py-1.5">
              <details>
                <summary className="cursor-pointer">
                  <strong>{f.number}</strong>: {f.title}
                  <span className="text-[#667085]">
                    {' '}({f.edition}{f.copies > 1 ? `, ${f.copies} copies for all entries` : ''}{f.confidential ? ', private, not stored' : ''}) {f.open.length ? `• still open` : ''}
                  </span>
                </summary>
                <ul className="list-disc pl-5 mt-1 space-y-0.5">
                  {f.open.map((o) => <li key={o}>{o}</li>)}
                  {f.open.length === 0 && <li>Signatures and dates</li>}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
