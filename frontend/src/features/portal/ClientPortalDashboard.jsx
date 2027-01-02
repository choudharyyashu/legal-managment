import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Download,
  FileText,
  LogOut,
  Menu,
  MessageSquare,
  PenTool,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { portalService } from '../../services/portalService';
import { formatDate } from '../../utils/formatDate';

export function ClientPortalDashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [branding, setBranding] = useState(null);
  const [matters, setMatters] = useState([]);
  const [selectedMatter, setSelectedMatter] = useState(null);
  const [matterDetail, setMatterDetail] = useState(null);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'documents' | 'messages' | 'invoices' | 'payments'
  const [documents, setDocuments] = useState([]);
  const [documentRequests, setDocumentRequests] = useState([]);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [notification, setNotification] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);

  // Real File Upload Modal State
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('Client Upload');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const token = portalService.getToken();

  const handleSessionExpired = useCallback(() => {
    portalService.clearSession();
    setUser(null);
    setMatters([]);
    setSelectedMatter(null);
    setMatterDetail(null);
    setDocuments([]);
    setMessages([]);
    setInvoices([]);
    setPayments([]);
    navigate('/portal/login');
  }, [navigate]);

  const portalFetch = useCallback(
    async (path, options = {}) => portalService.fetch(path, options, handleSessionExpired),
    [handleSessionExpired]
  );

  const showNotice = (msg) => {
    setErrorBanner(null);
    setNotification(msg);
    setTimeout(() => setNotification(null), 4500);
  };

  const fetchBranding = useCallback(async () => {
    try {
      const data = await portalService.getBranding();
      if (data) setBranding(data);
    } catch {
      // Branding fetch failure is non-fatal
    }
  }, []);

  const fetchMatters = useCallback(async () => {
    try {
      const res = await portalFetch('/portal/matters');
      const data = await res.json();
      if (data.success && data.data) {
        setMatters(data.data);
        if (data.data.length > 0) {
          setSelectedMatter((prev) => {
            if (!prev) return data.data[0];
            return data.data.find((m) => m.id === prev.id) || data.data[0];
          });
        } else {
          setSelectedMatter(null);
        }
      }
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load matters');
    } finally {
      setLoading(false);
    }
  }, [portalFetch]);

  const fetchMatterDetail = useCallback(
    async (matterId) => {
      try {
        const res = await portalFetch(`/portal/matters/${matterId}`);
        const data = await res.json();
        if (data.success && data.data) {
          setMatterDetail(data.data);
        }
      } catch (err) {
        setErrorBanner(err.message || 'Failed to load matter details');
      }
    },
    [portalFetch]
  );

  const fetchDocuments = useCallback(
    async (matterId) => {
      try {
        const [res, reqRes] = await Promise.all([
          portalFetch(`/portal/matters/${matterId}/documents`),
          portalFetch(`/portal/matters/${matterId}/document-requests`).catch(() => null),
        ]);
        const data = await res.json();
        if (data.success) setDocuments(data.data || []);
        if (reqRes && reqRes.ok) {
          const reqData = await reqRes.json();
          if (reqData?.success) setDocumentRequests(reqData.data || []);
        } else {
          setDocumentRequests([]);
        }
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
    fetchBranding();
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
  }, [token, navigate, portalFetch, handleSessionExpired, fetchBranding, fetchMatters, fetchInvoicesAndPayments]);

  useEffect(() => {
    if (selectedMatter?.id) {
      setMatterDetail(null);
      setDocuments([]);
      setDocumentRequests([]);
      setMessages([]);
      fetchMatterDetail(selectedMatter.id);
      fetchDocuments(selectedMatter.id);
      fetchMessages(selectedMatter.id);
    }
  }, [selectedMatter?.id, fetchMatterDetail, fetchDocuments, fetchMessages]);

  const handleRefreshAll = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setErrorBanner(null);
    try {
      await Promise.all([fetchBranding(), fetchMatters(), fetchInvoicesAndPayments()]);
      if (selectedMatter?.id) {
        await Promise.all([
          fetchMatterDetail(selectedMatter.id),
          fetchDocuments(selectedMatter.id),
          fetchMessages(selectedMatter.id),
        ]);
      }
      showNotice('Portal records synchronized with database.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (sendingMessage || !newMessage.trim() || !selectedMatter) return;

    setSendingMessage(true);
    try {
      const res = await portalFetch(`/portal/matters/${selectedMatter.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: newMessage.trim() }),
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
    } finally {
      setSendingMessage(false);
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
    if (!uploadFile) {
      setErrorBanner('Please select a file (PDF, DOCX, DOC, JPG, PNG, TXT) to upload.');
      return;
    }

    setUploading(true);
    setErrorBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('title', uploadTitle.trim() || uploadFile.name);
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

  const handleInquireInvoice = (inv) => {
    setNewMessage(
      `Inquiry regarding Invoice ${inv.invoiceNumber} (Matter ${inv.matterNumber}, Balance Due: $${inv.balanceDue.toFixed(2)}): `
    );
    setActiveTab('messages');
  };

  const handleLogout = async () => {
    await portalService.logout();
    handleSessionExpired();
  };

  const activeMatter = matterDetail?.id === selectedMatter?.id ? matterDetail : selectedMatter;
  const totalBilled = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);
  const totalBalanceDue = invoices.reduce((sum, inv) => sum + Number(inv.balanceDue || 0), 0);
  const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F0E5] flex items-center justify-center text-[#06244B] font-serif font-semibold text-base">
        Loading Client Portal...
      </div>
    );
  }

  const clientInitials = (user?.name || 'CL')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

  const sectionItems = [
    { id: 'overview', label: 'Overview', icon: Briefcase },
    { id: 'documents', label: `Documents (${documents.length})`, icon: FileText },
    { id: 'messages', label: `Messages (${messages.length})`, icon: MessageSquare },
    { id: 'invoices', label: `Invoices (${invoices.length})`, icon: Receipt },
    { id: 'payments', label: `Payments (${payments.length})`, icon: CreditCard },
  ];

  return (
    <div className="min-h-screen bg-[#F5F0E5] text-[#202A35] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Super-Admin Style Fixed Left Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-50 h-screen w-64 bg-[#06244B] border-r border-[#0B356D] flex flex-col transition-transform duration-300 ease-in-out md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-[#0B356D] bg-[#041833] flex-shrink-0">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-9 h-9 rounded bg-[#A4432B] flex items-center justify-center font-serif font-bold text-white shadow-sm flex-shrink-0 text-base">
              HB
            </div>
            <div className="flex flex-col truncate">
              <span className="font-serif text-sm font-bold tracking-wider text-[#F5F0E5] truncate">
                {branding?.firmName || 'HEUGLY & BLUDWORTH'}
              </span>
              <span className="text-[10px] tracking-widest text-[#B8C0C4] uppercase">
                Client Portal
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded text-[#B8C0C4] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close navigation menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sidebar Scroll Content */}
        <div className="flex-1 overflow-y-auto py-4 px-3 space-y-6">
          {/* Matter Sections */}
          <div className="space-y-1.5">
            <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-[#B8C0C4] uppercase">
              Matter Sections
            </div>
            <nav className="space-y-1">
              {sectionItems.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors flex items-center gap-3 cursor-pointer ${
                      active
                        ? 'bg-[#A4432B] text-white shadow-sm'
                        : 'text-[#F5F0E5]/85 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 md:pl-64">
        {/* Super-Admin Style Sticky Topbar with Profile Dropdown */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#D9D6CF] shadow-subtle flex items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded text-[#06244B] hover:bg-[#F5F0E5] transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif text-base sm:text-lg font-bold text-[#06244B] truncate">
                Independent Client Portal
              </h1>
              {activeMatter?.matterNumber && (
                <p className="text-[11px] text-[#667085] truncate hidden sm:block">
                  {activeMatter.matterNumber} • {activeMatter.title}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={refreshing}
              title="Refresh data from database"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#F5F0E5] hover:bg-[#EAE3D2] disabled:opacity-50 rounded-lg text-xs font-medium text-[#06244B] border border-[#D9D6CF] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Profile Avatar & Dropdown (Logout inside Profile menu) */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                className="flex items-center gap-2 p-1 pr-2 rounded-full hover:bg-[#F5F0E5] transition-colors cursor-pointer"
                aria-label="Client Profile Menu"
              >
                <div className="w-8 h-8 rounded-full bg-[#06244B] text-[#F5F0E5] flex items-center justify-center font-bold text-xs shadow-xs ring-1 ring-[#D9D6CF]">
                  {clientInitials || 'CL'}
                </div>
                <span className="hidden sm:inline text-xs font-semibold text-[#06244B] max-w-[140px] truncate">
                  {user?.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#667085]" />
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg border border-[#D9D6CF] shadow-lg py-2 z-50">
                  <div className="px-4 py-2 border-b border-[#D9D6CF]">
                    <p className="text-xs font-bold text-[#06244B] truncate">{user?.name}</p>
                    <p className="text-[11px] font-mono text-[#667085] mt-0.5">
                      Client ID: {user?.clientNumber}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileOpen(false);
                      handleLogout();
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs text-[#B42318] hover:bg-red-50 font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5 text-[#B42318]" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {notification && (
          <div className="bg-[#287A55]/10 border-b border-[#287A55]/30 text-[#287A55] px-3 sm:px-6 py-2.5 text-xs font-semibold text-center flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{notification}</span>
          </div>
        )}
        {errorBanner && (
          <div className="bg-[#B42318]/10 border-b border-[#B42318]/30 text-[#B42318] px-3 sm:px-6 py-2.5 text-xs font-semibold text-center">
            {errorBanner}
          </div>
        )}

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {matters.length === 0 ? (
            <div className="bg-white p-8 rounded-lg border border-[#D9D6CF] shadow-subtle text-center">
              <Briefcase className="w-8 h-8 text-[#667085] mx-auto mb-2" />
              <h3 className="font-serif text-lg font-bold text-[#06244B] mb-1">No Active Matters Found</h3>
              <p className="text-xs sm:text-sm text-[#667085]">
                There are currently no open legal matters linked to your account.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-subtle p-5 sm:p-6">
              <div className="border-b border-[#D9D6CF] pb-4 mb-6">
                <div className="flex flex-wrap justify-between items-start gap-3">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-[#A4432B]">
                      {activeMatter?.practiceArea} • {activeMatter?.matterNumber}
                    </span>
                    <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#06244B] mt-1">
                      {activeMatter?.title}
                    </h2>
                    <p className="text-xs text-[#667085] mt-1">
                      Responsible Counsel:{' '}
                      <span className="font-semibold text-[#202A35]">
                        {activeMatter?.responsibleAttorney?.name || 'Unassigned'}
                      </span>
                      {activeMatter?.responsibleAttorney?.email ? ` (${activeMatter.responsibleAttorney.email})` : ''}
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-[#287A55]/10 text-[#287A55] border border-[#287A55]/30 rounded-full text-xs font-semibold">
                    {activeMatter?.stageName}
                  </span>
                </div>
              </div>

              {activeTab === 'overview' && (
                <div className="space-y-4">
                  <div className="bg-[#F8F9FA] p-4 sm:p-5 rounded-lg border border-[#D9D6CF]">
                    <h3 className="font-serif text-sm font-bold text-[#06244B] mb-3">Matter Summary</h3>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div>
                        <dt className="text-[#667085] font-medium">Docket / Matter Number</dt>
                        <dd className="text-[#06244B] font-mono font-bold mt-0.5">{activeMatter?.matterNumber}</dd>
                      </div>
                      <div>
                        <dt className="text-[#667085] font-medium">File Opened Date</dt>
                        <dd className="text-[#202A35] font-semibold mt-0.5">{activeMatter?.openedDate}</dd>
                      </div>
                      <div>
                        <dt className="text-[#667085] font-medium">Practice Area</dt>
                        <dd className="text-[#202A35] font-semibold mt-0.5">{activeMatter?.practiceArea}</dd>
                      </div>
                      <div>
                        <dt className="text-[#667085] font-medium">File Status</dt>
                        <dd className="text-[#287A55] font-semibold mt-0.5">{activeMatter?.status}</dd>
                      </div>
                      {activeMatter?.billingType && (
                        <div>
                          <dt className="text-[#667085] font-medium">Fee Arrangement</dt>
                          <dd className="text-[#202A35] font-semibold mt-0.5">{activeMatter.billingType}</dd>
                        </div>
                      )}
                      {activeMatter?.courtName && (
                        <div>
                          <dt className="text-[#667085] font-medium">Court / Venue</dt>
                          <dd className="text-[#202A35] font-semibold mt-0.5">{activeMatter.courtName}</dd>
                        </div>
                      )}
                      {activeMatter?.caseDocketNumber && (
                        <div>
                          <dt className="text-[#667085] font-medium">Court Case Number</dt>
                          <dd className="text-[#06244B] font-mono font-semibold mt-0.5">{activeMatter.caseDocketNumber}</dd>
                        </div>
                      )}
                      {activeMatter?.judge && (
                        <div>
                          <dt className="text-[#667085] font-medium">Assigned Judge</dt>
                          <dd className="text-[#202A35] font-semibold mt-0.5">{activeMatter.judge}</dd>
                        </div>
                      )}
                      {activeMatter?.nextCourtDate && (
                        <div>
                          <dt className="text-[#667085] font-medium">Next Court Date</dt>
                          <dd className="text-[#A4432B] font-semibold mt-0.5">
                            {formatDate(activeMatter.nextCourtDate, { includeTime: !/T00:00:00/.test(activeMatter.nextCourtDate) })}
                          </dd>
                        </div>
                      )}
                    </dl>
                    {activeMatter?.description && (
                      <div className="mt-4 pt-3 border-t border-[#D9D6CF]">
                        <div className="text-[11px] text-[#667085] font-medium mb-1">Matter Summary</div>
                        <p className="text-xs text-[#202A35] leading-relaxed whitespace-pre-wrap">
                          {activeMatter.description}
                        </p>
                      </div>
                    )}
                  </div>

                  {Array.isArray(activeMatter?.upcomingEvents) && activeMatter.upcomingEvents.length > 0 && (
                    <div className="bg-[#F8F9FA] p-4 sm:p-5 rounded-lg border border-[#D9D6CF]">
                      <h3 className="font-serif text-sm font-bold text-[#06244B] mb-3 flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[#A4432B]" />
                        <span>Scheduled Hearings &amp; Events</span>
                      </h3>
                      <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded-lg bg-white overflow-hidden">
                        {activeMatter.upcomingEvents.map((ev) => (
                          <div key={ev.id} className="p-3 flex flex-wrap justify-between items-center gap-2 text-xs">
                            <div>
                              <div className="font-semibold text-[#06244B]">{ev.title}</div>
                              <div className="text-[#667085] mt-0.5">
                                {ev.eventType}
                                {ev.location ? ` • ${ev.location}` : ''}
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-[#A4432B] font-semibold">
                              {new Date(ev.startTime).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'documents' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <h3 className="font-serif text-sm font-bold text-[#06244B]">Matter Documents &amp; Vault</h3>
                    <button
                      type="button"
                      onClick={() => setShowUploadForm((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#A4432B] hover:bg-[#8D3823] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{showUploadForm ? 'Cancel Upload' : 'Upload Document'}</span>
                    </button>
                  </div>

                  {showUploadForm && (
                    <form
                      onSubmit={handleUploadSubmit}
                      className="p-4 bg-[#F8F9FA] border border-[#D9D6CF] rounded-lg space-y-3 text-xs"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold text-[#202A35] mb-1">Document Title</label>
                          <input
                            type="text"
                            value={uploadTitle}
                            onChange={(e) => setUploadTitle(e.target.value)}
                            placeholder="e.g. Medical Bill Summary"
                            className="w-full px-3 py-2 bg-white border border-[#D9D6CF] rounded-lg text-[#202A35] focus:outline-none focus:border-[#06244B]"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[#202A35] mb-1">Category</label>
                          <select
                            value={uploadCategory}
                            onChange={(e) => setUploadCategory(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-[#D9D6CF] rounded-lg text-[#202A35] focus:outline-none focus:border-[#06244B]"
                          >
                            <option value="Client Upload">Client Upload</option>
                            <option value="Evidence">Evidence / Records</option>
                            <option value="Financial">Financial / Tax</option>
                            <option value="Medical">Medical</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-[#202A35] mb-1">
                          Select File * (PDF, DOCX, DOC, JPG, PNG, TXT)
                        </label>
                        <input
                          type="file"
                          required
                          accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                          onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                          className="block w-full text-[#667085] file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-[#D9D6CF] file:text-xs file:font-semibold file:bg-white file:text-[#06244B] hover:file:bg-[#F5F0E5]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={uploading}
                        className="px-4 py-2 bg-[#06244B] hover:bg-[#0B356D] disabled:opacity-60 text-white font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        {uploading ? 'Uploading...' : 'Submit Upload to Attorney'}
                      </button>
                    </form>
                  )}

                  {documentRequests.length > 0 && (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
                      <div className="text-xs font-bold text-amber-900">
                        Requested Documents from Your Legal Team ({documentRequests.length})
                      </div>
                      <div className="space-y-2">
                        {documentRequests.map((reqItem) => (
                          <div
                            key={reqItem.id}
                            className="p-2.5 bg-white border border-amber-200/80 rounded flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-semibold text-[#06244B]">{reqItem.title}</div>
                              {reqItem.description && (
                                <div className="text-[#667085] mt-0.5">{reqItem.description}</div>
                              )}
                              <div className="text-[11px] text-amber-800 mt-0.5">
                                Due: {reqItem.dueDate} • Priority: {reqItem.priority}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setUploadTitle(reqItem.title);
                                setShowUploadForm(true);
                              }}
                              className="px-2.5 py-1 bg-[#A4432B] hover:bg-[#8D3823] text-white rounded text-xs font-semibold cursor-pointer"
                            >
                              Upload Now
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {documents.length === 0 ? (
                    <p className="text-xs text-[#667085] py-6 text-center bg-[#F8F9FA] rounded-lg border border-[#D9D6CF]">
                      No non-privileged documents currently shared for this matter.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded-lg overflow-hidden">
                      {documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3.5 bg-white hover:bg-[#F8F9FA] flex flex-wrap justify-between items-center gap-3 transition-colors"
                        >
                          <div>
                            <div className="text-xs font-semibold text-[#06244B]">{doc.title}</div>
                            <div className="text-xs text-[#667085] mt-0.5">
                              {doc.documentType} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB • Uploaded{' '}
                              {new Date(doc.uploadedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {doc.hasBinaryFile && (
                              <button
                                type="button"
                                onClick={() => handleDownloadDocument(doc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-[#F5F0E5] border border-[#D9D6CF] text-[#06244B] text-xs font-medium rounded cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>Download</span>
                              </button>
                            )}
                            {doc.requiresSignature && !doc.isSigned ? (
                              <button
                                type="button"
                                onClick={() => handleSignDocument(doc.id, doc.title)}
                                className="inline-flex items-center gap-1 px-3 py-1 bg-[#A4432B] hover:bg-[#8D3823] text-white font-semibold text-xs rounded cursor-pointer"
                              >
                                <PenTool className="w-3 h-3" />
                                <span>Sign Now</span>
                              </button>
                            ) : doc.isSigned ? (
                              <span
                                title={doc.signedAt ? `Signed at ${new Date(doc.signedAt).toLocaleString()}` : ''}
                                className="text-xs text-[#287A55] font-semibold"
                              >
                                ✓ Signed{doc.signedBy ? ` by ${doc.signedBy}` : ''}
                              </span>
                            ) : (
                              <span className="text-xs text-[#667085]">Available</span>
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
                  <div className="h-64 overflow-y-auto space-y-3 p-3.5 bg-[#F8F9FA] rounded-lg border border-[#D9D6CF]">
                    {messages.length === 0 ? (
                      <p className="text-xs text-[#667085] text-center py-8">
                        No previous messages on this matter. Use the form below to message your legal team.
                      </p>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3 rounded-lg text-xs max-w-[80%] border ${
                            m.senderType === 'CLIENT'
                              ? 'ml-auto bg-[#06244B] border-[#06244B] text-white'
                              : 'mr-auto bg-white border-[#D9D6CF] text-[#202A35]'
                          }`}
                        >
                          <div
                            className={`font-semibold mb-1 ${
                              m.senderType === 'CLIENT' ? 'text-[#F5F0E5]' : 'text-[#A4432B]'
                            }`}
                          >
                            {m.senderName}
                          </div>
                          <div className="whitespace-pre-wrap">{m.body}</div>
                          <div
                            className={`text-[10px] mt-1 text-right ${
                              m.senderType === 'CLIENT' ? 'text-[#B8C0C4]' : 'text-[#667085]'
                            }`}
                          >
                            {new Date(m.timestamp).toLocaleString([], {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSendMessage} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder="Type a message to your attorney..."
                      disabled={sendingMessage}
                      className="flex-1 bg-white border border-[#D9D6CF] rounded-lg px-3 py-2 text-xs text-[#202A35] placeholder-[#667085] focus:outline-none focus:border-[#06244B]"
                    />
                    <button
                      type="submit"
                      disabled={sendingMessage || !newMessage.trim()}
                      className="px-4 py-2 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      {sendingMessage ? 'Sending...' : 'Send Message'}
                    </button>
                  </form>
                </div>
              )}

              {activeTab === 'invoices' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif text-sm font-bold text-[#06244B]">Client Invoices &amp; Statement</h3>
                    <div className="flex items-center gap-4 text-xs">
                      <span className="text-[#667085]">
                        Total Billed:{' '}
                        <strong className="text-[#06244B] font-mono">${totalBilled.toFixed(2)}</strong>
                      </span>
                      <span className="text-[#667085]">
                        Balance Due:{' '}
                        <strong className="text-[#A4432B] font-mono">${totalBalanceDue.toFixed(2)}</strong>
                      </span>
                    </div>
                  </div>
                  {invoices.length === 0 ? (
                    <p className="text-xs text-[#667085] py-6 text-center bg-[#F8F9FA] rounded-lg border border-[#D9D6CF]">
                      No issued invoices currently available for your account.
                    </p>
                  ) : (
                    <div className="border border-[#D9D6CF] rounded-lg overflow-x-auto">
                      <table className="min-w-full divide-y divide-[#D9D6CF] text-xs">
                        <thead className="bg-[#F8F9FA] text-[#667085]">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-semibold">Invoice #</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Matter</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Issue Date</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Due Date</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Total Amount</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Balance Due</th>
                            <th className="px-4 py-2.5 text-center font-semibold">Status</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D9D6CF] bg-white text-[#202A35]">
                          {invoices.map((inv) => (
                            <tr key={inv.id} className="hover:bg-[#F8F9FA]">
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#06244B]">
                                {inv.invoiceNumber}
                              </td>
                              <td className="px-4 py-2.5">{inv.matterNumber}</td>
                              <td className="px-4 py-2.5">{inv.issueDate}</td>
                              <td className="px-4 py-2.5">{inv.dueDate}</td>
                              <td className="px-4 py-2.5 text-right font-mono">${inv.totalAmount.toFixed(2)}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-[#06244B]">
                                ${inv.balanceDue.toFixed(2)}
                              </td>
                              <td className="px-4 py-2.5 text-center">
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#A4432B]/10 text-[#A4432B] border border-[#A4432B]/25">
                                  {inv.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {inv.balanceDue > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => handleInquireInvoice(inv)}
                                    className="px-2.5 py-1 rounded border border-[#D9D6CF] bg-white hover:bg-[#F5F0E5] text-[#06244B] font-semibold cursor-pointer"
                                  >
                                    Inquire
                                  </button>
                                ) : (
                                  <span className="text-[#287A55] font-semibold">Settled</span>
                                )}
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif text-sm font-bold text-[#06244B]">Recorded Payment History</h3>
                    <span className="text-xs text-[#667085]">
                      Total Paid:{' '}
                      <strong className="text-[#287A55] font-mono">${totalPaid.toFixed(2)}</strong>
                    </span>
                  </div>
                  {payments.length === 0 ? (
                    <p className="text-xs text-[#667085] py-6 text-center bg-[#F8F9FA] rounded-lg border border-[#D9D6CF]">
                      No payment records posted for your account.
                    </p>
                  ) : (
                    <div className="border border-[#D9D6CF] rounded-lg overflow-x-auto">
                      <table className="min-w-full divide-y divide-[#D9D6CF] text-xs">
                        <thead className="bg-[#F8F9FA] text-[#667085]">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-semibold">Reference #</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Invoice #</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Matter</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Method</th>
                            <th className="px-4 py-2.5 text-left font-semibold">Date</th>
                            <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                            <th className="px-4 py-2.5 text-center font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D9D6CF] bg-white text-[#202A35]">
                          {payments.map((p) => (
                            <tr key={p.id} className="hover:bg-[#F8F9FA]">
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#06244B]">
                                {p.referenceNumber}
                              </td>
                              <td className="px-4 py-2.5 font-mono">{p.invoiceNumber || '—'}</td>
                              <td className="px-4 py-2.5">{p.matterNumber || '—'}</td>
                              <td className="px-4 py-2.5">{p.paymentMethod}</td>
                              <td className="px-4 py-2.5">{p.paymentDate}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-[#287A55]">
                                ${p.amount.toFixed(2)}
                              </td>
                              <td className="px-4 py-2.5 text-center font-semibold text-[#287A55]">{p.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
        )}
      </main>

      {/* Firm Footer */}
      <footer className="border-t border-[#D9D6CF] py-4 px-4 sm:px-6 text-xs text-[#667085] bg-[#F5F0E5]/50">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2 text-center sm:text-left">
          <div>
            <span className="font-semibold text-[#06244B]">
              {branding?.firmName || 'HEUGLY & BLUDWORTH'}
            </span>
            {branding?.primaryPhone ? ` • ${branding.primaryPhone}` : ''}
            {branding?.primaryEmail ? ` • ${branding.primaryEmail}` : ''}
          </div>
          <div className="flex items-center gap-1.5 text-[#06244B] font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-[#287A55]" />
            <span>Utah RPC 1.6 Privileged &amp; Isolated Client Session</span>
          </div>
        </div>
      </footer>
      </div>

      {signModalDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-[#D9D6CF] bg-white p-5 sm:p-6 text-[#202A35] shadow-2xl">
            <h3 className="font-serif text-lg font-bold text-[#06244B]">Electronic Signature Confirmation</h3>
            <p className="mt-1 text-xs text-[#667085]">
              Signing document: <span className="font-semibold text-[#A4432B]">{signModalDoc.title}</span>
            </p>
            <form onSubmit={handleConfirmSignDocument} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#202A35] mb-1">Full Legal Name</label>
                <input
                  type="text"
                  value={signerNameInput}
                  onChange={(e) => setSignerNameInput(e.target.value)}
                  placeholder="Enter your full legal name"
                  className="w-full rounded-lg border border-[#D9D6CF] bg-white px-3 py-2 text-sm text-[#202A35] focus:border-[#06244B] focus:outline-none"
                  autoFocus
                  disabled={signingBusy}
                />
              </div>
              {signError && (
                <p className="text-xs text-[#B42318] bg-[#B42318]/10 border border-[#B42318]/30 rounded px-3 py-2">
                  {signError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
                <button
                  type="button"
                  onClick={() => {
                    setSignModalDoc(null);
                    setSignError('');
                  }}
                  disabled={signingBusy}
                  className="px-3.5 py-2 rounded-lg border border-[#D9D6CF] text-xs font-medium text-[#202A35] hover:bg-[#F5F0E5] disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={signingBusy}
                  className="px-4 py-2 rounded-lg bg-[#A4432B] hover:bg-[#8D3823] text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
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
