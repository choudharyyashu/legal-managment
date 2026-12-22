import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { clientService } from '../../../services/clientService';
import { useClients } from '../../../context/ClientContext';
import { useToast } from '../../../components/ui/Toast';
import { Link2, Search, AlertTriangle, CheckCircle2, UserCheck, Briefcase } from 'lucide-react';

export function LinkExistingConversionModal({ isOpen, onClose, intake, onLinked }) {
  const { linkIntakeConversion } = useClients();
  const { addToast } = useToast();

  const [clientSearch, setClientSearch] = useState('');
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClient, setSelectedClient] = useState(null);

  const [matters, setMatters] = useState([]);
  const [loadingMatters, setLoadingMatters] = useState(false);
  const [selectedMatterId, setSelectedMatterId] = useState('');

  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const loadClients = useCallback(async (searchTerm = '') => {
    setLoadingClients(true);
    setErrorMessage('');
    try {
      const res = await clientService.getClients({ search: searchTerm.trim(), limit: 50 });
      const list = Array.isArray(res?.clients) ? res.clients : [];
      setClients(list);
      return list;
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load clients from backend.');
      return [];
    } finally {
      setLoadingClients(false);
    }
  }, []);

  const loadMattersForClient = useCallback(async (clientId) => {
    if (!clientId) {
      setMatters([]);
      return;
    }
    setLoadingMatters(true);
    setErrorMessage('');
    try {
      const list = await clientService.getClientMatters(clientId);
      const scoped = (Array.isArray(list) ? list : []).filter((m) => !m.clientId || m.clientId === clientId);
      setMatters(scoped);
    } catch (err) {
      setMatters([]);
      setErrorMessage(err?.message || 'Unable to load matters for the selected client.');
    } finally {
      setLoadingMatters(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !intake) return;
    setConfirmed(false);
    setErrorMessage('');
    setSelectedMatterId('');
    setMatters([]);
    setClientSearch('');

    loadClients('').then((list) => {
      if (intake.convertedClientId) {
        const preselected = list.find((c) => c.id === intake.convertedClientId) || {
          id: intake.convertedClientId,
          clientNumber: intake.convertedClientNumber || 'Linked Client',
          name: intake.prospectiveClient || 'Existing Client',
        };
        setSelectedClient(preselected);
        loadMattersForClient(preselected.id);
      } else {
        setSelectedClient(null);
      }
    });
  }, [isOpen, intake, loadClients, loadMattersForClient]);

  if (!intake) return null;

  const isAlreadyLinked = Boolean(intake.convertedClientId && intake.convertedMatterId);

  const handleSelectClient = (client) => {
    if (intake.convertedClientId && intake.convertedClientId !== client.id) return;
    setSelectedClient(client);
    setSelectedMatterId('');
    setConfirmed(false);
    setErrorMessage('');
    loadMattersForClient(client.id);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || isAlreadyLinked || !selectedClient?.id || !confirmed) return;

    setSubmitting(true);
    setErrorMessage('');
    try {
      const payload = {
        clientId: selectedClient.id,
        ...(selectedMatterId ? { matterId: selectedMatterId } : {}),
      };
      const updated = await linkIntakeConversion(intake.id, payload);
      addToast(
        `Intake ${intake.intakeNumber} linked to ${selectedClient.clientNumber || selectedClient.name}.`,
        'success'
      );
      if (onLinked) onLinked(updated);
      onClose();
    } catch (err) {
      const msg =
        err?.status === 403
          ? 'You do not have permission to link intakes to existing clients and matters.'
          : err?.message || 'Failed to link intake to selected client and matter.';
      setErrorMessage(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedMatter = matters.find((m) => m.id === selectedMatterId) || null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Link Existing Client & Matter — ${intake.intakeNumber}`}
      subtitle={`Associate cleared intake for ${intake.prospectiveClient} with an existing client and matter without creating duplicates.`}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {isAlreadyLinked && (
          <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 flex-shrink-0" />
            <span>
              <strong>Already Linked:</strong> This intake is already linked to Client{' '}
              <strong>{intake.convertedClientNumber}</strong> and Matter{' '}
              <strong>{intake.convertedMatterNumber}</strong>.
            </span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded border border-red-200 bg-red-50 text-red-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Step 1: Select Existing Client */}
        <div className="space-y-2">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[#06244B]">
            1. Select Existing Client
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={clientSearch}
                disabled={Boolean(intake.convertedClientId) || submitting}
                onChange={(e) => setClientSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    loadClients(clientSearch);
                  }
                }}
                placeholder="Search by client number (e.g. CLI-1001) or name..."
                className="w-full pl-8 pr-3 py-1.5 rounded border border-[#D9D6CF] text-xs bg-white focus:outline-none focus:border-[#06244B]"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loadingClients || Boolean(intake.convertedClientId) || submitting}
              onClick={() => loadClients(clientSearch)}
            >
              {loadingClients ? 'Searching...' : 'Search'}
            </Button>
          </div>

          <div className="max-h-40 overflow-y-auto border border-[#D9D6CF] rounded divide-y divide-slate-100 bg-white">
            {loadingClients ? (
              <div className="p-3 text-center text-[#667085]">Loading clients...</div>
            ) : clients.length === 0 ? (
              <div className="p-3 text-center text-[#667085]">No matching clients found.</div>
            ) : (
              clients.map((c) => {
                const isSelected = selectedClient?.id === c.id;
                const lockedOut = Boolean(intake.convertedClientId && intake.convertedClientId !== c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={lockedOut || submitting}
                    onClick={() => handleSelectClient(c)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-[#06244B]/10 border-l-4 border-[#06244B]'
                        : lockedOut
                        ? 'opacity-40 cursor-not-allowed'
                        : 'hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-[#06244B]">
                        {c.clientNumber} — {c.name}
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        {c.clientType || 'Client'} {c.email ? `• ${c.email}` : ''}
                      </div>
                    </div>
                    {isSelected && <UserCheck className="w-4 h-4 text-[#06244B] flex-shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Step 2: Select Existing Matter belonging to Selected Client */}
        {selectedClient && (
          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#06244B]">
              2. Select Matter for {selectedClient.clientNumber} ({selectedClient.name})
            </label>
            {loadingMatters ? (
              <div className="p-3 rounded border border-[#D9D6CF] text-center text-[#667085]">
                Loading client matters...
              </div>
            ) : matters.length === 0 ? (
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-amber-900">
                No existing matters found for this client. Please create a matter on the client profile first or use
                &ldquo;Convert to Client &amp; Open Matter&rdquo;.
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto border border-[#D9D6CF] rounded divide-y divide-slate-100 bg-white">
                {matters.map((m) => {
                  const isSelected = selectedMatterId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setSelectedMatterId(m.id);
                        setConfirmed(false);
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                        isSelected ? 'bg-emerald-50 border-l-4 border-emerald-600' : 'hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-[#06244B]">
                          {m.matterNumber} — {m.title}
                        </div>
                        <div className="text-[11px] text-[#667085]">
                          Status: {m.status} {m.practiceAreaName ? `• ${m.practiceAreaName}` : ''}
                        </div>
                      </div>
                      {isSelected && <Briefcase className="w-4 h-4 text-emerald-700 flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Explicit Confirmation */}
        {selectedClient && !isAlreadyLinked && (
          <label className="flex items-start gap-2 p-3 rounded border border-[#D9D6CF] bg-[#FAF7F2] cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={submitting}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-[11px] text-[#202A35]">
              Confirm linking Intake <strong>{intake.intakeNumber}</strong> to existing Client{' '}
              <strong>
                {selectedClient.clientNumber} ({selectedClient.name})
              </strong>
              {selectedMatter ? (
                <>
                  {' '}and Matter{' '}
                  <strong>
                    {selectedMatter.matterNumber} ({selectedMatter.title})
                  </strong>
                </>
              ) : (
                ' (Client-only link — create a new matter later)'
              )}
              .
            </span>
          </label>
        )}

        <div className="pt-3 border-t border-[#D9D6CF] flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            variant="primary"
            icon={Link2}
            disabled={isAlreadyLinked || submitting || !selectedClient?.id || !confirmed}
          >
            {submitting ? 'Linking...' : 'Confirm Link'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
