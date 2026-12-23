import React, { useState } from 'react';
import { Download, Paperclip } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { documentService } from '../../../services/documentService';

const CLOSED = ['Sent', 'Signed', 'Rejected', 'Superseded', 'Archived'];

/** The matter documents that go out with a letter. */
export function DraftEnclosures({ draft, canEdit, attorney, onChanged }) {
  const { addToast } = useToast();
  const [documents, setDocuments] = useState(null); // null while the list is closed
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);
  const enclosures = draft.enclosures || [];
  const editable = canEdit && !CLOSED.includes(draft.status) && (draft.reviewState !== 'ATTORNEY_APPROVED' || attorney);

  const run = async (work, failure) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      addToast(err?.message || failure, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openList = () =>
    run(async () => {
      const list = await documentService.getDocuments({ matterId: draft.matterId, limit: 100 });
      setDocuments((Array.isArray(list) ? list : []).filter((d) => d.id !== draft.finalDocumentId));
      setChosen(enclosures.map((e) => e.documentId));
    }, 'The matter documents could not be loaded.');

  const save = () =>
    run(async () => {
      await documentService.setDraftEnclosures(draft.id, chosen);
      setDocuments(null);
      addToast(chosen.length ? `${chosen.length} enclosure(s) saved with this letter.` : 'The enclosures were removed from this letter.', 'success');
      await onChanged();
    }, 'The enclosures could not be saved.');

  const toggle = (id) => setChosen((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <div className="p-3 bg-white border border-[#EAECF0] rounded-lg space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-700 flex items-center gap-1.5"><Paperclip className="w-3.5 h-3.5" /> Enclosures ({enclosures.length})</span>
        <div className="flex gap-2">
          {editable && !documents && <Button size="xs" variant="outline" onClick={openList} disabled={busy}>Choose Documents</Button>}
          {enclosures.length > 0 && (
            <Button
              size="xs"
              variant="outline"
              icon={Download}
              disabled={busy}
              onClick={() => run(() => documentService.downloadDraftPackage(draft.id, draft.draftCode), 'The package could not be downloaded.')}
            >
              Letter and Enclosures (ZIP)
            </Button>
          )}
        </div>
      </div>
      {!documents && enclosures.length === 0 && <p className="text-slate-600">No documents go out with this letter.</p>}
      {!documents && enclosures.length > 0 && (
        <ol className="list-decimal list-inside space-y-0.5 text-slate-700">
          {enclosures.map((e) => <li key={e.documentId}>{e.title} <span className="text-slate-500">({e.documentCode}, {e.fileName})</span></li>)}
        </ol>
      )}
      {documents && (
        <div className="space-y-2">
          <div className="max-h-52 overflow-y-auto border border-[#EAECF0] rounded divide-y divide-[#EAECF0]">
            {documents.length === 0 && <p className="p-2 text-slate-600">This matter has no other documents.</p>}
            {documents.map((d) => (
              <label key={d.id} className="p-2 flex items-center gap-2 cursor-pointer hover:bg-slate-50">
                <input type="checkbox" checked={chosen.includes(d.id)} onChange={() => toggle(d.id)} />
                <span>{d.title} <span className="text-slate-500">({d.documentCode})</span></span>
                {d.isPrivileged && <span className="ml-auto font-semibold text-amber-800">Privileged</span>}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="xs" variant="outline" onClick={() => setDocuments(null)}>Cancel</Button>
            <Button size="xs" onClick={save} disabled={busy}>Save Enclosures</Button>
          </div>
        </div>
      )}
    </div>
  );
}
