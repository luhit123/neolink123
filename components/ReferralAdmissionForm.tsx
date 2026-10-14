import React, { FormEvent, useMemo, useState } from 'react';
import { AdmissionType, AgeUnit, Patient, Referral, Unit, UserRole } from '../types';
import { admitReferral } from '../services/referralService';

interface ReferralAdmissionFormProps {
  referral: Referral;
  institutionId: string;
  institutionName: string;
  userEmail: string;
  userRole: UserRole;
  userName: string;
  onClose: () => void;
  onSuccess: (patientId: string) => void;
}

const toDateTimeLocal = (date: Date) => {
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 16);
};

const ReferralAdmissionForm: React.FC<ReferralAdmissionFormProps> = ({
  referral,
  institutionId,
  institutionName,
  userEmail,
  userRole,
  userName,
  onClose,
  onSuccess,
}) => {
  const defaultUnit = useMemo(() => referral.toUnit || referral.fromUnit || Unit.NICU, [referral]);
  const [name, setName] = useState(referral.patientName || '');
  const [age, setAge] = useState(String(referral.patientAge ?? ''));
  const [ageUnit, setAgeUnit] = useState<AgeUnit>(referral.patientAgeUnit || AgeUnit.Days);
  const [gender, setGender] = useState<Patient['gender']>(referral.patientGender || 'Other');
  const [unit, setUnit] = useState<Unit>(defaultUnit);
  const [admissionDateTime, setAdmissionDateTime] = useState(toDateTimeLocal(new Date()));
  const [diagnosis, setDiagnosis] = useState(referral.referralDetails.diagnosisAtReferral || '');
  const [condition, setCondition] = useState(referral.referralDetails.conditionAtReferral || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    const parsedAge = Number(age);
    const parsedDate = new Date(admissionDateTime);
    if (!name.trim() || !Number.isFinite(parsedAge) || parsedAge < 0) {
      setError('Enter the patient name and a valid age.');
      return;
    }
    if (Number.isNaN(parsedDate.getTime())) {
      setError('Enter a valid admission date and time.');
      return;
    }
    if (!diagnosis.trim() || !condition.trim()) {
      setError('Diagnosis and current condition are required for admission.');
      return;
    }

    const now = new Date().toISOString();
    const patient: Patient = {
      id: '',
      name: name.trim(),
      age: parsedAge,
      ageUnit,
      gender,
      admissionDate: parsedDate.toISOString(),
      admissionDateTime: parsedDate.toISOString(),
      diagnosis: diagnosis.trim(),
      progressNotes: [],
      outcome: 'In Progress',
      unit,
      institutionId,
      institutionName,
      admissionType: AdmissionType.OutbornHealthFacility,
      referringHospital: referral.fromInstitutionName,
      referralReason: referral.referralDetails.reasonForReferral,
      isDraft: false,
      createdAt: now,
      metadata: {
        referralId: referral.id,
        referringPatientId: referral.patientId,
      },
    };

    setSaving(true);
    try {
      const patientId = await admitReferral(referral.id, patient, condition.trim(), {
        userEmail,
        userRole,
        userName,
      });
      onSuccess(patientId);
    } catch (submitError) {
      console.error('Unable to admit referred patient:', submitError);
      setError(submitError instanceof Error ? submitError.message : 'Unable to admit the referred patient.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="border-b border-slate-200 bg-sky-50 px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-700">Referral admission</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Admit {referral.patientName}</h2>
              <p className="mt-1 text-sm text-slate-600">Confirm the basic details when the patient arrives at {institutionName}.</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-slate-500 hover:bg-white hover:text-slate-900" aria-label="Close admission form">✕</button>
          </div>
          <div className="mt-4 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
            <p><span className="font-semibold">Referred from:</span> {referral.fromInstitutionName}</p>
            <p><span className="font-semibold">Referral ID:</span> {referral.id.slice(0, 10)}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 text-sm font-semibold text-slate-700">
              Patient name
              <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" required />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Age
              <input type="number" min="0" step="any" value={age} onChange={(event) => setAge(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" required />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Age unit
              <select value={ageUnit} onChange={(event) => setAgeUnit(event.target.value as AgeUnit)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                {Object.values(AgeUnit).map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Gender
              <select value={gender} onChange={(event) => setGender(event.target.value as Patient['gender'])} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Receiving unit
              <select value={unit} onChange={(event) => setUnit(event.target.value as Unit)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100">
                {Object.values(Unit).map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
              Arrival / admission date and time
              <input type="datetime-local" value={admissionDateTime} onChange={(event) => setAdmissionDateTime(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" required />
            </label>
            <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
              Diagnosis
              <textarea value={diagnosis} onChange={(event) => setDiagnosis(event.target.value)} rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" required />
            </label>
            <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
              Condition on arrival
              <textarea value={condition} onChange={(event) => setCondition(event.target.value)} rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" required />
            </label>
          </div>

          <div className="rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
            Saving this form creates the receiving-institution patient record and links it to the referral in one operation. The referral summary is retained in the referral history; no clinical progress note is created automatically.
          </div>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-sky-600 px-5 py-2.5 font-semibold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? 'Saving admission...' : 'Confirm admission'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ReferralAdmissionForm;
