import React, { FormEvent, useMemo, useState } from 'react';
import { AgeUnit, Patient, Referral, Unit, UserRole } from '../types';
import { admitReferral } from '../services/referralService';
import {
  ReferralAdmissionValues,
  admissionDefaults,
  admissionProblems,
  buildReferralAdmissionPatient,
} from '../services/referralAdmission';
import { Alert, Button, Dialog, Field, Input, Select, Textarea } from './ui';
import { Chips, MultiChips, NumberInput } from './background/controls';
import { TRANSFER_CARE_LABEL, TRANSPORT_LABEL } from '../services/background/labels';
import type { ArrivalTransport, TransferCare } from '../types';

const TRANSPORT_OPTIONS = (Object.keys(TRANSPORT_LABEL) as ArrivalTransport[]).map((value) => ({ value, label: TRANSPORT_LABEL[value] }));
const CARE_OPTIONS = (Object.keys(TRANSFER_CARE_LABEL) as TransferCare[]).map((value) => ({ value, label: TRANSFER_CARE_LABEL[value] }));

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

/** ISO → value for <input type="datetime-local"> in local time. */
const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalInput = (value: string) => {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const toNumber = (value: string) => (value.trim() === '' ? undefined : Number(value));
const numberText = (value?: number) => (value === undefined || value === null ? '' : String(value));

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
  const [values, setValues] = useState<ReferralAdmissionValues>(() => admissionDefaults(referral));
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState('');
  const snapshot = referral.referralDetails.patientSnapshot;
  const sentDetails = Boolean(snapshot && Object.keys(snapshot).length);
  const drugs = snapshot?.activeMedications || [];

  const set = <K extends keyof ReferralAdmissionValues>(key: K, value: ReferralAdmissionValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const ageText = useMemo(() => {
    if (!values.dateOfBirth) return '';
    const hours = (new Date(values.arrivalAt).getTime() - new Date(values.dateOfBirth).getTime()) / 3_600_000;
    if (!Number.isFinite(hours) || hours < 0) return '';
    return hours < 48 ? `${Math.floor(hours)} hours old on arrival` : `Day ${Math.floor(hours / 24)} of life on arrival`;
  }, [values.arrivalAt, values.dateOfBirth]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const found = admissionProblems(values);
    setProblems(found);
    if (found.length) return;

    setSaving(true);
    try {
      const patient: Patient = buildReferralAdmissionPatient(referral, values, { id: institutionId, name: institutionName });
      const patientId = await admitReferral(referral.id, patient, values.condition.trim(), { userEmail, userRole, userName });
      onSuccess(patientId);
    } catch (submitError) {
      console.error('Unable to admit referred patient:', submitError);
      setError(submitError instanceof Error ? submitError.message : 'The baby could not be admitted. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? () => undefined : onClose}
      size="lg"
      title={`Admit ${referral.patientName}`}
      description={`New admission at ${institutionName}, transferred in from ${referral.fromInstitutionName}.`}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="referral-admission-form" loading={saving}>Admit baby</Button>
        </>
      )}
    >
      <form id="referral-admission-form" onSubmit={handleSubmit} className="space-y-5 px-5 py-4" noValidate>
        <div className="rounded-lg border border-line bg-surface-muted px-4 py-3 text-sm">
          <p className="font-medium text-ink">Reason for referral</p>
          <p className="mt-0.5 text-ink-muted">{referral.referralDetails.reasonForReferral}</p>
          {drugs.length > 0 && (
            <>
              <p className="mt-3 font-medium text-ink">Drugs running at referral</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-muted">
                {drugs.map((drug) => <li key={drug}>{drug}</li>)}
              </ul>
              <p className="mt-1 text-xs text-ink-subtle">Not added to the chart. Prescribe what should continue on the medication chart.</p>
            </>
          )}
          {!sentDetails && (
            <p className="mt-3 text-xs text-ink-subtle">This referral was sent without birth details. Enter what you know.</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2">
            {(p) => <Input {...p} value={values.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Sex" required>
            {(p) => (
              <Select {...p} value={values.gender} onChange={(e) => set('gender', e.target.value as Patient['gender'])}>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Ambiguous / other</option>
              </Select>
            )}
          </Field>
          <Field label="Admit to unit" required>
            {(p) => (
              <Select {...p} value={values.unit} onChange={(e) => set('unit', e.target.value as Unit)}>
                {Object.values(Unit).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Arrival date and time" required>
            {(p) => <Input {...p} type="datetime-local" value={toLocalInput(values.arrivalAt)} onChange={(e) => set('arrivalAt', fromLocalInput(e.target.value) || '')} />}
          </Field>
          <Field label="Date and time of birth" hint={ageText || (values.dateOfBirth ? undefined : 'Leave empty if not known, and enter the age.')}>
            {(p) => <Input {...p} type="datetime-local" value={toLocalInput(values.dateOfBirth)} onChange={(e) => set('dateOfBirth', fromLocalInput(e.target.value))} />}
          </Field>
          {!values.dateOfBirth && (
            <div className="grid grid-cols-2 gap-3 sm:col-span-2">
              <Field label="Age" required>
                {(p) => <Input {...p} type="number" inputMode="numeric" min={0} value={numberText(values.age)} onChange={(e) => set('age', toNumber(e.target.value))} />}
              </Field>
              <Field label="Age in">
                {(p) => (
                  <Select {...p} value={values.ageUnit} onChange={(e) => set('ageUnit', e.target.value as AgeUnit)}>
                    {Object.values(AgeUnit).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                  </Select>
                )}
              </Field>
            </div>
          )}
          <Field label="Birth weight (kg)">
            {(p) => <Input {...p} type="number" inputMode="decimal" step="0.001" min={0} value={numberText(values.birthWeight)} onChange={(e) => set('birthWeight', toNumber(e.target.value))} />}
          </Field>
          <Field label="Weight on arrival (kg)" hint="Weigh the baby on arrival.">
            {(p) => <Input {...p} type="number" inputMode="decimal" step="0.001" min={0} value={numberText(values.weightOnArrival)} onChange={(e) => set('weightOnArrival', toNumber(e.target.value))} />}
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2">
            <Field label="Gestation at birth (weeks)">
              {(p) => <Input {...p} type="number" inputMode="numeric" min={20} max={44} value={numberText(values.gestationalAgeWeeks)} onChange={(e) => set('gestationalAgeWeeks', toNumber(e.target.value))} />}
            </Field>
            <Field label="+ days">
              {(p) => <Input {...p} type="number" inputMode="numeric" min={0} max={6} value={numberText(values.gestationalAgeDays)} onChange={(e) => set('gestationalAgeDays', toNumber(e.target.value))} />}
            </Field>
          </div>
          <Field label="Mother’s name">
            {(p) => <Input {...p} value={values.motherName || ''} onChange={(e) => set('motherName', e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Family contact number">
            {(p) => <Input {...p} type="tel" inputMode="tel" value={values.contactNo || ''} onChange={(e) => set('contactNo', e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Diagnosis" required className="sm:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={values.diagnosis} onChange={(e) => set('diagnosis', e.target.value)} />}
          </Field>
          <Field label="Condition on arrival" required className="sm:col-span-2" hint="Sent to the referring hospital.">
            {(p) => <Textarea {...p} rows={3} value={values.condition} onChange={(e) => set('condition', e.target.value)} placeholder="e.g. Pink on CPAP, HR 150, SpO2 95%, CRT < 3 s, temp 36.6 °C" />}
          </Field>
        </div>

        <div className="space-y-4 rounded-lg border border-line px-4 py-3">
          <div>
            <p className="text-sm font-medium text-ink">First readings here</p>
            <p className="text-xs text-ink-subtle">A baby who arrives cold, with low sugar or low oxygen points to gaps on the way. Leave empty if not measured.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <NumberInput label="Temperature on arrival" unit="°C" step="0.1" min={28} max={43} value={values.arrivalTempC} onChange={(v) => set('arrivalTempC', v)} />
              <NumberInput label="Blood sugar on arrival" unit="mg/dL" min={5} max={700} value={values.arrivalGlucose} onChange={(v) => set('arrivalGlucose', v)} />
              <NumberInput label="SpO₂ on arrival" unit="% SpO₂" min={30} max={100} value={values.arrivalSpo2} onChange={(v) => set('arrivalSpo2', v)} />
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">Transport</p>
            <Chips label="Transport" options={TRANSPORT_OPTIONS} value={values.transport} onChange={(v) => set('transport', v)} />
          </div>
          <div>
            <p className="text-sm font-medium text-ink">Care before and during the transfer</p>
            {referral.referralDetails.treatmentsProvided?.length > 0 && (
              <p className="text-xs text-ink-subtle">Ticked from the referral: {referral.referralDetails.treatmentsProvided.join(', ')}. Check with the escort.</p>
            )}
            <div className="mt-1.5">
              <MultiChips label="Care before and during the transfer" options={CARE_OPTIONS} noneLabel="None of these" value={values.careOnTransfer} onChange={(v) => set('careOnTransfer', v)} />
            </div>
          </div>
        </div>

        {problems.length > 0 && (
          <Alert tone="critical">
            <ul className="list-disc space-y-0.5 pl-4">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </Alert>
        )}
        {error && <Alert tone="critical">{error}</Alert>}
        <p className="text-xs text-ink-subtle">
          The baby joins this hospital’s ward list as a new outborn admission, and the referring hospital sees that the baby was admitted.
        </p>
      </form>
    </Dialog>
  );
};

export default ReferralAdmissionForm;
