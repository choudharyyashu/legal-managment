import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Shield,
  Lock,
  FileText,
  Calendar,
  MessageSquare,
  Briefcase,
  Upload,
  Send,
  CreditCard,
  ExternalLink
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useClients } from '../../../context/ClientContext';
import { useMatters } from '../../../context/MatterContext';
import { useToast } from '../../../components/ui/Toast';
import { usePermissions } from '../../../hooks/usePermissions';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Tabs } from '../../../components/ui/Tabs';
import { Button } from '../../../components/ui/Button';
import { StatusBadge } from '../../../components/shared/StatusBadge';
import { formatDate } from '../../../utils/formatDate';
import { formatCurrency } from '../../../utils/formatCurrency';
import { documentService } from '../../../services/documentService';
import { communicationService } from '../../../services/communicationService';
import { billingService } from '../../../services/billingService';
import { calendarService } from '../../../services/calendarService';

export function ClientPortalPreview() {
  const { clients } = useClients();
  const { matters } = useMatters();
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const fileInputRef = useRef(null);

  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.id || '');
  const [portalTab, setPortalTab] = useState('matters');
  const [loadingPortal, setLoadingPortal] = useState(false);

  useEffect(() => {
    if (clients.length > 0 && !selectedClientId) {
      setSelectedClientId(clients[0].id);
    }
  }, [clients, selectedClientId]);

  const selectedClient = clients.find(c => c.id === selectedClientId) || clients[0] || null;
  const clientMatters = selectedClient ? matters.filter(m => m.clientId === selectedClient.id) : [];

  const [documents, setDocuments] = useState([]);
  const [uploadCategory, setUploadCategory] = useState('Tax & Financial Records');
  const [uploading, setUploading] = useState(false);

  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const canViewInvoices = hasPermission('invoices:view');
  // null until the invoices are read: a list that could not be read is not a $0.00 balance.
  const [invoices, setInvoices] = useState(null);
  const [events, setEvents] = useState([]);

  const loadClientPortalData = useCallback(async () => {
    if (!selectedClient?.id) {
      setDocuments([]);
      setMessages([]);
      setInvoices(null);
      setEvents([]);
      return;
    }
    setLoadingPortal(true);
    try {
      const matterIds = new Set(matters.filter((m) => m.clientId === selectedClient.id).map((m) => m.id));
      const [docsRes, commsRes, invRes, evRes] = await Promise.allSettled([
        documentService.getDocuments({ clientId: selectedClient.id }),
        communicationService.getCommunications({ clientId: selectedClient.id }),
        canViewInvoices ? billingService.getInvoices({ clientId: selectedClient.id }) : Promise.reject(new Error('No access')),
        calendarService.getEvents(),
      ]);

      // The same rules the client's own login follows: no privileged or hidden files, internal notes or draft invoices.
      setDocuments(
        docsRes.status === 'fulfilled' && Array.isArray(docsRes.value)
          ? docsRes.value.filter((d) => matterIds.has(d.matterId) && !d.isPrivileged && d.clientVisible !== false)
          : []
      );

      if (commsRes.status === 'fulfilled') {
        const rawComms = Array.isArray(commsRes.value) ? commsRes.value : (commsRes.value?.data || []);
        setMessages(
          rawComms.filter((c) => c.type !== 'Internal Note' && c.direction !== 'INTERNAL').map((c) => ({
            id: c.id,
            sender: c.sender || (c.direction === 'INBOUND' ? selectedClient.name : 'Firm Counsel'),
            time: c.date ? formatDate(c.date) : '',
            isLawyer: c.direction !== 'INBOUND',
            text: c.summary || c.subject,
          }))
        );
      } else {
        setMessages([]);
      }

      if (invRes.status === 'fulfilled') {
        const invList = Array.isArray(invRes.value?.invoices)
          ? invRes.value.invoices
          : Array.isArray(invRes.value)
          ? invRes.value
          : [];
        setInvoices(invList.filter((inv) => !['Draft', 'Void', 'Cancelled'].includes(inv.status)));
      } else {
        setInvoices(null);
      }

      if (evRes.status === 'fulfilled' && Array.isArray(evRes.value)) {
        setEvents(evRes.value.filter((ev) => ev.matterId && matterIds.has(ev.matterId)));
      } else {
        setEvents([]);
      }
    } finally {
      setLoadingPortal(false);
    }
  }, [selectedClient?.id, selectedClient?.name, matters, canViewInvoices]);

  useEffect(() => {
    loadClientPortalData();
  }, [loadClientPortalData]);

  const outstandingTotal = (invoices || []).reduce((sum, inv) => sum + (Number(inv.balanceDue) || 0), 0);

  const tabs = [
    { id: 'matters', label: 'My Matters', count: clientMatters.length, icon: Briefcase },
    { id: 'documents', label: 'Documents & Vault', count: documents.length, icon: FileText },
    { id: 'messages', label: 'Counsel Messages', count: messages.length, icon: MessageSquare },
    { id: 'billing', label: 'Invoices & Balances', count: invoices?.length, icon: CreditCard },
    { id: 'appointments', label: 'Hearings & Calendar', count: events.length, icon: Calendar },
  ];

  const handleRealFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedClient) return;
    const primaryMatter = clientMatters[0];
    if (!primaryMatter) {
      addToast('Client must have at least one active matter before uploading documents.', 'error');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('matterId', primaryMatter.id);
      formData.append('clientId', selectedClient.id);
      formData.append('title', file.name.replace(/\.[^.]+$/, ''));
      formData.append('category', uploadCategory);
      await documentService.uploadNewDocument(formData);
      await loadClientPortalData();
      addToast(`Document "${file.name}" uploaded to MySQL vault for ${selectedClient.name}.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Document upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedClient) return;
    setSendingMsg(true);
    try {
      await communicationService.createCommunication({
        clientId: selectedClient.id,
        matterId: clientMatters[0]?.id || undefined,
        type: 'Portal Message',
        subject: `Client Portal Message (${selectedClient.name})`,
        sender: 'Firm Counsel',
        recipient: selectedClient.name,
        summary: replyText.trim(),
        direction: 'OUTBOUND',
        status: 'Filed',
        date: new Date().toISOString(),
      });
      setReplyText('');
      await loadClientPortalData();
      addToast('Portal message logged and dispatched to database.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to save message.', 'error');
    } finally {
      setSendingMsg(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Client Portal Inspector (Live Firm Data)"
        subtitle="Inspect real client matters, vault documents, counsel communications, invoices, and calendar dates as restricted for client access."
        breadcrumbs={[{ label: 'Clients & Matters', to: '/clients' }, { label: 'Client Portal Preview' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/portal/login"
              className="text-xs px-3 py-1.5 rounded border border-[#06244B] text-[#06244B] font-semibold hover:bg-[#F5F0E5] inline-flex items-center gap-1"
            >
              Open Live Client Login <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="text-xs py-1.5 px-3 rounded bg-white border border-[#D9D6CF] text-[#06244B] font-bold focus:outline-none"
            >
              {clients.length === 0 ? (
                <option value="">No clients available</option>
              ) : (
                clients.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))
              )}
            </select>
          </div>
        }
      />

      <div className="p-4 bg-emerald-950 text-emerald-100 rounded border border-emerald-800 shadow-subtle flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-emerald-400 flex-shrink-0" />
          <div className="text-xs">
            <p className="font-bold text-white uppercase tracking-wider">
              Live Database Client View
            </p>
            <p className="text-emerald-200 mt-0.5">
              Displaying real MySQL records for the selected client. Separate client login sessions authenticate via `/portal/login`.
            </p>
          </div>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-800 text-white font-bold uppercase">
          {loadingPortal ? 'Loading...' : 'Live Sync'}
        </span>
      </div>

      {!selectedClient ? (
        <div className="bg-white rounded-lg border border-[#D9D6CF] p-12 text-center text-[#667085]">
          <Shield className="w-10 h-10 text-[#06244B]/40 mx-auto mb-3" />
          <h3 className="font-serif text-lg font-bold text-[#06244B]">No Client Selected</h3>
          <p className="text-xs text-[#667085] mt-1">Select an active client from the dropdown above.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border-2 border-[#06244B] p-6 shadow-elevated">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-[#D9D6CF] gap-4">
            <div>
              <span className="text-xs font-bold text-[#A4432B] uppercase tracking-wider">
                Heugly &amp; Bludworth Client Portal
              </span>
              <h2 className="text-2xl font-serif font-bold text-[#06244B] mt-1">
                {selectedClient.primaryContact || selectedClient.name}
              </h2>
              <p className="text-xs text-[#667085]">
                {selectedClient.name} • Account #{selectedClient.clientNumber || selectedClient.id}
              </p>
            </div>

            <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] text-xs">
              <span className="text-[#667085] block">Assigned Lead Counsel:</span>
              <span className="font-bold text-[#06244B]">{selectedClient.assignedAttorneyName || 'Heugly & Bludworth Legal Team'}</span>
            </div>
          </div>

          <div className="mt-4">
            <Tabs tabs={tabs} activeTab={portalTab} onChange={setPortalTab} />
          </div>

          <div className="mt-6">
            {portalTab === 'matters' && (
              <div className="space-y-4">
                <h3 className="font-serif text-base font-bold text-[#06244B]">Client Matters</h3>
                {clientMatters.length === 0 ? (
                  <p className="text-xs text-[#667085]">No active matters linked to this client.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {clientMatters.map((m) => (
                      <div key={m.id} className="p-4 rounded border border-[#D9D6CF] bg-[#F5F0E5]/30 space-y-2">
                        <div className="flex justify-between items-start">
                          <span className="text-xs font-bold text-[#A4432B]">{m.matterNumber}</span>
                          <StatusBadge status={m.status} />
                        </div>
                        <h4 className="font-serif font-bold text-sm text-[#06244B]">{m.title}</h4>
                        <p className="text-xs text-[#667085]">{m.description || 'Active matter docket'}</p>
                        <div className="pt-2 border-t border-[#D9D6CF]/40 text-[11px] text-[#667085] flex justify-between">
                          <span>Practice: {m.practiceAreaName}</span>
                          <span>Status: {m.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {portalTab === 'documents' && (
              <div className="space-y-6 text-xs">
                <input ref={fileInputRef} type="file" className="hidden" onChange={handleRealFileUpload} />
                <div className="p-4 border-2 border-dashed border-[#A4432B]/40 bg-[#F5F0E5]/40 rounded-lg text-center space-y-3">
                  <div className="w-10 h-10 rounded-full bg-white text-[#A4432B] mx-auto flex items-center justify-center shadow-sm">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-[#06244B]">Upload Document to Encrypted Vault</h4>
                    <p className="text-[11px] text-[#667085] mt-0.5">
                      Uploads a real file directly into the selected client&apos;s primary matter vault with SHA-256 checksum &amp; OCR indexing.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 max-w-md mx-auto">
                    <select
                      value={uploadCategory}
                      onChange={(e) => setUploadCategory(e.target.value)}
                      className="text-xs p-1.5 rounded border border-[#D9D6CF] bg-white font-medium text-[#06244B]"
                    >
                      <option value="Tax & Financial Records">Tax &amp; Financial Records</option>
                      <option value="Discovery Evidence">Discovery Evidence</option>
                      <option value="Corporate Governance">Corporate Governance</option>
                      <option value="Identity Documents">Identity Documents</option>
                    </select>
                    <Button
                      size="sm"
                      variant="primary"
                      icon={Upload}
                      disabled={uploading || clientMatters.length === 0}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploading ? 'Uploading...' : 'Select & Upload File'}
                    </Button>
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-xs uppercase text-[#06244B] mb-2">Documents the Client Can See ({documents.length})</h4>
                  <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded bg-white overflow-hidden">
                    {documents.length === 0 ? (
                      <div className="p-6 text-center text-[#667085]">
                        The client cannot see any documents yet.
                      </div>
                    ) : (
                      documents.map(doc => (
                        <div key={doc.id} className="p-3 flex items-center justify-between hover:bg-slate-50">
                          <div className="flex items-center gap-2.5">
                            <FileText className="w-4 h-4 text-emerald-700" />
                            <div>
                              <p className="font-semibold text-[#06244B]">{doc.title}</p>
                              <p className="text-[10px] text-[#667085]">
                                {doc.documentCode} • {doc.category} • {formatDate(doc.updatedAt || doc.createdAt)}
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            {doc.isFinal ? 'Finalized' : 'Stored'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {portalTab === 'messages' && (
              <div className="space-y-4 text-xs">
                <h3 className="font-serif text-base font-bold text-[#06244B]">Live Counsel Communication History</h3>
                <div className="border border-[#D9D6CF] rounded-lg p-4 space-y-3 bg-slate-50 max-h-72 overflow-y-auto">
                  {messages.length === 0 ? (
                    <div className="p-8 text-center text-[#667085]">
                      No portal or counsel messages logged for this client yet.
                    </div>
                  ) : (
                    messages.map(m => (
                      <div key={m.id} className={`p-3 rounded-lg max-w-xl ${m.isLawyer ? 'bg-white border border-[#D9D6CF]' : 'bg-[#06244B] text-white ml-auto'}`}>
                        <div className="flex justify-between items-center mb-1 text-[10px] gap-4">
                          <span className={`font-bold ${m.isLawyer ? 'text-[#06244B]' : 'text-amber-200'}`}>{m.sender}</span>
                          <span className={m.isLawyer ? 'text-[#667085]' : 'text-slate-300'}>{m.time}</span>
                        </div>
                        <p className={`text-xs ${m.isLawyer ? 'text-[#202A35]' : 'text-slate-100'}`}>{m.text}</p>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="space-y-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a message to log to this client's matter file..."
                    className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B]"
                    required
                  />
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-[#667085] flex items-center gap-1">
                      <Lock className="w-3 h-3 text-emerald-700" /> Persisted to MySQL communications table
                    </span>
                    <Button size="sm" variant="primary" icon={Send} type="submit" disabled={sendingMsg}>
                      {sendingMsg ? 'Sending...' : 'Send & Log Message'}
                    </Button>
                  </div>
                </form>
              </div>
            )}

            {portalTab === 'billing' && (
              <div className="space-y-4 text-xs">
                <h3 className="font-serif text-base font-bold text-[#06244B]">Live Client Invoices &amp; Balances</h3>
                <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] text-[#667085] uppercase font-bold block">Total Open Balance</span>
                    <span className={`text-2xl font-bold font-serif mt-1 block ${!invoices ? 'text-[#667085]' : outstandingTotal > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {invoices ? formatCurrency(outstandingTotal) : 'Not available'}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#667085]">
                    Clients view invoices via their authenticated `/portal/login` session. Live charges remain governed by CosmoLex / LawPay configuration.
                  </span>
                </div>

                <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded bg-white">
                  {!invoices?.length ? (
                    <div className="p-4 text-center text-[#667085]">
                      {invoices
                        ? 'No invoices found for this client.'
                        : !canViewInvoices
                        ? 'Your role does not have access to invoices. The client still sees their own.'
                        : loadingPortal
                        ? 'Loading invoices…'
                        : 'The invoices could not be loaded.'}
                    </div>
                  ) : (
                    invoices.map((inv) => (
                      <div key={inv.id} className="p-3 flex items-center justify-between">
                        <div>
                          <p className="font-bold text-[#06244B]">{inv.invoiceNumber}</p>
                          <p className="text-[11px] text-[#667085]">Status: {inv.status} • Due {inv.dueDate ? formatDate(inv.dueDate) : 'N/A'}</p>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-bold text-[#06244B]">{formatCurrency(Number(inv.balanceDue) || 0)}</div>
                          <div className="text-[10px] text-[#667085]">of {formatCurrency(Number(inv.totalAmount) || 0)}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {portalTab === 'appointments' && (
              <div className="space-y-3 text-xs">
                <h3 className="font-serif text-base font-bold text-[#06244B]">Live Scheduled Hearings &amp; Events</h3>
                {events.length === 0 ? (
                  <div className="p-6 text-center text-[#667085] border border-[#D9D6CF] rounded">
                    No hearings or calendar events currently scheduled for this client&apos;s matters.
                  </div>
                ) : (
                  events.map((ev) => (
                    <div key={ev.id} className="p-4 rounded border-l-4 border-l-[#A4432B] border border-[#D9D6CF] bg-white">
                      <p className="font-bold text-sm text-[#06244B]">{ev.title}</p>
                      <p className="text-[#667085] mt-1">{ev.location || ev.type || 'Scheduled Event'}</p>
                      <p className="text-[#A4432B] font-semibold mt-1">{ev.startTime ? formatDate(new Date(ev.startTime), { includeTime: true }) : ''}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
