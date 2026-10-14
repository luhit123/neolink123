import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { recordConsent, sendPasswordReset, signInWithEmailPassword } from '../services/authService';
import PrivacyPolicyModal from './PrivacyPolicyModal';
import { haptics } from '../utils/haptics';

interface LoginProps {
  initialError?: string | null;
}

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

/** High-contrast checkbox: white box, black border, black tick (easy to see on tablets). */
const ContrastCheckbox: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}> = ({ checked, onChange, disabled, className = '' }) => (
  <span className={`relative inline-flex shrink-0 ${className}`}>
    <input
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      disabled={disabled}
      className="peer sr-only"
    />
    <span
      aria-hidden="true"
      className="flex h-6 w-6 items-center justify-center rounded-md border-2 border-slate-900 bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-sky-500 peer-focus-visible:ring-offset-2 peer-disabled:opacity-50"
    >
      {checked && (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#0f172a" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
    </span>
  </span>
);

const Login: React.FC<LoginProps> = ({ initialError }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [aiConsentAccepted, setAiConsentAccepted] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [error, setError] = useState(initialError || '');
  const [resetError, setResetError] = useState('');
  const [success, setSuccess] = useState('');

  React.useEffect(() => {
    const storedEmail = localStorage.getItem('neolink_remembered_email');
    if (storedEmail) {
      setEmail(storedEmail);
      setRememberEmail(true);
    }
  }, []);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!privacyAccepted) {
      setError('Please accept the Privacy Policy to continue.');
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    haptics.tap();
    try {
      const user = await signInWithEmailPassword(normalizedEmail, password, { rememberMe: rememberEmail });
      await recordConsent(user.uid, aiConsentAccepted);
      if (rememberEmail) {
        localStorage.setItem('neolink_remembered_email', normalizedEmail);
      } else {
        localStorage.removeItem('neolink_remembered_email');
      }
      setSuccess('Login successful. Loading your workspace…');
      haptics.success();
    } catch (loginError) {
      console.error('Login failed');
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in.');
      setLoading(false);
      haptics.error();
    }
  };

  const handlePasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setResetError('');
    const normalizedEmail = resetEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setResetError('Enter a valid email address.');
      return;
    }

    setResetLoading(true);
    try {
      await sendPasswordReset(normalizedEmail);
      setResetSent(true);
    } catch (resetError) {
      console.error('Password reset failed');
      setResetError(resetError instanceof Error ? resetError.message : 'Unable to send the reset email.');
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="neolink-app min-h-screen text-slate-900 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="mx-auto mb-4 w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-400 to-cyan-600 flex items-center justify-center shadow-lg shadow-sky-500/25 ring-4 ring-white">
            <span className="text-2xl font-black text-white tracking-tight">N</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="bg-gradient-to-r from-sky-600 to-cyan-500 bg-clip-text text-transparent">Neo</span>
            <span className="text-slate-800">Link</span>
          </h1>
          <p className="mt-2 text-slate-600">PICU / NICU medical records</p>
          <p className="mt-1 text-xs text-slate-500">Secure clinical access for care teams</p>
        </div>

        <motion.form
          onSubmit={handleLogin}
          className="rounded-2xl border border-sky-100 bg-white p-6 shadow-[0_20px_50px_-20px_rgba(14,165,233,0.25)] space-y-5"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {success && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{success}</p>}

          <div>
            <label htmlFor="login-email" className="mb-2 block text-sm font-medium text-slate-700">Email address</label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={loading}
              className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-4 py-3 text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" className="mb-2 block text-sm font-medium text-slate-700">Password</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={loading}
                className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-4 py-3 pr-20 text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-0 right-3 text-xs font-semibold text-sky-600 hover:text-sky-700"
                tabIndex={-1}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm">
            <label className="flex items-center gap-2 text-slate-600" title="Stay signed in on this device. Leave unchecked on shared computers.">
              <ContrastCheckbox checked={rememberEmail} onChange={setRememberEmail} disabled={loading} />
              Remember me on this device
            </label>
            <button type="button" onClick={() => { setShowReset(true); setResetSent(false); setResetError(''); }} className="font-medium text-sky-600 hover:text-sky-700">
              Forgot password?
            </button>
          </div>

          <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm leading-relaxed transition focus-within:ring-2 focus-within:ring-sky-300 ${privacyAccepted ? 'border-emerald-300 bg-emerald-50/70 text-slate-800' : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-sky-300'}`}>
            <ContrastCheckbox checked={privacyAccepted} onChange={setPrivacyAccepted} disabled={loading} className="mt-0.5" />
            <span>
              <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-slate-900">Required consent</span>
              I accept the <button type="button" onClick={() => setShowPrivacyModal(true)} className="font-bold text-sky-800 underline decoration-sky-300 underline-offset-2 hover:text-sky-950">Privacy Policy</button> and DPDP data-processing terms.
            </span>
          </label>

          <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm leading-relaxed transition focus-within:ring-2 focus-within:ring-sky-300 ${aiConsentAccepted ? 'border-sky-300 bg-sky-50 text-slate-800' : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-sky-300'}`}>
            <ContrastCheckbox checked={aiConsentAccepted} onChange={setAiConsentAccepted} disabled={loading} className="mt-0.5" />
            <span>
              <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-slate-900">Optional AI features</span>
              Allow clinical features that process de-identified data through approved providers.
            </span>
          </label>

          {error && <p role="alert" aria-live="assertive" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">{error}</p>}

          <button type="submit" disabled={loading} className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 py-3.5 font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:from-sky-400 hover:to-cyan-500 disabled:cursor-not-allowed disabled:opacity-50">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </motion.form>

        <p className="mt-6 text-center text-xs text-slate-500">Use the email account assigned to your access role.</p>
        <p className="mt-2 text-center text-xs text-slate-500">On shared ward computers, leave “Remember me” unchecked: you will be signed out when the browser closes or after 30 minutes of inactivity.</p>
      </div>

      {showReset && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4" onClick={() => !resetLoading && setShowReset(false)}>
          <form onSubmit={handlePasswordReset} onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-sky-100 bg-white p-6 shadow-2xl space-y-4">
            <h2 className="text-xl font-bold text-slate-900">Reset password</h2>
            {resetSent ? (
              <>
                <p role="status" aria-live="polite" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-semibold text-emerald-800">If the account exists, a reset link has been sent to the address you entered.</p>
                <p className="text-xs leading-relaxed text-slate-600">Check your inbox and spam folder. The link can take a few minutes to arrive and may expire after it is used.</p>
                <button type="button" onClick={() => setShowReset(false)} className="w-full rounded-xl bg-sky-500 py-3 font-semibold text-white hover:bg-sky-600">Back to sign in</button>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-600">Enter the account email. We will send a secure reset link.</p>
                <label htmlFor="reset-email" className="sr-only">Account email</label>
                <input id="reset-email" type="email" value={resetEmail} onChange={(event) => { setResetEmail(event.target.value); setResetError(''); }} autoComplete="email" className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20" required />
                {resetError && <p role="alert" aria-live="assertive" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">{resetError}</p>}
                <div className="flex gap-3">
                  <button type="button" onClick={() => setShowReset(false)} disabled={resetLoading} className="flex-1 rounded-xl border border-sky-100 py-3 text-slate-600 hover:bg-sky-50">Cancel</button>
                  <button type="submit" disabled={resetLoading} className="flex-1 rounded-xl bg-sky-500 py-3 font-semibold text-white hover:bg-sky-600 disabled:opacity-50">{resetLoading ? 'Sending…' : 'Send reset link'}</button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      <PrivacyPolicyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />
    </div>
  );
};

export default Login;
