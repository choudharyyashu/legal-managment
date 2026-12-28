import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Download,
  Printer,
  Users,
  FileText,
  Lock,
  Tag,
  Hash,
  Eye
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { LitigationNavigationHeader } from '../components/LitigationNavigationHeader';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { litigationService } from '../../../services/litigationService';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { courtFacts } from '../courtFacts';
import { BatesModal } from '../components/BatesModal';
import { DepositionsPanel } from '../components/DepositionsPanel';
import { RecordPanel } from '../../../components/shared/RecordPanel';
import { SUBPOENAS, WRITTEN_DISCOVERY, isSubpoena, isWrittenDiscovery } from '../../../data/practiceRecords';
import { localDay } from '../../../utils/formatDate';

export function DiscoveryManagement() {
  const { matters } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || [])
      .filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-civ') || m.practiceAreaName?.toLowerCase().includes('litigation') || m.isLitigationContested)
      .map((m) => ({
        id: m.id,
        caseNumber: m.matterNumber,
        matterNumber: m.matterNumber,
        caseTitle: m.title,
        courtName: courtFacts(m).courtName || '',
        judge: courtFacts(m).judge || '',
        trialDate: courtFacts(m).nextDate || '',
        tier: courtFacts(m).courtName ? 'District Court' : 'Pre-Trial',
        leadAttorney: m.responsibleAttorneyName || '',
        status: m.status || 'Active',
      }));
  }, [matters]);
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(cases);
  const activeCase = cases.find((c) => c.id === selectedCaseId) || cases[0] || null;
  const setActiveCase = (next) => setSelectedCaseId(typeof next === 'function' ? (next(activeCase)?.id || '') : (next?.id || ''));
  const [dbDiscovery, setDbDiscovery] = useState([]);
  const [activeTab, setActiveTab] = useState('written'); // 'written', 'privilege', 'subpoenas', 'depositions'
  const [isPrivilegeModalOpen, setIsPrivilegeModalOpen] = useState(false);
  const [isBatesModalOpen, setIsBatesModalOpen] = useState(false);
  const [depositionCount, setDepositionCount] = useState(null); // known once the tab was opened
  const { addToast } = useToast();

  const loadDiscovery = React.useCallback(async (matterId) => {
    if (!matterId) {
      setDbDiscovery([]);
      return;
    }
    try {
      const rows = await litigationService.getDiscovery(matterId);
      setDbDiscovery(Array.isArray(rows) ? rows : []);
    } catch {
      setDbDiscovery([]);
    }
  }, []);

  useEffect(() => {
    setDepositionCount(null);
    loadDiscovery(activeCase?.id);
  }, [activeCase?.id, loadDiscovery]);

  const privilegeLog = React.useMemo(
    () => dbDiscovery.filter((d) => d.category === 'Privilege Log').map((d) => ({
      id: d.id,
      batesNum: d.notes?.split(' - ')[0] || d.id.slice(0, 8),
      docDate: d.dueDate ? String(d.dueDate).split('T')[0] : '—',
      author: d.propoundingParty || '—',
      recipients: d.respondingParty || '—',
      subject: d.title,
      privilegeBasis: d.notes || 'Attorney-Client / Work Product',
      redactionType: d.status || 'Logged',
    })),
    [dbDiscovery]
  );

  // New Privilege Log entry state
  const [privBates, setPrivBates] = useState('PRIV-0001');
  const [privDate, setPrivDate] = useState(localDay());
  const [privAuthor, setPrivAuthor] = useState('');
  const [privRecipients, setPrivRecipients] = useState('');
  const [privSubject, setPrivSubject] = useState('');
  const [privBasis, setPrivBasis] = useState('Attorney-Client Communication (Utah R. Evid. 504)');
  const [privRedaction, setPrivRedaction] = useState('Withheld in Entirety');

  const handleAddPrivilegeEntry = async (e) => {
    e.preventDefault();
    if (!activeCase?.id) {
      addToast('Select a litigation matter first.', 'error');
      return;
    }
    try {
      await litigationService.createDiscovery(activeCase.id, {
        title: privSubject,
        category: 'Privilege Log',
        propoundingParty: privAuthor || undefined,
        respondingParty: privRecipients || undefined,
        dueDate: privDate || undefined,
        status: privRedaction,
        notes: `${privBates} - ${privBasis} (${privRedaction})`,
      });
      await loadDiscovery(activeCase.id);
      addToast(`Document ${privBates} saved to Utah RPC 1.6 Privilege Log.`, 'success');
      setIsPrivilegeModalOpen(false);
    } catch (err) {
      addToast(err?.message || 'Failed to save privilege log entry.', 'error');
    }
  };

  const handleDeleteDiscoveryItem = async (itemId) => {
    if (!activeCase?.id || !itemId) return;
    if (!window.confirm('Delete this discovery / privilege entry?')) return;
    try {
      await litigationService.deleteDiscovery(activeCase.id, itemId);
      await loadDiscovery(activeCase.id);
      addToast('Entry deleted from discovery register.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to delete discovery item.', 'error');
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6">
        <LitigationNavigationHeader activeCase={null} cases={cases} onSelectCase={setActiveCase} />
        <div className="bg-white rounded-xl border border-[#D9D6CF] p-8 text-center text-sm text-[#667085]">
          No Civil Litigation or contested matters found in database.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <LitigationNavigationHeader
        activeCase={activeCase}
        cases={cases}
        onSelectCase={setActiveCase}
      />

      <PageHeader
        title="Discovery Management &amp; Privilege Log Suite"
        subtitle="Request-by-request Interrogatories/RFPs, Bates numbering, Utah RPC 1.6 Privilege Logs, and Subpoenas (Section 6)."
        breadcrumbs={[
          { label: 'Litigation Workspace', to: '/litigation/dashboard' },
          { label: 'Discovery Suite' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Hash}
              onClick={() => setIsBatesModalOpen(true)}
            >
              Bates Numbers
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Lock}
              onClick={() => setIsPrivilegeModalOpen(true)}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Add to Privilege Log
            </Button>
          </div>
        }
      />

      {/* Discovery Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-[#D9D6CF] pb-2 text-xs">
        {[
          { id: 'written', label: '1. Written Discovery (URCP 33/34)', count: dbDiscovery.filter(isWrittenDiscovery).length },
          { id: 'privilege', label: '2. Utah RPC 1.6 Privilege Log', count: privilegeLog.length },
          { id: 'subpoenas', label: '3. Subpoenas (URCP 45)', count: dbDiscovery.filter(isSubpoena).length },
          { id: 'depositions', label: '4. Depositions', count: depositionCount },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
              activeTab === tab.id
                ? 'bg-[#06244B] text-white shadow-sm'
                : 'bg-white border border-[#D9D6CF] text-[#667085] hover:bg-slate-50'
            }`}
          >
            {tab.label}{tab.count === null ? '' : ` (${tab.count})`}
          </button>
        ))}
      </div>

      {/* Tab 1: Written Discovery */}
      {activeTab === 'written' && (
        <RecordPanel
          path={`/litigation/matter/${activeCase.id}/discovery`}
          title="Written Discovery Sets"
          description="Interrogatories, requests for production and requests for admission, served and received."
          fields={WRITTEN_DISCOVERY.fields}
          columns={WRITTEN_DISCOVERY.columns}
          addLabel="Add Discovery Set"
          emptyText="No written discovery has been recorded for this matter."
          select={isWrittenDiscovery}
          onChanged={() => loadDiscovery(activeCase.id)}
        />
      )}

      {/* Tab 2: Privilege Log */}
      {activeTab === 'privilege' && (
        <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden space-y-4">
          <div className="p-4 bg-[#06244B] text-white flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-amber-300" />
                <h3 className="font-serif font-bold text-sm text-white">
                  Utah RPC 1.6 &amp; URCP 26(b)(8) Statutory Privilege Log
                </h3>
              </div>
              <p className="text-xs text-slate-300">
                Formal legal descriptions of withheld materials in compliance with court disclosure rules.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                icon={Printer}
                onClick={() => window.print()}
                className="text-white border-white/30 hover:bg-white/10"
              >
                Print Log
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={Download}
                onClick={() => {
                  const rows = privilegeLog.map((r) => [
                    r.batesNum || '',
                    r.docDate || '',
                    r.author || '',
                    r.recipients || '',
                    r.subject || '',
                    r.privilegeBasis || '',
                    r.redactionType || '',
                  ]);
                  const header = ['Bates #', 'Date', 'Author', 'Recipients', 'Subject', 'Privilege Basis', 'Redaction'];
                  const csv = [header, ...rows]
                    .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
                    .join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `Privilege_Log_${activeCase?.matterNumber || 'Matter'}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                  addToast('Privilege Log CSV downloaded.', 'success');
                }}
                className="bg-[#A4432B] hover:bg-[#8B3824]"
              >
                Export Log
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto p-4 pt-0">
            <table className="w-full text-xs text-left divide-y divide-[#D9D6CF]">
              <thead className="bg-[#F5F0E5] text-[#06244B] font-bold text-[11px]">
                <tr>
                  <th className="p-3">Bates ID</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Author(s)</th>
                  <th className="p-3">Recipient(s)</th>
                  <th className="p-3">Subject Matter Description</th>
                  <th className="p-3">Privilege Ground Claimed</th>
                  <th className="p-3">Redaction Type</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
                {privilegeLog.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-[#667085]">No privilege log entries recorded for this matter yet.</td>
                  </tr>
                ) : privilegeLog.map((p) => (
                  <tr key={p.id || p.batesNum} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-[#A4432B]">{p.batesNum}</td>
                    <td className="p-3 font-mono">{p.docDate}</td>
                    <td className="p-3 font-medium">{p.author}</td>
                    <td className="p-3">{p.recipients}</td>
                    <td className="p-3 text-slate-700 leading-relaxed max-w-xs">{p.subject}</td>
                    <td className="p-3 font-serif text-[11px] text-[#06244B]">{p.privilegeBasis}</td>
                    <td className="p-3">
                      <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        {p.redactionType}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <button type="button" onClick={() => handleDeleteDiscoveryItem(p.id)} className="text-xs font-semibold text-rose-700 hover:underline">
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Subpoenas */}
      {activeTab === 'subpoenas' && (
        <RecordPanel
          path={`/litigation/matter/${activeCase.id}/discovery`}
          title="Subpoenas"
          description="Subpoenas to people and companies that are not parties to the case."
          fields={SUBPOENAS.fields}
          columns={SUBPOENAS.columns}
          addLabel="Add Subpoena"
          emptyText="No subpoenas have been recorded for this matter."
          select={isSubpoena}
          onChanged={() => loadDiscovery(activeCase.id)}
        />
      )}

      {/* Tab 4: Depositions */}
      {activeTab === 'depositions' && <DepositionsPanel matterId={activeCase.id} onCount={setDepositionCount} />}

      <BatesModal isOpen={isBatesModalOpen} onClose={() => setIsBatesModalOpen(false)} matterId={activeCase.id} caseNumber={activeCase.caseNumber} />

      {/* Add Privilege Log Modal */}
      {isPrivilegeModalOpen && (
        <Modal
          isOpen={isPrivilegeModalOpen}
          onClose={() => setIsPrivilegeModalOpen(false)}
          title="Add Document to Utah RPC 1.6 Privilege Log"
          subtitle="Record legally protected communications withheld from production"
          maxWidth="max-w-xl"
        >
          <form onSubmit={handleAddPrivilegeEntry} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                label="Bates Identifier *"
                value={privBates}
                onChange={(e) => setPrivBates(e.target.value)}
                required
              />
              <Input
                label="Document Creation Date *"
                type="date"
                value={privDate}
                onChange={(e) => setPrivDate(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                label="Author / Drafter *"
                value={privAuthor}
                onChange={(e) => setPrivAuthor(e.target.value)}
                required
              />
              <Input
                label="Recipient(s) *"
                value={privRecipients}
                onChange={(e) => setPrivRecipients(e.target.value)}
                required
              />
            </div>
            <div>
              <Input
                label="Subject Matter / Description (Without Revealing Privileged Text)"
                value={privSubject}
                onChange={(e) => setPrivSubject(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                  Privilege Ground Claimed
                </label>
                <select
                  value={privBasis}
                  onChange={(e) => setPrivBasis(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                >
                  <option value="Attorney-Client Communication (Utah R. Evid. 504)">Attorney-Client Communication (Utah R. Evid. 504)</option>
                  <option value="Work Product Doctrine (URCP 26(b)(5))">Work Product Doctrine (URCP 26(b)(5))</option>
                  <option value="Proprietary Trade Secret (Utah Code § 13-24-6)">Proprietary Trade Secret (Utah Code § 13-24-6)</option>
                  <option value="Joint Defense / Common Interest Privilege">Joint Defense / Common Interest Privilege</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                  Redaction Treatment
                </label>
                <select
                  value={privRedaction}
                  onChange={(e) => setPrivRedaction(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                >
                  <option value="Withheld in Entirety">Withheld in Entirety</option>
                  <option value="Redacted Paragraphs / Redaction Box">Redacted Paragraphs / Redaction Box</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsPrivilegeModalOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#A4432B] hover:bg-[#8B3824]">
                Log Privileged Entry
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

