import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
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

export function ResetPassword() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const token = useMemo(() => (searchParams.get('token') || '').trim(), [searchParams]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const allRulesPass = PASSWORD_RULES.every((rule) => rule.test(newPassword));
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!token) {
      setErrorMessage('Reset token is missing from this link. Please request a new password reset email.');
      return;
    }
    if (!allRulesPass) {
      setErrorMessage('Please satisfy all password complexity requirements.');
      return;
    }
    if (!passwordsMatch) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.resetPassword(token, newPassword);
      setCompleted(true);
      addToast('Password reset successful. You can now sign in with your new password.', 'success');
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Reset link is invalid or has expired. Please request a new reset email.';
      setErrorMessage(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F2EB] flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-xl max-w-md w-full p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-[#E4E7EC] pb-4">
          <div className="w-10 h-10 rounded-lg bg-[#06244B] text-white flex items-center justify-center flex-shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-serif font-bold text-lg text-[#06244B]">Reset Staff Password</h1>
            <p className="text-xs text-[#667085]">Heugly &amp; Bludworth Legal Practice Management</p>
          </div>
        </div>

        {!token ? (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-[#B42318]/10 border border-[#B42318]/30 text-[#B42318] text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>Invalid or missing reset token. Request a new password reset email from the sign-in page.</span>
            </div>
            <Link to="/login">
              <Button variant="primary" className="w-full">
                Back to Sign In
              </Button>
            </Link>
          </div>
        ) : completed ? (
          <div className="space-y-4 text-center py-2">
            <CheckCircle2 className="w-12 h-12 text-[#287A55] mx-auto" />
            <h2 className="font-serif font-bold text-base text-[#06244B]">Password Updated</h2>
            <p className="text-xs text-[#475467]">
              Your password has been updated and all prior sessions were securely invalidated.
            </p>
            <Button variant="primary" className="w-full" onClick={() => navigate('/login')}>
              Sign In with New Password
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div className="p-3 rounded-lg bg-[#B42318]/10 border border-[#B42318]/30 text-[#B42318] text-xs flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#06244B] mb-1">New Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-9 pr-9 py-2 text-sm border border-[#D9D6CF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#06244B]/20"
                  placeholder="Enter strong password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#06244B]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#06244B] mb-1">Confirm New Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-[#D9D6CF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#06244B]/20"
                  placeholder="Re-enter password"
                  required
                />
              </div>
            </div>

            <div className="bg-[#F8F7F4] p-3 rounded-lg border border-[#E4E7EC] space-y-1.5">
              {PASSWORD_RULES.map((rule) => {
                const ok = rule.test(newPassword);
                return (
                  <div
                    key={rule.id}
                    className={`text-[11px] flex items-center gap-1.5 ${ok ? 'text-[#287A55]' : 'text-[#667085]'}`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{rule.label}</span>
                  </div>
                );
              })}
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={submitting || !allRulesPass || !passwordsMatch}>
              {submitting ? 'Updating Password...' : 'Reset Password'}
            </Button>

            <div className="text-center">
              <Link to="/login" className="text-xs text-[#9A3B26] hover:underline font-medium">
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
