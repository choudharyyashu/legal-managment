import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../services/apiClient';

export function ClientPortalDashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [matters, setMatters] = useState([]);
  const [selectedMatter, setSelectedMatter] = useState(null);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'documents' | 'messages' | 'invoices' | 'payments'
  const [documents, setDocuments] = useState([]);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);

  // Real File Upload Modal State
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('Client Upload');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const apiBase = apiClient.getBaseUrl().replace(/\/+$/, '');
  const token = localStorage.getItem('clientPortalToken');

  const handleSessionExpired = useCallback(() => {
    localStorage.removeItem('clientPortalToken');
    localStorage.removeItem('clientPortalUser');
    navigate('/portal/login');
  }, [navigate]);

  const portalFetch = useCallback(
    async (path, options = {}) => {
      const res = await fetch(`${apiBase}${path}`, {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401) {
        handleSessionExpired();
        throw new Error('Session expired. Please sign in again.');
      }
      return res;
    },
    [apiBase, token, handleSessionExpired]
  );

  const showNotice = (msg) => {
    setErrorBanner(null);
    setNotification(msg);
    setTimeout(() => setNotification(null), 4500);
  };

  const fetchMatters = useCallback(async () => {
    try {
      const res = await portalFetch('/portal/matters');
      const data = await res.json();
      if (data.success && data.data) {
        setMatters(data.data);
        if (data.data.length > 0) {
          setSelectedMatter((prev) => prev || data.data[0]);
        }
      }
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load matters');
    } finally {
      setLoading(false);
    }
  }, [portalFetch]);

  const fetchDocuments = useCallback(
    async (matterId) => {
      try {
        const res = await portalFetch(`/portal/matters/${matterId}/documents`);
        const data = await res.json();
        if (data.success) setDocuments(data.data || []);
      } catch (err) {
        setErrorBanner(err.message || 'Failed to load documents');
      }
    },
    [portalFetch]
  );

  const fetchMessages = useCallback(
    async (matterId) => {
      try {
        const res = await portalFetch(`/portal/matters/${matterId}/messages`);
        const data = await res.json();
        if (data.success) setMessages(data.data || []);
      } catch (err) {
        setErrorBanner(err.message || 'Failed to load messages');
      }
    },
    [portalFetch]
  );

  const fetchInvoicesAndPayments = useCallback(async () => {
    try {
      const [invRes, payRes] = await Promise.all([
        portalFetch('/portal/invoices'),
        portalFetch('/portal/payments'),
      ]);
      const invData = await invRes.json();
      const payData = await payRes.json();
      if (invData.success) setInvoices(invData.data || []);
      if (payData.success) setPayments(payData.data || []);
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load billing history');
    }
  }, [portalFetch]);

  useEffect(() => {
    const storedUser = localStorage.getItem('clientPortalUser');
    if (!token || !storedUser) {
      navigate('/portal/login');
      return;
    }
    setUser(JSON.parse(storedUser));
    // Verify active session via /portal/auth/me before loading data
    portalFetch('/portal/auth/me')
      .then((r) => r.json())
      .then((me) => {
        if (!me?.success) {
          handleSessionExpired();
          return;
        }
        fetchMatters();
        fetchInvoicesAndPayments();
      })
      .catch(() => {});
  }, [token, navigate, portalFetch, handleSessionExpired, fetchMatters, fetchInvoicesAndPayments]);

  useEffect(() => {
    if (selectedMatter) {
      fetchDocuments(selectedMatter.id);
      fetchMessages(selectedMatter.id);
    }
  }, [selectedMatter, fetchDocuments, fetchMessages]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim() || !selectedMatter) return;

    try {
      const res = await portalFetch(`/portal/matters/${selectedMatter.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: newMessage }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to send message.');
      }
      setMessages((prev) => [...prev, data.data]);
      setNewMessage('');
      showNotice('Message transmitted securely and queued for your responsible attorney.');
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const [signModalDoc, setSignModalDoc] = useState(null);
  const [signerNameInput, setSignerNameInput] = useState('');
  const [signingBusy, setSigningBusy] = useState(false);
  const [signError, setSignError] = useState('');

  const handleSignDocument = (docId, docTitle) => {
    setSignModalDoc({ id: docId, title: docTitle });
    setSignerNameInput(user?.name || '');
    setSignError('');
  };

  const handleConfirmSignDocument = async (e) => {
    e.preventDefault();
    if (!signModalDoc) return;
    if (!signerNameInput || !signerNameInput.trim()) {
      setSignError('Please enter your full legal name to execute this signature.');
      return;
    }

    setSigningBusy(true);
    setSignError('');
    try {
      const res = await portalFetch(`/portal/documents/${signModalDoc.id}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signerName: signerNameInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Signature submission failed.');
      }
      showNotice(`Document signed. Audit Hash: ${data.data.signatureHash.substring(0, 16)}...`);
      setSignModalDoc(null);
      setSignerNameInput('');
      fetchDocuments(selectedMatter.id);
    } catch (err) {
      setSignError(err.message);
      setErrorBanner(err.message);
    } finally {
      setSigningBusy(false);
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!selectedMatter) return;
    if (!uploadFile && !uploadTitle.trim()) {
      setErrorBanner('Select a file or provide a document title.');
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      if (uploadFile) fd.append('file', uploadFile);
      fd.append('title', uploadTitle.trim() || uploadFile?.name || 'Client Upload');
      fd.append('category', uploadCategory);

      const res = await portalFetch(`/portal/matters/${selectedMatter.id}/documents/upload`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Upload failed.');
      }
      showNotice(`Document "${data.data.title}" uploaded and queued for attorney review.`);
      setShowUploadForm(false);
      setUploadTitle('');
      setUploadFile(null);
      fetchDocuments(selectedMatter.id);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadDocument = async (doc) => {
    if (!selectedMatter) return;
    try {
      const res = await portalFetch(`/portal/matters/${selectedMatter.id}/documents/${doc.id}/download`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || 'File download unavailable.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || `${doc.title}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch(`${apiBase}/portal/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {}
    handleSessionExpired();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white">
        Loading Client Portal...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100">
      <header className="bg-slate-800 border-b border-slate-700 px-6 py-4 flex justify-between items-center">
        <div>
          <span className="text-xs uppercase tracking-widest text-amber-400 font-bold">
            HEUGLY & BLUDWORTH
          </span>
          <h1 className="text-base font-medium text-white">Independent Client Portal</h1>
        </div>
        <div className="flex items-center space-x-4">
          <div className="text-right">
            <div className="text-sm font-medium text-white">{user?.name}</div>
            <div className="text-xs text-slate-400">Client ID: {user?.clientNumber}</div>
          </div>
          <button
            onClick={handleLogout}
            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs text-slate-200 border border-slate-600"
          >
            Sign Out
          </button>
        </div>
      </header>

      {notification && (
        <div className="bg-emerald-900 border-b border-emerald-500 text-emerald-200 px-6 py-2.5 text-xs font-medium text-center">
          {notification}
        </div>
      )}
      {errorBanner && (
        <div className="bg-red-900/80 border-b border-red-500 text-red-200 px-6 py-2.5 text-xs font-medium text-center">
          {errorBanner}
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {matters.length === 0 ? (
          <div className="bg-slate-800 p-8 rounded-lg border border-slate-700 text-center">
            <h3 className="text-lg font-medium text-white mb-2">No Active Matters Found</h3>
            <p className="text-sm text-slate-400">
              There are currently no open legal matters linked to your account.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="lg:col-span-1 space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Your Matters ({matters.length})
              </h2>
              <div className="space-y-2">
                {matters.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setSelectedMatter(m)}
                    className={`w-full text-left p-3.5 rounded-lg border transition ${
                      selectedMatter?.id === m.id
                        ? 'bg-slate-800 border-amber-400 text-white shadow-md'
                        : 'bg-slate-800/60 border-slate-700 hover:border-slate-500 text-slate-300'
                    }`}
                  >
                    <div className="text-xs font-semibold text-amber-400">{m.matterNumber}</div>
                    <div className="text-sm font-medium mt-1 truncate">{m.title}</div>
                    <div className="text-xs text-slate-400 mt-2 flex justify-between">
                      <span>{m.practiceArea}</span>
                      <span className="text-emerald-400 font-medium">{m.stageName}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-3 bg-slate-800 rounded-lg border border-slate-700 p-6">
              <div className="border-b border-slate-700 pb-4 mb-6">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                      {selectedMatter?.practiceArea} • {selectedMatter?.matterNumber}
                    </span>
                    <h2 className="text-xl font-bold text-white mt-1">{selectedMatter?.title}</h2>
                    <p className="text-xs text-slate-400 mt-1">
                      Responsible Counsel:{' '}
                      <span className="text-slate-200">
                        {selectedMatter?.responsibleAttorney?.name || 'Heugly & Bludworth Legal Team'}
                      </span>{' '}
                      ({selectedMatter?.responsibleAttorney?.email || 'office@heuglybludworth.com'})
                    </p>
                  </div>
                  <span className="px-2.5 py-1 bg-emerald-950 text-emerald-400 border border-emerald-700 rounded-full text-xs font-medium">
                    {selectedMatter?.stageName}
                  </span>
                </div>

                <div className="flex space-x-6 mt-6 text-sm font-medium overflow-x-auto">
                  {[
                    { id: 'overview', label: 'Overview' },
                    { id: 'documents', label: `Documents (${documents.length})` },
                    { id: 'messages', label: `Messages (${messages.length})` },
                    { id: 'invoices', label: `Invoices (${invoices.length})` },
                    { id: 'payments', label: `Payments (${payments.length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`pb-2 border-b-2 transition whitespace-nowrap ${
                        activeTab === tab.id
                          ? 'border-amber-400 text-amber-400'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {activeTab === 'overview' && (
                <div className="bg-slate-900/60 p-4 rounded border border-slate-700/60">
                  <h3 className="text-sm font-semibold text-white mb-2">Matter Summary</h3>
                  <dl className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <dt className="text-slate-400">Docket / Matter Number:</dt>
                      <dd className="text-slate-200 font-mono mt-0.5">{selectedMatter?.matterNumber}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">File Opened Date:</dt>
                      <dd className="text-slate-200 mt-0.5">{selectedMatter?.openedDate}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Practice Area:</dt>
                      <dd className="text-slate-200 mt-0.5">{selectedMatter?.practiceArea}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">File Status:</dt>
                      <dd className="text-emerald-400 font-medium mt-0.5">{selectedMatter?.status}</dd>
                    </div>
                  </dl>
                </div>
              )}

              {activeTab === 'documents' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="text-sm font-semibold text-white">Matter Documents & Vault</h3>
                    <button
                      onClick={() => setShowUploadForm((prev) => !prev)}
                      className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-900 rounded text-xs font-semibold"
                    >
                      {showUploadForm ? 'Cancel Upload' : '+ Upload Document'}
                    </button>
                  </div>

                  {showUploadForm && (
                    <form onSubmit={handleUploadSubmit} className="p-4 bg-slate-900/70 border border-slate-700 rounded-lg space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-slate-300 mb-1">Document Title</label>
                          <input
                            type="text"
                            value={uploadTitle}
                            onChange={(e) => setUploadTitle(e.target.value)}
                            placeholder="e.g. Medical Bill Summary"
                            className="w-full px-3 py-1.5 bg-slate-800 border border-slate-600 rounded text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 mb-1">Category</label>
                          <select
                            value={uploadCategory}
                            onChange={(e) => setUploadCategory(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-800 border border-slate-600 rounded text-white"
                          >
                            <option value="Client Upload">Client Upload</option>
                            <option value="Evidence">Evidence / Records</option>
                            <option value="Financial">Financial / Tax</option>
                            <option value="Medical">Medical</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-slate-300 mb-1">Select File (PDF, DOCX, JPG, PNG)</label>
                        <input
                          type="file"
                          onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                          className="block w-full text-slate-300"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={uploading}
                        className="px-4 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-900 font-semibold rounded"
                      >
                        {uploading ? 'Uploading...' : 'Submit Upload to Attorney'}
                      </button>
                    </form>
                  )}

                  {documents.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      No non-privileged documents currently shared for this matter.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-700/60 border border-slate-700 rounded-lg overflow-hidden">
                      {documents.map((doc) => (
                        <div key={doc.id} className="p-3.5 bg-slate-900/40 flex justify-between items-center gap-3">
                          <div>
                            <div className="text-xs font-medium text-white">{doc.title}</div>
                            <div className="text-xs text-slate-400 mt-0.5">
                              {doc.documentType} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {doc.hasBinaryFile && (
                              <button
                                onClick={() => handleDownloadDocument(doc)}
                                className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 text-white text-xs rounded"
                              >
                                Download
                              </button>
                            )}
                            {doc.requiresSignature && !doc.isSigned ? (
                              <button
                                onClick={() => handleSignDocument(doc.id, doc.title)}
                                className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded"
                              >
                                Sign Now
                              </button>
                            ) : doc.isSigned ? (
                              <span className="text-xs text-emerald-400 font-medium">✓ Signed</span>
                            ) : (
                              <span className="text-xs text-slate-400">Available</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'messages' && (
                <div className="space-y-4">
                  <div className="h-64 overflow-y-auto space-y-3 p-3 bg-slate-900/60 rounded border border-slate-700/60">
                    {messages.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-8">
                        No previous messages on this matter. Use the form below to message your legal team.
                      </p>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3 rounded text-xs max-w-[80%] ${
                            m.senderType === 'CLIENT'
                              ? 'ml-auto bg-amber-950/60 border border-amber-800 text-amber-100'
                              : 'mr-auto bg-slate-800 border border-slate-700 text-slate-200'
                          }`}
                        >
                          <div className="font-semibold text-amber-400 mb-1">{m.senderName}</div>
                          <div className="whitespace-pre-wrap">{m.body}</div>
                          <div className="text-[10px] text-slate-400 mt-1 text-right">
                            {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSendMessage} className="flex gap-2">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder="Type a message to your attorney..."
                      className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-900 font-semibold text-xs rounded"
                    >
                      Send Message
                    </button>
                  </form>
                </div>
              )}

              {activeTab === 'invoices' && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-white">Client Invoices & Statement</h3>
                  {invoices.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      No issued invoices currently available for your account.
                    </p>
                  ) : (
                    <div className="border border-slate-700 rounded-lg overflow-hidden">
                      <table className="min-w-full divide-y divide-slate-700 text-xs">
                        <thead className="bg-slate-900/80 text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-semibold">Invoice #</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Matter</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Issue Date</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Total Amount</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Balance Due</th>
                            <th className="px-4 py-2.5 text-center font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-700/50 bg-slate-900/40 text-slate-200">
                          {invoices.map((inv) => (
                            <tr key={inv.id}>
                              <td className="px-4 py-2.5 font-mono text-amber-400">{inv.invoiceNumber}</td>
                              <td className="px-4 py-2.5">{inv.matterNumber}</td>
                              <td className="px-4 py-2.5">{inv.issueDate}</td>
                              <td className="px-4 py-2.5 text-right font-mono">${inv.totalAmount.toFixed(2)}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-white">
                                ${inv.balanceDue.toFixed(2)}
                              </td>
                              <td className="px-4 py-2.5 text-center">
                                <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-950 text-amber-400 border border-amber-800">
                                  {inv.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'payments' && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-white">Recorded Payment History</h3>
                  {payments.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      No payment records posted for your account.
                    </p>
                  ) : (
                    <div className="border border-slate-700 rounded-lg overflow-hidden">
                      <table className="min-w-full divide-y divide-slate-700 text-xs">
                        <thead className="bg-slate-900/80 text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-semibold">Reference #</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Method</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Date</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                            <th className="px-4 py-2.5 text-center font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-700/50 bg-slate-900/40 text-slate-200">
                          {payments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-4 py-2.5 font-mono text-amber-400">{p.referenceNumber}</td>
                              <td className="px-4 py-2.5">{p.paymentMethod}</td>
                              <td className="px-4 py-2.5">{p.paymentDate}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-400">
                                ${p.amount.toFixed(2)}
                              </td>
                              <td className="px-4 py-2.5 text-center text-emerald-400">{p.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {signModalDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
            <h3 className="text-base font-semibold text-white">Electronic Signature Confirmation</h3>
            <p className="mt-1 text-xs text-slate-400">
              Signing document: <span className="font-medium text-amber-300">{signModalDoc.title}</span>
            </p>
            <form onSubmit={handleConfirmSignDocument} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Full Legal Name
                </label>
                <input
                  type="text"
                  value={signerNameInput}
                  onChange={(e) => setSignerNameInput(e.target.value)}
                  placeholder="Enter your full legal name"
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  autoFocus
                  disabled={signingBusy}
                />
              </div>
              {signError && (
                <p className="text-xs text-red-400 bg-red-950/50 border border-red-800/60 rounded px-3 py-2">
                  {signError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSignModalDoc(null);
                    setSignError('');
                  }}
                  disabled={signingBusy}
                  className="px-3.5 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={signingBusy}
                  className="px-4 py-2 rounded-lg bg-amber-600 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                >
                  {signingBusy ? 'Signing...' : 'Confirm & Sign Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
export default ClientPortalDashboard;
