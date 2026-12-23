import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AUTH_NOTICE_STORAGE_KEY } from '../../../services/apiClient';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  Scale,
  ArrowRight,
  CheckCircle2,
  Building,
  UserCheck,
  KeyRound,
  ShieldAlert,
  ArrowLeft
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { authService } from '../../../services/authService';
import { useToast } from '../../../components/ui/Toast';
import { Button } from '../../../components/ui/Button';
import { MfaStep } from '../components/MfaStep';

/** Accounts of the local quick login, from frontend/.env.development.local. See .env.example. Never write passwords here. */
function readQuickLogins() {
  try {
    const accounts = JSON.parse(import.meta.env.VITE_DEV_QUICK_LOGIN || '[]');
    return Array.isArray(accounts) ? accounts.filter((a) => a?.email && a?.password) : [];
  } catch {
    console.warn('VITE_DEV_QUICK_LOGIN is not valid JSON, so the quick login is hidden.');
    return [];
  }
}

const DEV_QUICK_LOGIN_ROLES = import.meta.env.DEV ? readQuickLogins() : [];

export function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const { addToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotSentMessage, setForgotSentMessage] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [mfa, setMfa] = useState(null); // { token, enroll } while the authenticator step is open

  const openForgotModal = () => {
    setForgotEmail(email || '');
    setForgotSentMessage('');
    setForgotError('');
    setIsForgotOpen(true);
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setForgotError('');
    setForgotSentMessage('');
    if (!forgotEmail.trim()) {
      setForgotError('Please enter your work email address.');
      return;
    }
    setForgotSubmitting(true);
    try {
      const res = await authService.forgotPassword(forgotEmail.trim());
      if (res?.emailConfigured === false || res?.emailSent === false) {
        const errMsg =
          res?.message ||
          'Email delivery is not configured on this server. Password reset email was not sent.';
        setForgotError(errMsg);
        addToast(errMsg, 'warning');
      } else {
        const msg =
          res?.message ||
          'If an active account exists with that email, a password reset link has been dispatched.';
        setForgotSentMessage(msg);
        addToast(msg, 'success');
      }
    } catch (err) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Unable to process password reset request.';
      setForgotError(msg);
      addToast(msg, 'error');
    } finally {
      setForgotSubmitting(false);
    }
  };

  useEffect(() => {
    try {
      const notice = sessionStorage.getItem(AUTH_NOTICE_STORAGE_KEY);
      if (notice) {
        setSessionNotice(notice);
        sessionStorage.removeItem(AUTH_NOTICE_STORAGE_KEY);
        addToast(notice, 'warning');
      }
    } catch {}
  }, [addToast]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) {
      addToast('Please enter your work email and password.', 'error');
      return;
    }

    await signIn(email, password);
  };

  const signIn = async (withEmail, withPassword) => {
    setSubmitting(true);
    try {
      const res = await login(withEmail, withPassword);
      if (res.mfa) setMfa(res.mfa);
      else if (res.success) openWorkspace(res.user);
      else addToast(res.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openWorkspace = (user) => {
    addToast(`Signed in successfully as ${user.name} (${user.title || user.role}).`, 'success');
    navigate('/dashboard');
  };

  const handleQuickRoleLogin = async (account) => {
    if (submitting) return;
    setEmail(account.email);
    setPassword(account.password);
    await signIn(account.email, account.password);
  };

  return (
    <div className="min-h-screen w-full md:h-screen md:overflow-hidden flex flex-col md:flex-row bg-[#F8F9FA] select-none">
      {/* LEFT PANEL: Deep Navy Brand Showcase (Full Height 100vh - Zero Gap) */}
      <div className="hidden md:flex md:w-[40%] lg:w-[36%] xl:w-[33%] bg-[#06244B] text-white flex-col justify-between p-6 lg:p-8 relative overflow-hidden flex-shrink-0 h-full self-stretch">
        {/* Subtle decorative background circles */}
        <div className="absolute -right-16 -bottom-16 w-64 h-64 rounded-full bg-white/[0.03] pointer-events-none" />
        <div className="absolute -left-12 -top-12 w-48 h-48 rounded-full bg-[#A4432B]/15 pointer-events-none" />

        {/* Top: Firm Identity */}
        <div className="relative z-10 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#A4432B] flex items-center justify-center font-serif font-bold text-white text-lg shadow-md border border-white/10 flex-shrink-0">
              HB
            </div>
            <div>
              <h1 className="font-serif font-bold text-base tracking-wider text-[#F5F0E5] leading-tight">
                HEUGLY &amp; BLUDWORTH
              </h1>
              <span className="text-[10px] tracking-widest text-[#B8C0C4] font-semibold uppercase block mt-0.5">
                ATTORNEYS AT LAW • SALT LAKE CITY
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px] font-semibold text-[#F5F0E5]">
              <Scale className="w-3 h-3 text-[#A4432B]" />
              <span>Legal Management SaaS</span>
            </div>
            <h2 className="font-serif font-bold text-xl lg:text-2xl text-white leading-snug">
              Integrated Practice &amp; Litigation Workspace
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Confidential workspace for firm attorneys, litigation paralegals, and IOLTA fiduciary accounting.
            </p>
          </div>

          <div className="space-y-2.5 pt-1 text-xs text-slate-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Nine Practice Area Case Dockets</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Utah RPC 1.7 Conflict Clearance Workflow</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Native Double-Entry General Ledger &amp; Trust</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Strict Role-Based Multi-User Privilege Access</span>
            </div>
          </div>
        </div>

        {/* Bottom: Utah RPC 1.6 Privileged Badge */}
        <div className="pt-4 border-t border-white/10 relative z-10 flex-shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>Utah RPC 1.6 Privileged &amp; Confidential Work Product</span>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: Centered Form Card (Responsive Scroll on Mobile) */}
      <div className="flex-1 h-full min-h-screen md:min-h-0 overflow-y-auto flex flex-col justify-between items-center p-4 sm:p-6 lg:p-8 w-full bg-[#F8F9FA]">
        {/* Mobile Header (Only visible on small mobile screens) */}
        <div className="w-full flex items-center justify-between md:hidden pb-2 border-b border-slate-200 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#A4432B] flex items-center justify-center font-serif font-bold text-white text-xs">
              HB
            </div>
            <span className="font-serif font-bold text-xs tracking-wide text-[#06244B]">
              HEUGLY &amp; BLUDWORTH
            </span>
          </div>
          <span className="text-[10px] font-mono font-bold bg-[#06244B] text-white px-2 py-0.5 rounded">
            PORTAL
          </span>
        </div>

        {/* Static Centered Form Card (Fits cleanly in 100vh) */}
        <div className="w-full max-w-lg my-auto">
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-lg p-5 sm:p-6 space-y-4">
            {/* Heading */}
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
                Staff &amp; Attorney Sign In
              </h2>
              <p className="text-xs text-[#667085]">
                Enter your firm work email and password to access the staff workspace.
              </p>
            </div>

            {sessionNotice && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
              >
                <ShieldAlert className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <span>{sessionNotice}</span>
              </div>
            )}

            {mfa && (
              <MfaStep
                mfa={mfa}
                onSignedIn={openWorkspace}
                onCancel={(message) => {
                  setMfa(null);
                  setPassword('');
                  if (message) addToast(message, 'error');
                }}
              />
            )}

            {/* Login Form */}
            {!mfa && (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                  Work Email Address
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
                    placeholder="attorney@utahslawyers.com"
                    className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] placeholder-slate-400 focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B] transition-all shadow-xs"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgotModal}
                    className="text-[11px] text-[#A4432B] hover:underline font-semibold cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="block w-full pl-9 pr-9 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B] transition-all shadow-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-[#A4432B] focus:ring-[#A4432B] border-slate-300 cursor-pointer"
                  />
                  <span className="text-[11px] text-[#475467]">Remember this workstation (30 days)</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>{submitting ? 'Authenticating...' : 'Sign In to Firm Workspace'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
            )}

            {/* Dev-Only Quick Login (Excluded from Production Builds) */}
            {import.meta.env.DEV && !mfa && DEV_QUICK_LOGIN_ROLES.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                    Local Testing Quick Login
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    Dev Only
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {DEV_QUICK_LOGIN_ROLES.map((account) => (
                    <button
                      key={account.email}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickRoleLogin(account)}
                      className="text-left px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#06244B]/5 hover:border-[#06244B]/40 disabled:opacity-60 transition-all cursor-pointer"
                    >
                      <span className="block text-[10px] font-bold uppercase tracking-wide text-[#A4432B] truncate">
                        {account.role}
                      </span>
                      <span className="block text-[11px] font-semibold text-[#06244B] truncate">
                        {account.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Separate Client Portal Navigation */}
            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#475467]">Are you a firm client?</span>
              <button
                type="button"
                onClick={() => navigate('/portal/login')}
                className="inline-flex items-center gap-1 font-semibold text-[#06244B] hover:text-[#A4432B] hover:underline cursor-pointer"
              >
                <span>Go to Client Portal Sign In</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Static Bottom Security Watermark */}
        <div className="w-full text-center py-1 text-[10px] text-[#667085] flex-shrink-0">
          <span>Protected by 256-Bit SSL Encryption • Role-Based Practice Access Controls</span>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {isForgotOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl p-5 max-w-md w-full border border-slate-200 shadow-2xl space-y-3 text-xs">
            <h3 className="font-serif font-bold text-base text-[#06244B]">Reset Your Password</h3>
            {forgotSentMessage ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-[#287A55]/10 border border-[#287A55]/30 text-[#287A55] flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{forgotSentMessage}</span>
                </div>
                <div className="flex justify-end pt-1">
                  <Button size="sm" variant="primary" onClick={() => setIsForgotOpen(false)}>
                    Back to Sign In
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-3">
                <p className="text-[#475467] leading-relaxed">
                  Enter your work email address. If your account is active, we will send a single-use password reset link valid for 1 hour.
                </p>
                {forgotError && (
                  <div className="p-2.5 rounded-lg bg-[#B42318]/10 border border-[#B42318]/30 text-[#B42318]">
                    {forgotError}
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
                    Work Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="attorney@utahslawyers.com"
                      className="block w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-[#101828] focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B]"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsForgotOpen(false)}
                    disabled={forgotSubmitting}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="primary" disabled={forgotSubmitting}>
                    {forgotSubmitting ? 'Sending Link...' : 'Send Reset Link'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
