import React, { FormEvent, useState } from 'react';
import { Referral, UserRole } from '../types';
import { markReferralDidNotArrive } from '../services/referralService';

interface ReferralDidNotArriveModalProps {
  referral: Referral;
  userEmail: string;
  userRole: UserRole;
  userName: string;
  onClose: () => void;
  onSuccess: () => void;
}

const reasons = [
  'Patient went to another facility',
  'Patient or family did not arrive',
  'Unable to contact patient or family',
  'Other',
];

const ReferralDidNotArriveModal: React.FC<ReferralDidNotArriveModalProps> = ({
  referral,
  userEmail,
  userRole,
  userName,
  onClose,
  onSuccess,
}) => {
  const [reason, setReason] = useState(reasons[0]);
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!details.trim()) {
      setError('Please add a short note so the referral outcome is clear.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await markReferralDidNotArrive(referral.id, `${reason}: ${details.trim()}`, { userEmail, userRole, userName });
      onSuccess();
    } catch (submitError) {
      console.error('Unable to update referral outcome:', submitError);
      setError(submitError instanceof Error ? submitError.message : 'Unable to update the referral outcome.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="border-b border-slate-200 px-6 py-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-700">Referral outcome</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900">Patient did not arrive</h2>
          <p className="mt-1 text-sm text-slate-600">Close this referral with a clear reason. It will no longer remain in the admission queue.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <label className="block text-sm font-semibold text-slate-700">
            Reason
            <select value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100">
              {reasons.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            Details / follow-up note
            <textarea value={details} onChange={(event) => setDetails(event.target.value)} rows={4} placeholder="For example: Family confirmed admission at another centre at 14:30." className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100" required />
          </label>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-amber-600 px-5 py-2.5 font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? 'Saving outcome...' : 'Confirm patient did not arrive'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ReferralDidNotArriveModal;
