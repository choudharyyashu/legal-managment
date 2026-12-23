import React, { useState, useEffect } from 'react';
import { ShieldCheck, Key, Copy, CheckCircle2, Smartphone, ShieldOff } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { authService } from '../../../services/authService';

export function MfaSetupModal({ isOpen, onClose, userName = 'Authenticated User' }) {
  const { addToast } = useToast();
  const [step, setStep] = useState(1); // 1: Loading/Secret, 2: Verify TOTP, 3: Active
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [secretKey, setSecretKey] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [authCode, setAuthCode] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setAuthCode('');
    authService
      .getMfaStatus()
      .then(async (status) => {
        if (!active) return;
        const enabled = Boolean(status?.mfaEnabled);
        setMfaEnabled(enabled);
        if (enabled) {
          setStep(3);
        } else {
          const setup = await authService.setupMfa();
          if (!active) return;
          setSecretKey(setup?.secret || '');
          setOtpauthUrl(setup?.otpauthUrl || '');
          setStep(1);
        }
      })
      .catch((err) => {
        if (active) {
          addToast(err?.response?.data?.error?.message || err?.message || 'Failed to initialize TOTP setup.', 'error');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, addToast]);

  const handleCopySecret = () => {
    if (!secretKey) return;
    navigator.clipboard?.writeText(secretKey);
    setCopiedKey(true);
    addToast('Base32 TOTP secret copied to clipboard.', 'info');
    setTimeout(() => setCopiedKey(false), 2500);
  };

  const handleCopyUri = () => {
    if (!otpauthUrl) return;
    navigator.clipboard?.writeText(otpauthUrl);
    setCopiedUri(true);
    addToast('otpauth:// provisioning URI copied to clipboard.', 'info');
    setTimeout(() => setCopiedUri(false), 2500);
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (authCode.length !== 6) {
      addToast('Please enter the exact 6-digit verification code from your authenticator app.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await authService.verifyAndEnableMfa(authCode);
      setMfaEnabled(true);
      setAuthCode('');
      setStep(3);
      addToast('Authenticator verified via RFC 6238 TOTP. MFA is now enabled on your account.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Invalid 6-digit TOTP code.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisableMfa = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await authService.disableMfa(authCode);
      setMfaEnabled(false);
      const setup = await authService.setupMfa();
      setSecretKey(setup?.secret || '');
      setOtpauthUrl(setup?.otpauthUrl || '');
      setAuthCode('');
      setStep(1);
      addToast('Multi-Factor Authentication disabled for this account.', 'info');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to disable MFA.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Multi-Factor Authentication (RFC 6238 TOTP)"
      subtitle={`Hardware / Authenticator App Setup for ${userName}`}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        {loading ? (
          <div className="py-8 text-center text-[#667085]">Generating server-backed TOTP secret...</div>
        ) : (
          <>
            {step === 1 && (
              <div className="space-y-4">
                <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded text-[#06244B]">
                  <span className="font-bold flex items-center gap-1.5 text-sm mb-1">
                    <Smartphone className="w-4 h-4 text-[#A4432B]" />
                    Step 1: Add Secret Key to Authenticator App
                  </span>
                  <p className="text-[11px] text-[#667085]">
                    Enter this server-generated Base32 key into Google Authenticator, Microsoft Authenticator, or 1Password (30-second SHA-1 TOTP).
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                    Base32 Secret Key (AES-256-GCM encrypted in MySQL)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={secretKey}
                      className="font-mono text-xs p-2 bg-slate-100 rounded border border-[#D9D6CF] flex-1 text-center font-bold tracking-wider"
                    />
                    <Button size="sm" variant="outline" icon={Copy} onClick={handleCopySecret}>
                      {copiedKey ? 'Copied' : 'Copy Key'}
                    </Button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#667085] uppercase mb-1">
                    Provisioning URI (`otpauth://`)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={otpauthUrl}
                      className="font-mono text-[10px] p-2 bg-slate-50 rounded border border-[#D9D6CF] flex-1 truncate"
                    />
                    <Button size="sm" variant="outline" icon={Key} onClick={handleCopyUri}>
                      {copiedUri ? 'Copied' : 'Copy URI'}
                    </Button>
                  </div>
                </div>

                <div className="flex justify-end pt-3 border-t border-[#D9D6CF]">
                  <Button size="sm" variant="primary" onClick={() => setStep(2)}>
                    Next: Verify TOTP Code &rarr;
                  </Button>
                </div>
              </div>
            )}

            {step === 2 && (
              <form onSubmit={handleVerifyCode} className="space-y-4">
                <div className="p-3 bg-[#F5F0E5] border border-[#D9D6CF] rounded text-[#06244B]">
                  <span className="font-bold block text-sm mb-1">Step 2: Enter Live 6-Digit Authenticator Code</span>
                  <p className="text-[11px] text-[#667085]">
                    Enter the current 6-digit code displayed in your authenticator app. Verification runs on the backend against your encrypted secret.
                  </p>
                </div>

                <div className="py-2 text-center">
                  <input
                    type="text"
                    maxLength={6}
                    value={authCode}
                    onChange={(e) => setAuthCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    autoFocus
                    className="text-center font-mono text-2xl font-bold tracking-widest w-48 p-2 border-2 border-[#06244B] rounded bg-white text-[#06244B] focus:outline-none"
                  />
                </div>

                <div className="flex justify-between pt-3 border-t border-[#D9D6CF]">
                  <Button size="sm" variant="outline" type="button" onClick={() => setStep(1)}>
                    &larr; Back
                  </Button>
                  <Button size="sm" variant="primary" type="submit" disabled={submitting}>
                    {submitting ? 'Verifying...' : 'Verify & Enable MFA'}
                  </Button>
                </div>
              </form>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-sm">RFC 6238 TOTP MFA is Active</p>
                    <p className="text-[11px] mt-1">
                      Multi-factor authentication is currently <strong>{mfaEnabled ? 'Enabled' : 'Configured'}</strong>. Every sign-in asks for your password and the code from your app.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleDisableMfa} className="flex flex-wrap items-end justify-between gap-3 pt-3 border-t border-[#D9D6CF]">
                  <div className="flex items-end gap-2">
                    <label className="text-[11px] font-semibold text-[#667085]">
                      Current code, to turn MFA off
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={authCode}
                        onChange={(e) => setAuthCode(e.target.value.replace(/\D/g, ''))}
                        className="mt-1 block w-28 p-1.5 font-mono text-sm text-center border border-[#D9D6CF] rounded"
                      />
                    </label>
                    <Button size="sm" variant="outline" type="submit" icon={ShieldOff} disabled={submitting || authCode.length !== 6}>
                      Disable MFA
                    </Button>
                  </div>
                  <Button size="sm" variant="primary" type="button" icon={ShieldCheck} onClick={onClose}>
                    Done
                  </Button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
