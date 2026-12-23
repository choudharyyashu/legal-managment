import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { authService } from '../../../services/authService';

/** Second step of the sign-in: asks for the authenticator code and, the first time, shows the key to add to the app. */
export function MfaStep({ mfa, onSignedIn, onCancel }) {
  const { submitMfaCode } = useAuth();
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!mfa.enroll) return undefined;
    let active = true;
    authService
      .startMfaEnrollment(mfa.token)
      .then((data) => active && setSetup(data))
      .catch((err) => active && onCancel(err?.message || 'The authenticator setup could not be started.'));
    return () => {
      active = false;
    };
    // The key is created once for this sign-in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mfa.token, mfa.enroll]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    const res = await submitMfaCode(mfa.token, code, mfa.enroll);
    if (res.success) {
      onSignedIn(res.user);
      return;
    }
    setSubmitting(false);
    setCode('');
    if (res.code === 'MFA_SIGN_IN_EXPIRED') onCancel(res.message);
    else setError(res.message);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-[#344054]">
        <ShieldCheck className="w-4 h-4 text-[#06244B] flex-shrink-0 mt-0.5" />
        <span>
          {mfa.enroll
            ? 'Your firm requires an authenticator app. Add this key to Google Authenticator, Microsoft Authenticator or 1Password, then enter the code it shows.'
            : 'Enter the 6-digit code from your authenticator app.'}
        </span>
      </div>

      {mfa.enroll && (
        <div>
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">Setup key</span>
          <code className="block w-full break-all select-all rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-[#101828]">
            {setup?.secret || 'Creating your key...'}
          </code>
          {setup?.otpauthUrl && (
            <a href={setup.otpauthUrl} className="mt-1 inline-block text-[11px] font-semibold text-[#A4432B] hover:underline">
              Open in the authenticator app on this device
            </a>
          )}
        </div>
      )}

      <div>
        <label htmlFor="mfa-code" className="block text-[11px] font-bold uppercase tracking-wider text-[#344054] mb-1">
          Authenticator code
        </label>
        <input
          id="mfa-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          aria-describedby={error ? 'mfa-error' : undefined}
          className="block w-full px-3 py-2 text-center font-mono text-lg tracking-widest bg-white border border-slate-300 rounded-lg text-[#101828] focus:outline-none focus:border-[#06244B] focus:ring-1 focus:ring-[#06244B]"
        />
        {error && (
          <p id="mfa-error" role="alert" className="mt-1 text-xs text-[#B42318]">
            {error}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={submitting || code.length !== 6 || (mfa.enroll && !setup)}
        className="w-full py-2.5 px-4 bg-[#A4432B] hover:bg-[#8D3823] disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-md transition-all cursor-pointer"
      >
        {submitting ? 'Checking...' : 'Confirm and sign in'}
      </button>
      <div className="flex items-center justify-between gap-3 text-[11px] text-[#667085]">
        <button type="button" onClick={() => onCancel()} className="font-semibold text-[#06244B] hover:underline cursor-pointer">
          Back to password
        </button>
        {!mfa.enroll && <span>Lost your phone? Ask a Super Admin to reset it.</span>}
      </div>
    </form>
  );
}
