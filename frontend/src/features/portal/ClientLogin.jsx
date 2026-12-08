import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../services/apiClient';

export function ClientLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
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

  const apiBase = apiClient.getBaseUrl().replace(/\/+$/, '');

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
    <div className="min-h-screen bg-slate-900 flex flex-col justify-center py-12 sm:px-6 lg:px-8 text-slate-100">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="text-center">
          <h1 className="text-2xl font-serif font-bold text-amber-400 tracking-wide">
            HEUGLY & BLUDWORTH
          </h1>
          <p className="text-xs uppercase tracking-widest text-slate-400 mt-1">
            Attorneys at Law • Independent Client Portal
          </p>
        </div>

        <div className="mt-8 bg-slate-800 py-8 px-4 shadow-xl sm:rounded-lg sm:px-10 border border-slate-700">
          <h2 className="text-lg font-medium text-white mb-4 text-center">
            {mode === 'login' ? 'Client Secure Access' : mode === 'forgot' ? 'Reset Portal Access Code' : 'Confirm New Access Code'}
          </h2>
          <p className="text-xs text-slate-400 text-center mb-6">
            Log in to view your legal matters, exchange messages with your attorney, upload documents, and review invoices.
          </p>

          {error && (
            <div className="mb-4 bg-red-900/50 border border-red-500 text-red-200 text-xs p-3 rounded">
              {error}
            </div>
          )}

          {notice && (
            <div className="mb-4 bg-emerald-900/50 border border-emerald-500 text-emerald-200 text-xs p-3 rounded">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Client Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@example.com"
                  className="mt-1 block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-md text-white placeholder-slate-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 text-sm"
                />
              </div>

              <div>
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-medium text-slate-300">
                    Portal Access Code / Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => { setError(null); setMode('forgot'); }}
                    className="text-[11px] text-amber-400 hover:underline"
                  >
                    Forgot Access Code?
                  </button>
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="Enter 6+ character PIN / password"
                  className="mt-1 block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-md text-white placeholder-slate-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-slate-900 bg-amber-400 hover:bg-amber-300 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-amber-500 disabled:opacity-50 font-semibold"
              >
                {loading ? 'Authenticating...' : 'Sign In to Client Portal'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">Registered Client Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-md text-white text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-md text-sm font-semibold text-slate-900 bg-amber-400 hover:bg-amber-300"
              >
                {loading ? 'Submitting...' : 'Request Access Reset'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs text-slate-400 hover:text-white"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">Reset Token</label>
                <input
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-md text-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">New Access Code (min 6 chars)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newAccessCode}
                  onChange={(e) => setNewAccessCode(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-md text-white text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-md text-sm font-semibold text-slate-900 bg-amber-400 hover:bg-amber-300"
              >
                {loading ? 'Updating...' : 'Update Access Code'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs text-slate-400 hover:text-white"
              >
                Back to Sign In
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-slate-700 pt-4 text-center">
            <p className="text-xs text-slate-400">
              Need assistance? Contact our Salt Lake City office at{' '}
              <span className="text-amber-400">(801) 532-7300</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
export default ClientLogin;
