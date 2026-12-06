/**
 * Admitting a referred baby at the receiving hospital.
 *
 * The admission is a new admission for this hospital: a full patient record in
 * its own unit, starting "In Progress", with the birth details and family
 * contact the referring hospital sent, and a link back to the referral.
 */
import { AdmissionType, AgeUnit, Patient, Referral, Unit } from '../types';
import type { ArrivalDetails, ArrivalTransport, TransferCare } from '../types';
import { calculateAgeAtDate } from '../utils/ageCalculator';
import { levelFromName, transferCareFromText } from './background/labels';

export interface ReferralAdmissionValues {
  name: string;
  gender: Patient['gender'];
  unit: Unit;
  /** Arrival / admission time, ISO. */
  arrivalAt: string;
  /** ISO; when known, age on admission is worked out from it. */
  dateOfBirth?: string;
  /** Used only when the date of birth is not known. */
  age?: number;
  ageUnit?: AgeUnit;
  /** kg */
  birthWeight?: number;
  /** kg, weighed on arrival */
  weightOnArrival?: number;
  gestationalAgeWeeks?: number;
  gestationalAgeDays?: number;
  motherName?: string;
  contactNo?: string;
  diagnosis: string;
  condition: string;
  /** First readings here: °C, mg/dL, %. */
  arrivalTempC?: number;
  arrivalGlucose?: number;
  arrivalSpo2?: number;
  transport?: ArrivalTransport;
  /** Done before and during the transfer; empty = none of these. */
  careOnTransfer?: TransferCare[];
}

const gaCategory = (weeks: number): Patient['gestationalAgeCategory'] =>
  weeks < 28 ? 'Extremely Preterm'
    : weeks < 32 ? 'Very Preterm'
      : weeks < 37 ? 'Moderate to Late Preterm'
        : weeks < 39 ? 'Early Term'
          : weeks < 41 ? 'Full Term'
            : weeks < 42 ? 'Late Term'
              : 'Post Term';

const validDate = (value?: string): string | undefined => {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== '')) as T;

/** The form's starting values: what the referring hospital sent. */
export const admissionDefaults = (referral: Referral, now = new Date()): ReferralAdmissionValues => {
  const snap = referral.referralDetails.patientSnapshot || {};
  return {
    name: referral.patientName || '',
    gender: referral.patientGender || 'Other',
    unit: referral.toUnit || referral.fromUnit || Unit.NICU,
    arrivalAt: now.toISOString(),
    dateOfBirth: validDate(snap.dateOfBirth),
    age: referral.patientAge,
    ageUnit: referral.patientAgeUnit || AgeUnit.Days,
    birthWeight: snap.birthWeight,
    weightOnArrival: undefined,
    gestationalAgeWeeks: snap.gestationalAgeWeeks,
    gestationalAgeDays: snap.gestationalAgeDays,
    motherName: snap.motherName,
    contactNo: snap.contactNo1,
    diagnosis: referral.referralDetails.diagnosisAtReferral || '',
    condition: '',
    careOnTransfer: (() => {
      const found = transferCareFromText(referral.referralDetails.treatmentsProvided);
      return found.length ? found : undefined;
    })(),
  };
};

/** Problems that stop the admission, in the order the form shows its fields. */
export const admissionProblems = (v: ReferralAdmissionValues, now = Date.now()): string[] => {
  const problems: string[] = [];
  if (!v.name.trim()) problems.push('Enter the baby’s name.');
  const arrival = new Date(v.arrivalAt).getTime();
  if (Number.isNaN(arrival)) problems.push('Enter the arrival date and time.');
  else if (arrival > now + 5 * 60_000) problems.push('The arrival time is in the future.');
  const dob = v.dateOfBirth ? new Date(v.dateOfBirth).getTime() : NaN;
  if (v.dateOfBirth && Number.isNaN(dob)) problems.push('Enter a valid date of birth.');
  if (!Number.isNaN(dob) && !Number.isNaN(arrival) && dob > arrival) problems.push('The date of birth is after the arrival time.');
  if (!v.dateOfBirth && (v.age === undefined || !Number.isFinite(v.age) || v.age < 0)) problems.push('Enter the date of birth or the age.');
  for (const [label, kg] of [['Birth weight', v.birthWeight], ['Weight on arrival', v.weightOnArrival]] as const) {
    if (kg !== undefined && (!Number.isFinite(kg) || kg < 0.3 || kg > 120)) problems.push(`${label} should be in kg (for example 1.45).`);
  }
  if (v.gestationalAgeWeeks !== undefined && (v.gestationalAgeWeeks < 20 || v.gestationalAgeWeeks > 44)) problems.push('Gestation should be 20 to 44 weeks.');
  if (v.gestationalAgeDays !== undefined && (v.gestationalAgeDays < 0 || v.gestationalAgeDays > 6)) problems.push('Gestation days should be 0 to 6.');
  if (!v.diagnosis.trim()) problems.push('Enter the diagnosis.');
  if (!v.condition.trim()) problems.push('Describe the condition on arrival.');
  const outside = (n: number | undefined, min: number, max: number) => n !== undefined && (!Number.isFinite(n) || n < min || n > max);
  if (outside(v.arrivalTempC, 28, 43)) problems.push('Temperature on arrival should be in °C (for example 36.5).');
  if (outside(v.arrivalGlucose, 5, 700)) problems.push('Blood sugar on arrival should be in mg/dL (for example 60).');
  if (outside(v.arrivalSpo2, 30, 100)) problems.push('SpO₂ on arrival should be a percentage, 30 to 100.');
  return problems;
};

