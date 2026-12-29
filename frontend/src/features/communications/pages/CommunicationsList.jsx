import React, { useState, useEffect } from 'react';
import { Mail, Phone, MessageSquare, Plus, Smartphone, Inbox } from 'lucide-react';
import { useClients } from '../../../context/ClientContext';
import { useMatters } from '../../../context/MatterContext';
import { matterOfClient } from '../../../hooks/useCaseChoice';
import { useAuth } from '../../../hooks/useAuth';
import { usePermissions } from '../../../hooks/usePermissions';
import { useToast } from '../../../components/ui/Toast';
import { PageHeader } from '../../../components/shared/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { Button } from '../../../components/ui/Button';
import { SearchBar } from '../../../components/shared/SearchBar';
import { Tabs } from '../../../components/ui/Tabs';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { OutlookMailBridgeModal } from '../components/OutlookMailBridgeModal';
import { TextMessageThreadModal } from '../components/TextMessageThreadModal';
import { UnmatchedCommunicationsQueue, AppleSyncLimitationsPanel } from '../components/UnmatchedCommunicationsQueue';
import { communicationService } from '../../../services/communicationService';
import { integrationService } from '../../../services/integrationService';

export function CommunicationsList() {
  const { clients } = useClients();
  const { matters, activeMatter } = useMatters();
  const { currentUser } = useAuth();
  const { hasAnyPermission } = usePermissions();
  const canViewIntegrations = hasAnyPermission(['integrations:view', 'settings:view']);
  const { addToast } = useToast();

  const [communications, setCommunications] = useState([]);
  // null until read: an unknown status must not be shown as missing credentials.
  const [providerStatuses, setProviderStatuses] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('filed');
  const [unmatchedEmails, setUnmatchedEmails] = useState([]);
  const [unmatchedMessages, setUnmatchedMessages] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isOutlookOpen, setIsOutlookOpen] = useState(false);
  const [isSmsOpen, setIsSmsOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const [callPhone, setCallPhone] = useState('');
  const [callClientId, setCallClientId] = useState('');
  const [callMatterId, setCallMatterId] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [callSubmitting, setCallSubmitting] = useState(false);
  const [selectedComm, setSelectedComm] = useState(null);

  // A record is saved to the matter chosen here, so a client with matters must have one chosen.
  const isMatterMissing = (clientId, matterId) => !matterId && matters.some((m) => m.clientId === clientId);

  const chooseCallClient = (clientId) => {
    setCallClientId(clientId);
    setCallPhone(clients.find((c) => c.id === clientId)?.phone || '');
    setCallMatterId(matterOfClient(matters, clientId, activeMatter?.id));
  };

  const chooseCallMatter = (matterId) => {
    const matter = matters.find((m) => m.id === matterId);
    if (matter && matter.clientId !== callClientId) chooseCallClient(matter.clientId);
    setCallMatterId(matterId);
  };

  const openCallModal = () => {
    chooseCallClient(activeMatter?.clientId || '');
    setCallNotes('');
    setIsCallOpen(true);
  };

  const handleOutboundCall = async (e) => {
    e.preventDefault();
    if (!callPhone.trim()) {
      addToast('Please enter a recipient phone number.', 'error');
      return;
    }
    if (isMatterMissing(callClientId, callMatterId)) {
      addToast('Choose which of this client’s matters the call belongs to.', 'error');
      return;
    }
    setCallSubmitting(true);
    try {
      const callRes = await communicationService.initiateTwilioCall(callPhone.trim(), {
        clientId: callClientId || undefined,
        matterId: callMatterId || undefined,
        notes: callNotes.trim() || undefined,
        senderName: currentUser?.name || 'Firm Counsel',
        logCommunication: true,
      });
      refreshAllCommunications();
      addToast(`Outbound call initiated (${callRes?.callSid || 'queued'}) and logged to matter.`, 'success');
      setIsCallOpen(false);
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to initiate outbound call.', 'error');
    } finally {
      setCallSubmitting(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    communicationService.getCommunications()
      .then((res) => {
        if (isMounted) {
          const list = Array.isArray(res) ? res : (res?.data || []);
          setCommunications(list.map((c) => ({
            ...c,
            clientName: c.client?.name || c.clientName || 'Client',
            matterTitle: c.matter?.title || c.matterTitle || 'Matter',
            date: c.date ? new Date(c.date).toISOString().replace('T', ' ').substring(0, 16) : '',
          })));
        }
      })
      .catch((err) => {
        console.warn('Could not fetch communications from API:', err?.message);
        if (isMounted) setCommunications([]);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    communicationService.getUnmatchedQueue()
      .then((res) => {
        if (isMounted) {
          const items = Array.isArray(res) ? res : (res?.data || []);
          setUnmatchedEmails(items.filter((i) => i.type === 'email'));
          setUnmatchedMessages(items.filter((i) => i.type !== 'email'));
        }
      })
      .catch((err) => {
        console.warn('Could not fetch unmatched queue:', err?.message);
      });

    if (canViewIntegrations) {
      integrationService.getStatuses()
        .then((list) => {
          if (isMounted && Array.isArray(list)) setProviderStatuses(list);
        })
        .catch(() => {});
    }

    return () => { isMounted = false; };
  }, [canViewIntegrations]);

  const refreshAllCommunications = () => {
    communicationService.getCommunications().then((res) => {
      const list = Array.isArray(res) ? res : (res?.data || []);
      setCommunications(list.map((c) => ({
        ...c,
        clientName: c.client?.name || c.clientName || 'Client',
        matterTitle: c.matter?.title || c.matterTitle || 'Matter',
        date: c.date ? new Date(c.date).toISOString().replace('T', ' ').substring(0, 16) : '',
      })));
    }).catch(() => {});
    communicationService.getUnmatchedQueue().then((res) => {
      const items = Array.isArray(res) ? res : (res?.data || []);
      setUnmatchedEmails(items.filter((i) => i.type === 'email'));
      setUnmatchedMessages(items.filter((i) => i.type !== 'email'));
    }).catch(() => {});
  };

  const handleMatchEmailToClient = async (id, client) => {
    try {
      await communicationService.matchCommunication(id, { clientId: client.id, matchingStatus: 'Reviewed' });
      setUnmatchedEmails((prev) =>
        prev.map((e) => (e.id === id ? { ...e, matchedClientName: client.name, matchingStatus: e.matchedMatterLabel ? 'Matched' : 'Reviewed' } : e))
      );
      addToast(`Email matched to client "${client.name}".`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to persist client match.', 'error');
    }
  };

  const handleMatchEmailToMatter = async (id, matter, alsoFile) => {
    try {
      await communicationService.matchCommunication(id, {
        clientId: matter.clientId,
        matterId: matter.id,
        matchingStatus: 'Matched',
        createFiledEntry: Boolean(alsoFile),
      });
      refreshAllCommunications();
      addToast(`Email matched to matter "${matter.matterNumber}"${alsoFile ? ' and filed to log' : ''}.`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to persist matter match.', 'error');
    }
  };

  const handleMarkEmailReviewed = async (id) => {
    try {
      await communicationService.matchCommunication(id, { matchingStatus: 'Reviewed' });
      setUnmatchedEmails((prev) => prev.map((e) => (e.id === id ? { ...e, matchingStatus: 'Reviewed' } : e)));
      addToast('Unmatched email marked as Reviewed.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to update email review status.', 'error');
    }
  };

  const handleMatchMessageToClient = async (id, client) => {
    try {
      await communicationService.matchCommunication(id, { clientId: client.id, matchingStatus: 'Reviewed' });
      setUnmatchedMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, matchedClientName: client.name, matchingStatus: m.matchedMatterLabel ? 'Matched' : 'Reviewed' } : m))
      );
      addToast(`Message matched to client "${client.name}".`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to persist message match.', 'error');
    }
  };

  const handleMatchMessageToMatter = async (id, matter, alsoFile) => {
    try {
      await communicationService.matchCommunication(id, {
        clientId: matter.clientId,
        matterId: matter.id,
        matchingStatus: 'Matched',
        createFiledEntry: Boolean(alsoFile),
      });
      refreshAllCommunications();
      addToast(`Message matched to matter "${matter.matterNumber}"${alsoFile ? ' and filed to log' : ''}.`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to persist matter match.', 'error');
    }
  };

  const handleMarkMessageReviewed = async (id) => {
    try {
      await communicationService.matchCommunication(id, { matchingStatus: 'Reviewed' });
      setUnmatchedMessages((prev) => prev.map((m) => (m.id === id ? { ...m, matchingStatus: 'Reviewed' } : m)));
      addToast('Unmatched message marked as Reviewed.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to update message review status.', 'error');
    }
  };

  const isRowBillableEligible = (row) => {
    if (!row?.matterId) return false;
    const blockedStatuses = ['Delivery Failed', 'Failed', 'Cancelled', 'Canceled', 'Rejected', 'Archived', 'Pending', 'Queued'];
    if (blockedStatuses.includes(row.status)) return false;
    const isCall = row.type === 'Phone Call' || row.type === 'Voice Call' || row.type === 'Telephone Call';
    if (isCall && (!Number(row.durationMinutes) || Number(row.durationMinutes) <= 0)) {
      return false;
    }
    return true;
  };

  const handleRecordBilling = async (comm) => {
    if (!isRowBillableEligible(comm)) {
      addToast('This communication is not eligible for billing (failed/cancelled or zero-duration call).', 'error');
      return;
    }
    try {
      const isCall = comm.type === 'Phone Call' || comm.type === 'Voice Call' || comm.type === 'Telephone Call';
      const res = await communicationService.reviewAndRecordBilling(comm.id, {
        status: 'APPROVED',
        isBillable: true,
        billableDurationMinutes: isCall ? Number(comm.durationMinutes) : (comm.durationMinutes || 6),
      });
      if (res?.billingStatus === 'ALREADY_BILLED' || res?.isDuplicate) {
        addToast('Billing entry already recorded for this communication (duplicate prevented).', 'info');
      } else {
        const billedHours = res?.timeEntry?.hours ?? res?.billedUnits ?? 0.1;
        addToast(`Recorded ${billedHours} hr billable entry to Time Tracking!`, 'success');
      }
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to convert communication to billing entry.', 'error');
    }
  };

  // Compose State
  const [newSubject, setNewSubject] = useState('');
  const [newType, setNewType] = useState('Email');
  const [newDirection, setNewDirection] = useState('OUTBOUND');
  const [newClientId, setNewClientId] = useState('');
  const [newMatterId, setNewMatterId] = useState('');
  const [newRecipient, setNewRecipient] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const chooseNewClient = (clientId) => {
    const client = clients.find((c) => c.id === clientId);
    setNewClientId(clientId);
    setNewRecipient(client?.email || client?.name || '');
    setNewMatterId(matterOfClient(matters, clientId, activeMatter?.id));
  };

  const chooseNewMatter = (matterId) => {
    const matter = matters.find((m) => m.id === matterId);
    if (matter && matter.clientId !== newClientId) chooseNewClient(matter.clientId);
    setNewMatterId(matterId);
  };

  const openComposeModal = () => {
    chooseNewClient(activeMatter?.clientId || '');
    setIsComposeOpen(true);
  };

  const handleCompose = async (e) => {
    e.preventDefault();
    if (!newSubject.trim()) {
      addToast('Please provide a subject line.', 'error');
      return;
    }
    if (!newClientId || isMatterMissing(newClientId, newMatterId)) {
      addToast('Choose the client and matter this record belongs to.', 'error');
      return;
    }

    const effectiveClientId = newClientId;
    const effectiveMatterId = newMatterId || null;
    const client = clients.find((c) => c.id === effectiveClientId);
    const matter = matters.find((m) => m.id === effectiveMatterId);

    const effectiveRecipient = newRecipient.trim() || client?.email || client?.name || 'Client';

    try {
      setIsSubmitting(true);
      const created = await communicationService.createCommunication({
        type: newType || 'Email',
        subject: newSubject.trim(),
        sender: currentUser?.name || 'Firm Staff',
        recipient: effectiveRecipient,
        clientId: effectiveClientId,
        matterId: effectiveMatterId,
        summary: newMessage.trim(),
        direction: newDirection || 'OUTBOUND',
        status: 'Filed',
        date: new Date().toISOString(),
      });

      const formattedRecord = {
        ...created,
        id: created.id,
        type: created.type,
        subject: created.subject,
        sender: created.sender,
        recipient: created.recipient,
        clientName: created.client?.name || client?.name || 'Client',
        matterTitle: created.matter?.title || matter?.title || 'Matter',
        date: created.date
          ? new Date(created.date).toISOString().replace('T', ' ').substring(0, 16)
          : new Date().toISOString().replace('T', ' ').substring(0, 16),
        summary: created.summary,
      };

      setCommunications((prev) => [formattedRecord, ...prev]);
      addToast(`Communication record "${newSubject}" logged to case file.`, 'success');
      setIsComposeOpen(false);
      setNewSubject('');
      setNewRecipient('');
      setNewMessage('');
      setNewDirection('OUTBOUND');
    } catch (err) {
      console.error('Failed to log communication:', err);
      addToast(err?.message || 'Failed to save communication record.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns = [
    {
      key: 'subject',
      label: 'Subject & Type',
      sortable: true,
      render: (val, row) => (
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded bg-[#F5F0E5] text-[#06244B]">
            {row.type === 'Email' ? (
              <Mail className="w-4 h-4 text-[#A4432B]" />
            ) : row.type === 'Mobile Message' ? (
              <MessageSquare className="w-4 h-4 text-[#06244B]" />
            ) : (
              <Phone className="w-4 h-4 text-[#06244B]" />
            )}
          </div>
          <div>
            <span
              onClick={() => setSelectedComm(row)}
              className="font-serif font-bold text-[#06244B] hover:text-[#A4432B] block cursor-pointer text-sm"
            >
              {val}
            </span>
            <span className="text-[11px] text-[#667085]">{row.type} • {row.date}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'clientName',
      label: 'Client & Matter',
      render: (val, row) => (
        <div>
          <span className="font-semibold text-xs text-[#06244B] block">{val}</span>
          <span className="text-[11px] text-[#667085] block max-w-xs truncate">{row.matterTitle}</span>
        </div>
      ),
    },
    {
      key: 'sender',
      label: 'Sender & Recipient',
      render: (val, row) => (
        <div className="text-xs">
          <p className="font-medium text-[#202A35]">From: {val}</p>
          <p className="text-[#667085] text-[11px]">To: {row.recipient}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (val, row) => (
        <div className="flex items-center justify-end gap-1.5">
          {isRowBillableEligible(row) ? (
            <Button size="sm" variant="primary" onClick={() => handleRecordBilling(row)}>
              Bill ({row.durationMinutes ? `${(Math.ceil(row.durationMinutes / 6) * 0.1).toFixed(2)}h` : '0.10h'})
            </Button>
          ) : (
            <span className="text-[11px] font-medium text-[#667085] px-2">
              {['Delivery Failed', 'Failed', 'Cancelled', 'Canceled'].includes(row.status) ? 'Non-Billable' : ''}
            </span>
          )}
          <Button size="sm" variant="outline" onClick={() => setSelectedComm(row)}>
            Read Log
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <AppleSyncLimitationsPanel providerStatuses={providerStatuses} />
      <PageHeader
        title="Client Communications &amp; Notices"
        subtitle="Chronological record of emails, phone conferences, and formal notices linked to active matters."
        breadcrumbs={[{ label: 'Clients & Matters', to: '/clients' }, { label: 'Communications' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Mail}
              onClick={() => setIsOutlookOpen(true)}
            >
              Outlook Inbox Bridge
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={Smartphone}
              onClick={() => setIsSmsOpen(true)}
            >
              Client SMS Thread
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={Phone}
              onClick={openCallModal}
            >
              Outbound Call
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={openComposeModal}
            >
              Log Communication
            </Button>
          </div>
        }
      />

      {/* Communications Section Tabs */}
      <Tabs
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'filed', label: 'Filed Communications', icon: Inbox, count: communications.length },
          {
            id: 'unmatchedEmails',
            label: 'Unmatched Email Queue',
            icon: Mail,
            count: unmatchedEmails.filter((e) => e.matchingStatus === 'Unmatched').length,
          },
          {
            id: 'unmatchedMessages',
            label: 'Unmatched Message Queue',
            icon: MessageSquare,
            count: unmatchedMessages.filter((m) => m.matchingStatus === 'Unmatched').length,
          },
        ]}
      />

      {activeTab === 'filed' && (
        <div className="space-y-4">
          <div className="max-w-md">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search communications, subjects, or recipients..."
            />
          </div>

          <DataTable
            columns={columns}
            data={communications.filter(c => c.subject.toLowerCase().includes(searchQuery.toLowerCase()) || c.clientName.toLowerCase().includes(searchQuery.toLowerCase()))}
            pageSize={8}
          />
        </div>
      )}

      {activeTab === 'unmatchedEmails' && (
        <UnmatchedCommunicationsQueue
          mode="email"
          items={unmatchedEmails}
          clients={clients}
          matters={matters}
          onMatchToClient={handleMatchEmailToClient}
          onMatchToMatter={handleMatchEmailToMatter}
          onMarkReviewed={handleMarkEmailReviewed}
        />
      )}

      {activeTab === 'unmatchedMessages' && (
        <UnmatchedCommunicationsQueue
          mode="message"
          items={unmatchedMessages}
          clients={clients}
          matters={matters}
          onMatchToClient={handleMatchMessageToClient}
          onMatchToMatter={handleMatchMessageToMatter}
          onMarkReviewed={handleMarkMessageReviewed}
        />
      )}

      {/* Compose / Log Modal */}
      <Modal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        title="Log Client Correspondence"
        subtitle="Record formal emails, telephone meetings, or court notices."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCompose} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Select
                label="Communication Channel"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                options={[
                  { value: 'Email', label: 'Email' },
                  { value: 'Phone', label: 'Telephone Call' },
                  { value: 'SMS', label: 'Text Message (SMS)' },
                  { value: 'Voicemail', label: 'Voicemail' },
                  { value: 'Letter', label: 'Written Notice / Letter' },
                  { value: 'In-Person', label: 'In-Person Conference' },
                  { value: 'Portal', label: 'Client Portal' },
                ]}
              />
            </div>
            <div>
              <Select
                label="Direction"
                value={newDirection}
                onChange={(e) => setNewDirection(e.target.value)}
                options={[
                  { value: 'OUTBOUND', label: 'Outgoing (Outbound)' },
                  { value: 'INBOUND', label: 'Incoming (Inbound)' },
                ]}
              />
            </div>
            <div>
              <Input
                label="Recipient Name / Email"
                value={newRecipient}
                onChange={(e) => setNewRecipient(e.target.value)}
                placeholder="client@domain.com"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Select
                label="Client"
                value={newClientId}
                onChange={(e) => chooseNewClient(e.target.value)}
                options={clients.map(c => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div>
              <Select
                label="Matter"
                value={newMatterId}
                onChange={(e) => chooseNewMatter(e.target.value)}
                options={matters.map(m => ({ value: m.id, label: `${m.matterNumber} - ${m.title}` }))}
              />
            </div>
          </div>

          <div>
            <Input
              label="Subject Line"
              required
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="e.g. Deposition Preparation & Documents Required"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Message Content / Conference Notes
            </label>
            <textarea
              rows={4}
              required
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder="Enter message details or meeting transcript..."
              className="w-full text-sm p-3 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" onClick={() => setIsComposeOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save Communication Record'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Details Modal */}
      <Modal
        isOpen={Boolean(selectedComm)}
        onClose={() => setSelectedComm(null)}
        title={selectedComm?.subject || 'Communication Detail'}
        subtitle={`${selectedComm?.type} • ${selectedComm?.date}`}
        maxWidth="max-w-lg"
      >
        {selectedComm && (
          <div className="space-y-4 text-xs text-[#202A35]">
            <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] space-y-1">
              <p><strong>From:</strong> {selectedComm.sender}</p>
              <p><strong>To:</strong> {selectedComm.recipient}</p>
              <p><strong>Matter:</strong> {selectedComm.matterTitle}</p>
              <p><strong>Client:</strong> {selectedComm.clientName}</p>
            </div>

            <div className="p-4 bg-white border border-[#D9D6CF] rounded leading-relaxed text-sm">
              {selectedComm.summary}
            </div>

            <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" onClick={() => setSelectedComm(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Microsoft 365 Outlook Mail Bridge Modal */}
      <OutlookMailBridgeModal
        isOpen={isOutlookOpen}
        onClose={() => setIsOutlookOpen(false)}
        onFileEmail={(email) => {
          const newRec = {
            id: `COMM-${communications.length + 101}`,
            type: 'Email',
            subject: email.subject,
            sender: email.sender,
            recipient: 'Assigned Counsel',
            clientName: 'Client Contact',
            matterTitle: email.suggestedMatter,
            date: new Date().toISOString().replace('T', ' ').substring(0, 16),
            summary: email.preview
          };
          setCommunications(prev => [newRec, ...prev]);
        }}
      />

      {/* Firm VoIP SMS Thread Modal */}
      <TextMessageThreadModal
        isOpen={isSmsOpen}
        onClose={() => setIsSmsOpen(false)}
        matterId={activeMatter?.id}
        matterTitle={activeMatter?.title || 'None chosen'}
      />

      {/* Outbound Twilio Voice Call Modal */}
      <Modal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        title="Initiate Outbound Firm Call"
        subtitle="Dial via firm Twilio voice line and log the call to the assigned matter."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleOutboundCall} className="space-y-4">
          <Select
            label="Client"
            value={callClientId}
            onChange={(e) => chooseCallClient(e.target.value)}
            options={clients.map((c) => ({ value: c.id, label: `${c.clientNumber || ''} - ${c.name}` }))}
          />
          <Select
            label="Matter Assignment"
            value={callMatterId}
            onChange={(e) => chooseCallMatter(e.target.value)}
            options={matters.map((m) => ({ value: m.id, label: `${m.matterNumber || ''} - ${m.title}` }))}
          />
          <Input
            label="Recipient Phone Number (E.164)"
            required
            placeholder="+18015550144"
            value={callPhone}
            onChange={(e) => setCallPhone(e.target.value)}
          />
          <div>
            <label className="block text-xs font-semibold text-[#202A35] mb-1">Call Purpose / Notes</label>
            <textarea
              rows={3}
              value={callNotes}
              onChange={(e) => setCallNotes(e.target.value)}
              placeholder="Client conference regarding case status..."
              className="w-full border border-[#D9D6CF] rounded p-2 text-xs text-[#202A35] focus:outline-none focus:border-[#06244B]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button type="button" size="sm" variant="outline" onClick={() => setIsCallOpen(false)} disabled={callSubmitting}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" icon={Phone} disabled={callSubmitting}>
              {callSubmitting ? 'Dialing...' : 'Place Call & Log'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

