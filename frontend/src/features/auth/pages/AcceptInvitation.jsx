import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { authService } from '../../../services/authService';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';

const PASSWORD_RULES = [
  { id: 'len', label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { id: 'upper', label: 'At least 1 uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'At least 1 lowercase letter', test: (p) => /[a-z]/.test(p) },
  { id: 'digit', label: 'At least 1 number', test: (p) => /[0-9]/.test(p) },
  {
    id: 'special',
    label: 'At least 1 special character',
    test: (p) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(p),
  },
];

const REASON_MESSAGES = {
  INVALID: 'This invitation link is invalid or malformed. Request a new invitation from your Super Admin.',
  EXPIRED: 'This invitation link has expired. Request a new single-use invitation from your Super Admin.',
  REVOKED: 'This invitation has been revoked and can no longer be used.',
  USED: 'This single-use invitation has already been used. Please sign in with your password.',
};

export function AcceptInvitation() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const token = useMemo(() => (searchParams.get('token') || '').trim(), [searchParams]);

  const [checking, setChecking] = useState(true);
  const [validation, setValidation] = useState({ valid: false, reason: 'INVALID' });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!token) {
        if (active) {
          setValidation({ valid: false, reason: 'INVALID' });
          setChecking(false);
        }
        return;
      }
      try {
        const res = await authService.validateInvitation(token);
        if (active) {
          setValidation(res || { valid: false, reason: 'INVALID' });
        }
      } catch {
        if (active) {
          setValidation({ valid: false, reason: 'INVALID' });
        }
      } finally {
        if (active) setChecking(false);
      }
    }
    verify();
    return () => {
      active = false;
    };
  }, [token]);

  const allRulesMet = PASSWORD_RULES.every((r) => r.test(newPassword));
  const passwordsMatch = Boolean(newPassword && newPassword === confirmPassword);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!allRulesMet) {
      addToast('Please satisfy all password complexity requirements.', 'error');
      return;
    }
    if (!passwordsMatch) {
      addToast('Passwords do not match.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await authService.acceptInvitation(token, newPassword);
      setCompleted(true);
      setNewPassword('');
      setConfirmPassword('');
      addToast('Password set successfully. Existing sessions have been invalidated.', 'success');
    } catch (err) {
      const code = err?.code || '';
      if (code === 'INVITATION_EXPIRED') {
        setValidation({ valid: false, reason: 'EXPIRED' });
      } else if (code === 'INVITATION_REVOKED') {
        setValidation({ valid: false, reason: 'REVOKED' });
      } else if (code === 'INVITATION_USED' || code === 'INVITATION_ALREADY_CONSUMED') {
        setValidation({ valid: false, reason: 'USED' });
      }
      addToast(err?.message || 'Unable to accept invitation.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] px-4 py-10">
      <div className="w-full max-w-md bg-white border border-[#D9D6CF] rounded-xl shadow-sm overflow-hidden">
        <div className="bg-[#06244B] px-6 py-5 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#A4432B] flex items-center justify-center font-serif font-bold text-base">
            HB
          </div>
          <div>
            <h1 className="font-serif font-bold text-base tracking-wide text-[#F5F0E5]">
              HEUGLY &amp; BLUDWORTH
            </h1>
            <p className="text-[11px] uppercase tracking-wider text-[#B8C0C4]">
              Single-Use Account Password Setup
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {checking && (
            <div className="text-sm text-[#4A5568] text-center py-6">
              Verifying single-use invitation...
            </div>
          )}

          {!checking && completed && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-emerald-900">
                  <p className="font-semibold">Password Updated &amp; Sessions Invalidated</p>
                  <p className="text-xs mt-1">
                    Your password has been securely configured and this single-use invitation has been consumed.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                className="w-full"
                onClick={() => navigate('/login')}
              >
                Proceed to Sign In
              </Button>
            </div>
          )}

          {!checking && !completed && !validation.valid && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-red-700 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-red-900">
                  <p className="font-semibold">
                    Invitation {validation.reason === 'EXPIRED' ? 'Expired' : validation.reason === 'REVOKED' ? 'Revoked' : validation.reason === 'USED' ? 'Already Used' : 'Invalid'}
                  </p>
                  <p className="text-xs mt-1">
                    {REASON_MESSAGES[validation.reason] || REASON_MESSAGES.INVALID}
                  </p>
                </div>
              </div>
              <Link
                to="/login"
                className="block text-center text-xs font-semibold text-[#06244B] hover:underline"
              >
                Return to Sign In
              </Link>
            </div>
          )}

          {!checking && !completed && validation.valid && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="p-3 rounded-lg bg-[#F5F0E5] border border-[#D9D6CF] flex items-center gap-2 text-xs text-[#06244B]">
                <ShieldCheck className="w-4 h-4 text-[#A4432B] flex-shrink-0" />
                <span>Verified single-use invitation. Set your new password below.</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new strong password"
                    className="w-full pl-9 pr-9 py-2 text-sm border border-[#D9D6CF] rounded-md focus:outline-none focus:border-[#06244B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-[#D9D6CF] rounded-md focus:outline-none focus:border-[#06244B]"
                  />
                </div>
                {confirmPassword && !passwordsMatch && (
                  <p className="text-[11px] text-red-600 mt-1">Passwords do not match.</p>
                )}
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <p className="text-[11px] font-semibold text-[#06244B] uppercase">Password Requirements</p>
                {PASSWORD_RULES.map((rule) => {
                  const ok = rule.test(newPassword);
                  return (
                    <div key={rule.id} className={`text-xs flex items-center gap-1.5 ${ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 ${ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                      <span>{rule.label}</span>
                    </div>
                  );
                })}
              </div>

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={submitting || !allRulesMet || !passwordsMatch}
              >
                {submitting ? 'Setting Password...' : 'Set Password & Activate'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
