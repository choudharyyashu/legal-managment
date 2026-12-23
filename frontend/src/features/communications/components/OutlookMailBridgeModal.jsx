import React, { useState, useEffect } from 'react';
import { Mail, CheckCircle2, ArrowRight, FileText, Search, Sparkles, FolderPlus } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { communicationService } from '../../../services/communicationService';
import { integrationService } from '../../../services/integrationService';

export function OutlookMailBridgeModal({ isOpen, onClose, onFileEmail }) {
  const { addToast } = useToast();
  const [inboxEmails, setInboxEmails] = useState([]);
  const [loading, setLoading] = useState(false);
  const [queueError, setQueueError] = useState(null);
  const [syncingM365, setSyncingM365] = useState(false);
  const [m365Status, setM365Status] = useState({ hasCredentials: false, oauthConnected: false });

  const loadQueue = () => {
    setLoading(true);
    setQueueError(null);
    communicationService.getUnmatchedQueue()
      .then((items) => {
        const list = Array.isArray(items) ? items : (items?.data || []);
        const emails = list.filter((i) => !i.type || String(i.type).toLowerCase() === 'email').map((i) => ({
          id: i.id,
          sender: i.senderEmail || i.contactNumber || 'Unknown Sender',
          senderName: i.senderName || 'External Sender',
          subject: i.subject,
          preview: i.preview,
          received: i.receivedAt ? new Date(i.receivedAt).toLocaleString() : 'Recently',
          suggestedClientId: i.suggestedClientId || null,
          suggestedMatterId: i.suggestedMatterId || null,
          suggestedMatter: i.suggestedMatterLabel || 'Unassigned Matter',
          matchConfidence: i.suggestedMatterId ? 95 : 60,
          hasAttachments: false,
          filed: i.matchingStatus === 'Matched',
        }));
        setInboxEmails(emails);
      })
      .catch((err) => {
        setQueueError(
          err?.response?.data?.error?.message || err?.message || 'Unable to load unmatched Outlook queue.'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isOpen) return;

    integrationService.getStatuses()
      .then((list) => {
        const item = (list || []).find((i) => i.id === 'm365');
        setM365Status({
          hasCredentials: Boolean(item?.hasCredentials),
          oauthConnected: Boolean(item?.oauthConnected),
        });
      })
      .catch(() => setM365Status({ hasCredentials: false, oauthConnected: false }));

    loadQueue();
  }, [isOpen]);

  const handleSyncM365 = async () => {
    setSyncingM365(true);
    try {
      const res = await integrationService.syncM365Emails({ top: 20 });
      addToast(`Outlook sync complete: ${res?.imported ?? 0} imported, ${res?.matched ?? 0} matched.`, 'success');
      loadQueue();
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Outlook sync failed.', 'error');
    } finally {
      setSyncingM365(false);
    }
  };

  const handleFileToMatter = async (email) => {
    try {
      await communicationService.matchCommunication(email.id, {
        clientId: email.suggestedClientId || undefined,
        matterId: email.suggestedMatterId || undefined,
        matchingStatus: email.suggestedMatterId ? 'Matched' : 'Reviewed',
        createFiledEntry: Boolean(email.suggestedMatterId),
      });
      setInboxEmails((prev) => prev.map((e) => (e.id === email.id ? { ...e, filed: true } : e)));
      if (onFileEmail) onFileEmail(email);
      addToast(`Email "${email.subject}" persisted to matter queue.`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to match email in backend.', 'error');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Microsoft 365 / Outlook Mail Bridge"
      subtitle={
        m365Status.oauthConnected
          ? "Connected to firm Exchange tenant • Automatic Matter Auto-Matching"
          : m365Status.hasCredentials
          ? "Azure Credentials Saved • OAuth Authorization Pending"
          : "Inbound Client Communications Queue • Automatic Matter Triage & Matching"
      }
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className={`p-3 rounded-lg flex flex-wrap items-center justify-between gap-2 ${
          m365Status.oauthConnected
            ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border border-amber-200 text-amber-900'
        }`}>
          <div className="flex items-center gap-2">
            <Mail className={`w-4 h-4 shrink-0 ${m365Status.oauthConnected ? 'text-emerald-700' : 'text-amber-700'}`} />
            <span>
              {m365Status.oauthConnected ? (
                <><strong>Microsoft 365 Gateway Active:</strong> OAuth authorized. Live Outlook ingestion and matter matching are enabled.</>
              ) : m365Status.hasCredentials ? (
                <><strong>Microsoft 365 OAuth Pending:</strong> Azure app credentials are saved, but live Outlook sync remains inactive until an administrator completes OAuth sign-in in Settings &gt; Integrations.</>
              ) : (
                <><strong>Internal Unmatched Queue:</strong> Viewing pending client communications. Live Microsoft 365 Exchange ingestion requires Azure App Registration credentials and OAuth authorization.</>
              )}
            </span>
          </div>
          <span className={`font-mono text-[10px] px-2 py-0.5 rounded font-bold shrink-0 ml-2 ${
            m365Status.oauthConnected
              ? 'bg-emerald-200 text-emerald-900'
              : 'bg-amber-200 text-amber-900'
          }`}>
            {m365Status.oauthConnected
              ? 'OAUTH CONNECTED'
              : m365Status.hasCredentials
              ? 'OAUTH PENDING'
              : 'LOCAL QUEUE'}
          </span>
        </div>

        <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded-lg bg-white overflow-hidden">
          {queueError ? (
            <div className="p-4 bg-red-50 border border-red-200 text-red-800 flex items-center justify-between gap-3">
              <span>{queueError}</span>
              <Button size="sm" variant="outline" onClick={loadQueue}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="p-8 text-center text-[#667085]">Loading unmatched communications queue...</div>
          ) : inboxEmails.length === 0 ? (
            <div className="p-8 text-center text-[#667085]">
              <Mail className="w-8 h-8 text-[#D9D6CF] mx-auto mb-2 opacity-60" />
              <p className="font-semibold text-xs text-[#06244B]">No Unfiled Outlook Messages</p>
              <p className="text-[11px] text-[#667085] mt-0.5">All incoming client correspondence is fully reconciled and filed to matter files.</p>
            </div>
          ) : (
            inboxEmails.map(em => (
            <div key={em.id} className={`p-4 space-y-2 hover:bg-slate-50 transition-colors ${em.filed ? 'bg-slate-50 opacity-80' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[#06244B] text-xs">{em.senderName}</span>
                  <span className="text-[#667085] text-[11px] ml-2">&lt;{em.sender}&gt;</span>
                </div>
                <span className="text-[10px] text-[#667085]">{em.received}</span>
              </div>

              <div>
                <p className="font-bold text-xs text-[#06244B]">{em.subject}</p>
                <p className="text-[#667085] text-[11px] mt-0.5 leading-relaxed">{em.preview}</p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-[#667085] uppercase font-bold">Proposed Matter Match:</span>
                  <span className="text-[11px] font-semibold text-[#06244B] bg-[#F5F0E5] px-2 py-0.5 rounded border border-[#D9D6CF]">
                    {em.suggestedMatter}
                  </span>
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded text-[10px] font-bold">
                    {em.matchConfidence}% Match
                  </span>
                </div>

                {em.filed ? (
                  <span className="flex items-center gap-1 text-emerald-700 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4" /> Filed to Matter
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={FolderPlus}
                    onClick={() => handleFileToMatter(em)}
                  >
                    File to Matter &amp; Log Time
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
          {m365Status.oauthConnected && (
            <Button size="sm" variant="primary" onClick={handleSyncM365} disabled={syncingM365}>
              {syncingM365 ? 'Syncing Outlook...' : 'Sync Live Outlook Inbox'}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            Close Inbox Viewer
          </Button>
        </div>
      </div>
    </Modal>
  );
}

