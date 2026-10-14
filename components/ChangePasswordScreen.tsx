import React, { useState } from 'react';
import { changeTemporaryPassword, MIN_PASSWORD_LENGTH } from '../services/authService';

interface ChangePasswordScreenProps {
  /** Called after the password was changed; the app reloads the profile. */
  onDone: () => void;
  /** "Later": continue with the admin-given password for now. */
  onSkip: () => void;
  onLogout: () => void;
}

/**
 * Shown after signing in with the password an administrator generated (new
 * account or reset). Changing it is recommended but optional; it can also be done
 * any time through "Forgot password?" on the sign-in page.
 */
const ChangePasswordScreen: React.FC<ChangePasswordScreenProps> = ({ onDone, onSkip, onLogout }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      await changeTemporaryPassword(currentPassword, newPassword);
      onDone();
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'Could not change the password.');
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-sky-200 bg-sky-50/40 px-4 py-3 text-slate-900 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60';

  return (
    <div className="neolink-app min-h-screen text-slate-900 flex items-center justify-center px-4 py-8">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-sky-100 bg-white p-6 shadow-[0_20px_50px_-20px_rgba(14,165,233,0.25)] space-y-4"
      >
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Change your password?</h1>
          <p className="mt-2 text-sm text-slate-600">
            You signed in with the password your administrator gave you. We recommend choosing your own now — only you
            should know it. You can also do this later.
          </p>
        </div>

        <div>
          <label htmlFor="cp-current" className="mb-2 block text-sm font-medium text-slate-700">Password from your administrator</label>
          <input
            id="cp-current"
            type={showPasswords ? 'text' : 'password'}
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            disabled={saving}
            className={inputClass}
            required
          />
        </div>
        <div>
          <label htmlFor="cp-new" className="mb-2 block text-sm font-medium text-slate-700">New password</label>
          <input
            id="cp-new"
            type={showPasswords ? 'text' : 'password'}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            disabled={saving}
            className={inputClass}
            required
          />
          <p className="mt-1 text-xs text-slate-500">At least {MIN_PASSWORD_LENGTH} characters. A short phrase is easier to remember.</p>
        </div>
        <div>
          <label htmlFor="cp-confirm" className="mb-2 block text-sm font-medium text-slate-700">Confirm new password</label>
          <input
            id="cp-confirm"
            type={showPasswords ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            disabled={saving}
            className={inputClass}
            required
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} className="accent-sky-500" />
          Show passwords
        </label>

        {error && (
          <p role="alert" aria-live="assertive" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 py-3.5 font-semibold text-white shadow-lg shadow-sky-500/25 transition hover:from-sky-400 hover:to-cyan-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Change now'}
        </button>
        <button
          type="button"
          onClick={onSkip}
          disabled={saving}
          className="w-full rounded-xl border border-sky-200 py-3 font-semibold text-sky-700 hover:bg-sky-50"
        >
          Later
        </button>
        <button
          type="button"
          onClick={onLogout}
          disabled={saving}
          className="w-full py-2 text-sm text-slate-500 hover:text-slate-700"
        >
          Sign out
        </button>
      </form>
    </div>
  );
};

export default ChangePasswordScreen;
