import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';

export function ClientLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [mode, setMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('resetToken') ? 'reset' : 'login';
  }); // 'login' | 'forgot' | 'reset'
  const [resetToken, setResetToken] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('resetToken') || '';
  });
  const [newAccessCode, setNewAccessCode] = useState('');
  const [branding, setBranding] = useState(null);

  const apiBase = apiClient.getBaseUrl().replace(/\/+$/, '');

  useEffect(() => {
    fetch(`${apiBase}/portal/branding`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.success && res?.data) {
          setBranding(res.data);
        }
      })
      .catch(() => {});
  }, [apiBase]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!accessCode || accessCode.trim().length < 6) {
      setError('Portal Access Code / Password (minimum 6 characters) is required.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/portal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), accessCode: accessCode.trim() }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || data.message || 'Login failed. Please verify credentials.');
      }

      localStorage.setItem('clientPortalToken', data.data.token);
      localStorage.setItem('clientPortalUser', JSON.stringify(data.data.client));
      navigate('/portal/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/portal/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Unable to submit reset request.');
      }
      setNotice(data.data?.message || 'Reset request recorded. Contact your legal team or use your reset token.');
      setMode('reset');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/portal/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken.trim(), newAccessCode: newAccessCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to reset access code.');
      }
      setNotice('Portal password updated. You may now sign in.');
      setMode('login');
      setResetToken('');
      setNewAccessCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full md:h-screen md:overflow-hidden flex flex-col md:flex-row bg-[#F8F9FA] select-none">
      {/* LEFT PANEL: Deep Navy Brand Showcase (Matches Firm Workspace Login) */}
      <div className="hidden md:flex md:w-[40%] lg:w-[36%] xl:w-[33%] bg-[#06244B] text-white flex-col justify-between p-6 lg:p-8 relative overflow-hidden flex-shrink-0 h-full self-stretch">
        <div className="absolute -right-16 -bottom-16 w-64 h-64 rounded-full bg-white/[0.03] pointer-events-none" />
        <div className="absolute -left-12 -top-12 w-48 h-48 rounded-full bg-[#A4432B]/15 pointer-events-none" />

        <div className="relative z-10 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#A4432B] flex items-center justify-center font-serif font-bold text-white text-lg shadow-md border border-white/10 flex-shrink-0">
              HB
            </div>
            <div>
              <h1 className="font-serif font-bold text-base tracking-wider text-[#F5F0E5] leading-tight">
                {branding?.firmName || 'HEUGLY & BLUDWORTH'}
              </h1>
              <span className="text-[10px] tracking-widest text-[#B8C0C4] font-semibold uppercase block mt-0.5">
                {branding?.tagline || 'ATTORNEYS AT LAW • SALT LAKE CITY'}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px] font-semibold text-[#F5F0E5]">
              <Scale className="w-3 h-3 text-[#A4432B]" />
              <span>Independent Client Portal</span>
            </div>
            <h2 className="font-serif font-bold text-xl lg:text-2xl text-white leading-snug">
              Secure Client Case &amp; Document Portal
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Dedicated encrypted access for Heugly &amp; Bludworth clients to track case milestones, share records, and sign engagements.
            </p>
          </div>

          <div className="space-y-2.5 pt-1 text-xs text-slate-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Real-Time Matter Status &amp; Stage Progress</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Encrypted Document Upload &amp; Download</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Direct Attorney &amp; Legal Team Messaging</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Electronic Signatures, Invoices &amp; Payments</span>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-white/10 relative z-10 flex-shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>Utah RPC 1.6 Strictly Isolated Client Access</span>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: Centered White Form Card */}
      <div className="flex-1 h-full min-h-screen md:min-h-0 overflow-y-auto flex flex-col justify-between items-center p-4 sm:p-6 lg:p-8 w-full bg-[#F8F9FA]">
        {/* Mobile Header */}
        <div className="w-full flex items-center justify-between md:hidden pb-2 border-b border-slate-200 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#A4432B] flex items-center justify-center font-serif font-bold text-white text-xs">
              HB
            </div>
            <span className="font-serif font-bold text-xs tracking-wide text-[#06244B]">
              {branding?.firmName || 'HEUGLY & BLUDWORTH'}
            </span>
          </div>
          <span className="text-[10px] font-mono font-bold bg-[#06244B] text-white px-2 py-0.5 rounded">
            CLIENT PORTAL
          </span>
        </div>

        <div className="w-full max-w-lg my-auto">
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-lg p-5 sm:p-6 space-y-4">
            <div>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 text-[11px] text-[#667085] hover:text-[#06244B] font-medium mb-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Return to Firm Overview</span>
              </button>
              <h2 className="font-serif font-bold text-2xl text-[#06244B]">
                {mode === 'login'
                  ? 'Client Secure Access'
                  : mode === 'forgot'
                  ? 'Reset Portal Access Code'
                  : 'Confirm New Access Code'}
              </h2>
              <p className="text-xs text-[#667085] mt-0.5">
                Log in to view your legal matters, exchange messages with your attorney, upload documents, and review invoices.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 px-3 py-2.5 text-xs text-[#B42318] font-medium"
              >
                {error}
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="rounded-lg border border-[#287A55]/30 bg-[#287A55]/10 px-3 py-2.5 text-xs text-[#287A55] font-medium"
              >
                {notice}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                    Client Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="client@example.com"
                      className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] placeholder-slate-400 focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B] transition-all shadow-xs"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054]">
                      Portal Access Code / Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('forgot');
                      }}
                      className="text-[11px] text-[#A4432B] hover:underline font-semibold cursor-pointer"
                    >
                      Forgot Access Code?
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showAccessCode ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="Enter 6+ character PIN / password"
                      className="block w-full pl-9 pr-9 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] placeholder-slate-400 focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B] transition-all shadow-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccessCode(!showAccessCode)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Toggle access code visibility"
                    >
                      {showAccessCode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>{loading ? 'Authenticating...' : 'Sign In to Client Portal'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                    Registered Client Email
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="client@example.com"
                      className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] placeholder-slate-400 focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-md transition-all cursor-pointer"
                >
                  {loading ? 'Submitting...' : 'Request Access Reset'}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="w-full text-xs text-[#667085] hover:text-[#06244B] font-medium cursor-pointer"
                >
                  Back to Sign In
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleReset} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                    Reset Token
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                    New Access Code (min 6 chars)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newAccessCode}
                      onChange={(e) => setNewAccessCode(e.target.value)}
                      className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-md transition-all cursor-pointer"
                >
                  {loading ? 'Updating...' : 'Update Access Code'}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="w-full text-xs text-[#667085] hover:text-[#06244B] font-medium cursor-pointer"
                >
                  Back to Sign In
                </button>
              </form>
            )}

            <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#475467]">Firm attorney or staff member?</span>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="inline-flex items-center gap-1 font-semibold text-[#06244B] hover:text-[#A4432B] hover:underline cursor-pointer"
                >
                  <span>Sign in to Staff Workspace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {(branding?.primaryPhone || branding?.primaryEmail) && (
                <p className="text-[11px] text-[#667085] text-center pt-1">
                  Need assistance? Contact our office
                  {branding?.primaryPhone ? (
                    <>
                      {' '}at <span className="font-semibold text-[#06244B]">{branding.primaryPhone}</span>
                    </>
                  ) : null}
                  {branding?.primaryEmail ? (
                    <>
                      {' '}({branding.primaryEmail})
                    </>
                  ) : null}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="w-full text-center py-1 text-[10px] text-[#667085] flex-shrink-0">
          <span>Protected by 256-Bit SSL Encryption • Strictly Isolated Client Portal Access</span>
        </div>
      </div>
    </div>
  );
}
export default ClientLogin;