/**
 * How the baby reached this unit, as far as the referral and the admitting
 * team know: the unit was told (it is a NeoLink referral), the time from the
 * referral to arrival, the first readings, transport and care on the way.
 */
export const arrivalFromReferral = (referral: Referral, v: ReferralAdmissionValues): ArrivalDetails => {
  const sent = Date.parse(referral.referralDate);
  const arrived = Date.parse(v.arrivalAt);
  const hours = (arrived - sent) / 3_600_000;
  return defined({
    tempC: v.arrivalTempC,
    glucoseMgDl: v.arrivalGlucose,
    spo2: v.arrivalSpo2,
    transport: v.transport,
    careOnTransfer: v.careOnTransfer,
    informedBeforehand: true,
    hoursToReach: Number.isFinite(hours) && hours >= 0 && hours < 24 * 30 ? Math.round(hours * 100) / 100 : undefined,
    fromLevel: levelFromName(referral.fromInstitutionName),
  });
};

/** The new patient record for this hospital. */
export const buildReferralAdmissionPatient = (
  referral: Referral,
  v: ReferralAdmissionValues,
  institution: { id: string; name: string },
  now = new Date(),
): Patient => {
  const snap = referral.referralDetails.patientSnapshot || {};
  const arrivalAt = new Date(v.arrivalAt).toISOString();
  const dob = validDate(v.dateOfBirth);
  const age = dob ? calculateAgeAtDate(dob, arrivalAt) : { age: v.age ?? 0, ageUnit: v.ageUnit || AgeUnit.Days };
  const gaWeeks = v.gestationalAgeWeeks;

  return defined({
    id: '',
    name: v.name.trim(),
    age: age.age,
    ageUnit: age.ageUnit,
    ageOnAdmission: age.age,
    ageOnAdmissionUnit: age.ageUnit,
    gender: v.gender,
    unit: v.unit,
    institutionId: institution.id,
    institutionName: institution.name,
    admissionDate: arrivalAt,
    admissionDateTime: arrivalAt,
    admissionType: AdmissionType.OutbornHealthFacility,
    referringHospital: referral.fromInstitutionName,
    referralReason: referral.referralDetails.reasonForReferral,
    diagnosis: v.diagnosis.trim(),
    outcome: 'In Progress' as const,
    progressNotes: [],
    isDraft: false,
    createdAt: now.toISOString(),
    dateOfBirth: dob,
    birthWeight: v.birthWeight,
    weightOnAdmission: v.weightOnArrival,
    gestationalAgeWeeks: gaWeeks,
    gestationalAgeDays: gaWeeks !== undefined ? (v.gestationalAgeDays ?? 0) : undefined,
    gestationalAgeCategory: gaWeeks !== undefined ? gaCategory(gaWeeks) : undefined,
    modeOfDelivery: snap.modeOfDelivery as Patient['modeOfDelivery'],
    motherName: v.motherName?.trim(),
    fatherName: snap.fatherName,
    contactNo1: v.contactNo?.trim(),
    contactRelation1: snap.contactRelation1,
    address: snap.address,
    village: snap.village,
    district: snap.district,
    state: snap.state,
    pinCode: snap.pinCode,
    mctsNo: snap.mctsNo,
    category: snap.category as Patient['category'],
    arrival: arrivalFromReferral(referral, v),
    metadata: {
      referralId: referral.id,
      referringPatientId: referral.patientId,
    },
  } as Patient);
};
