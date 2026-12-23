import React, { useEffect, useState } from 'react';
import { Hash } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { apiClient } from '../../../services/apiClient';

/** Gives the chosen documents of a matter consecutive Bates numbers and records them on each document. */
export function BatesModal({ isOpen, onClose, matterId, caseNumber }) {
  const { addToast } = useToast();
  const [documents, setDocuments] = useState([]);
  const [next, setNext] = useState({});
  const [pages, setPages] = useState({}); // documentId -> page count, for chosen documents only
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('');
  const [digits, setDigits] = useState('6');
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const path = `/litigation/matter/${matterId}/bates`;

  const load = () =>
    apiClient
      .get(path)
      .then((res) => {
        setDocuments(res?.data?.documents || []);
        setNext(res?.data?.next || {});
      })
      .catch((err) => setError(err?.message || 'The documents could not be loaded.'));

  useEffect(() => {
    if (!isOpen || !matterId) return;
    setDocuments([]);
    setPages({});
    setReplace(false);
    setError('');
    load();
  }, [isOpen, matterId]);

  const suggested = next[prefix.trim().toUpperCase()] || 1;
  const first = Number(start || suggested);
  const chosen = documents.filter((d) => d.id in pages);
  const total = chosen.reduce((n, d) => n + Number(pages[d.id] || 0), 0);
  const label = (n) => `${prefix.trim().toUpperCase()}${String(n).padStart(Number(digits) || 6, '0')}`;

  const toggle = (id) =>
    setPages((prev) => {
      const { [id]: known, ...rest } = prev;
      return known === undefined ? { ...prev, [id]: '' } : rest;
    });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (chosen.some((d) => !(Number(pages[d.id]) >= 1))) return setError('Enter the number of pages of every chosen document.');
    setSaving(true);
    try {
      await apiClient.post(path, {
        prefix: prefix.trim(),
        start: first,
        digits: Number(digits),
        documents: chosen.map((d) => ({ documentId: d.id, pages: Number(pages[d.id]) })),
        replace,
      });
      addToast(`${chosen.length} document(s) numbered ${label(first)} to ${label(first + total - 1)}.`, 'success');
      setPages({});
      setStart('');
      await load();
    } catch (err) {
      setError(err?.message || 'The numbers could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Bates Numbers" subtitle={`Matter ${caseNumber}`} maxWidth="max-w-3xl">
      <form onSubmit={save} className="space-y-4 text-xs">
        <p className="text-[#667085]">The numbers are recorded on each document and shown in this list. They are not printed on the pages of the file.</p>
        {error && <p className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800" role="alert">{error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input label="Prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="For example: SMITH-" required />
          <Input label="First number" type="number" min="1" value={start} onChange={(e) => setStart(e.target.value)} placeholder={String(suggested)} />
          <Input label="Digits" type="number" min="3" max="10" value={digits} onChange={(e) => setDigits(e.target.value)} required />
        </div>

        <div className="border border-[#D9D6CF] rounded max-h-72 overflow-auto">
          <table className="w-full min-w-[480px] text-left">
            <thead className="bg-[#F5F0E5] text-[#06244B] sticky top-0">
              <tr>
                <th className="p-2">Document</th>
                <th className="p-2">Current numbers</th>
                <th className="p-2 w-24">Pages</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF]/60">
              {documents.length === 0 && <tr><td colSpan={3} className="p-4 text-center text-[#667085]">This matter has no documents.</td></tr>}
              {documents.map((d) => (
                <tr key={d.id}>
                  <td className="p-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={d.id in pages} disabled={d.isPrivileged} onChange={() => toggle(d.id)} />
                      <span>{d.title}{d.isPrivileged && <em className="text-[#A4432B]"> (privileged, cannot be produced)</em>}</span>
                    </label>
                  </td>
                  <td className="p-2 font-mono">{d.batesNumberStart ? `${d.batesNumberStart} – ${d.batesNumberEnd || d.batesNumberStart}` : '—'}</td>
                  <td className="p-2">
                    {d.id in pages && (
                      <input
                        type="number"
                        min="1"
                        value={pages[d.id]}
                        onChange={(e) => setPages((prev) => ({ ...prev, [d.id]: e.target.value }))}
                        aria-label={`Pages of ${d.title}`}
                        className="w-20 p-1 border border-[#D9D6CF] rounded"
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {chosen.some((d) => d.batesNumberStart) && (
          <label className="flex items-center gap-2 p-2.5 bg-amber-50 border border-amber-300 rounded">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Replace the numbers that the chosen documents already have
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#D9D6CF]">
          <span className="font-mono text-[#06244B]">{prefix.trim() && total > 0 ? `${label(first)} – ${label(first + total - 1)}` : ''}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
            <Button size="sm" type="submit" icon={Hash} loading={saving} disabled={chosen.length === 0}>Assign Numbers</Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
