import { beforeEach, describe, expect, it, vi } from 'vitest';

// A small in-memory Firestore: enough for the referral transactions.
const store = vi.hoisted(() => ({ docs: new Map<string, Record<string, any>>(), nextId: 1 }));
const DELETE = vi.hoisted(() => ({ __delete: true }));
/** Deep copy that keeps functions (a Timestamp's toDate). */
const clone = vi.hoisted(() => {
  const copy = (value: any): any => {
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
    return value;
  };
  return copy;
});

vi.mock('firebase/firestore', () => {
  const ref = (path: string) => ({ path, id: path.split('/').pop() });
  const snap = (path: string) => {
    const data = store.docs.get(path);
    return { id: path.split('/').pop(), exists: () => data !== undefined, data: () => (data ? clone(data) : undefined) };
  };
  const apply = (path: string, patch: Record<string, any>) => {
    const current = clone(store.docs.get(path) || {});
    for (const [key, value] of Object.entries(patch)) {
      const parts = key.split('.');
      let target = current;
      for (const part of parts.slice(0, -1)) target = target[part] ??= {};
      if (value === DELETE) delete target[parts.at(-1)!];
      else target[parts.at(-1)!] = value;
    }
    store.docs.set(path, current);
  };
  return {
    collection: (_db: unknown, name: string) => ({ collectionPath: name }),
    doc: (parent: any, name?: string, id?: string) =>
      name === undefined ? ref(`${parent.collectionPath}/auto-${store.nextId++}`) : ref(`${name}/${id}`),
    where: (field: string, _op: string, value: unknown) => ({ field, value }),
    query: (collectionRef: any, ...filters: Array<{ field: string; value: unknown }>) => ({ collectionRef, filters }),
    getDocs: async (q: any) => ({
      docs: [...store.docs.entries()]
        .filter(([path, data]) => path.startsWith(`${q.collectionRef.collectionPath}/`) && q.filters.every((f: any) => data[f.field] === f.value))
        .map(([path]) => snap(path)),
    }),
    getDoc: async (r: any) => snap(r.path),
    updateDoc: async (r: any, patch: Record<string, any>) => apply(r.path, patch),
    deleteField: () => DELETE,
    runTransaction: async (_db: unknown, fn: (tx: any) => Promise<unknown>) => fn({
      get: async (r: any) => snap(r.path),
      set: (r: any, data: Record<string, any>) => store.docs.set(r.path, clone(data)),
      update: (r: any, patch: Record<string, any>) => apply(r.path, patch),
    }),
  };
});
vi.mock('../../firebaseConfig', () => ({ db: {}, auth: { currentUser: { uid: 'uid-doctor', email: 'doctor@a.test' } } }));

import { AdmissionType, AgeUnit, Patient, Referral, Unit, UserRole } from '../../types';
import {
  buildPatientSnapshot,
  createReferral,
  keepPatientAfterClosedReferral,
  referralStatusForOutcome,
  syncReferralFromPatient,
} from '../referralService';
import { admissionDefaults, admissionProblems, buildReferralAdmissionPatient } from '../referralAdmission';

const actor = { userEmail: 'doctor@a.test', userName: 'Dr A', userRole: UserRole.Doctor };
const DOB = '2026-12-01T06:00:00.000Z';

const sourcePatient = {
  id: 'baby-1',
  name: 'Baby of Rina Das',
  age: 4,
  ageUnit: AgeUnit.Days,
  gender: 'Female',
  unit: Unit.NICU,
  institutionId: 'hosp-a',
  outcome: 'In Progress',
  admissionDate: '2026-12-01T08:00:00.000Z',
  dateOfBirth: { toDate: () => new Date(DOB) },
  birthWeight: 1.45,
  gestationalAgeWeeks: 32,
  gestationalAgeDays: 3,
  motherName: '  Rina Das ',
  contactNo1: '9800000000',
  address: undefined,
  medications: [
    { name: 'Caffeine citrate', dose: '5 mg/kg', route: 'PO', frequency: 'once daily', isActive: true },
    { name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'every 12 hours', stopDate: '2026-12-03' },
  ],
};

const sendReferral = () => createReferral({
  patient: { ...sourcePatient, dateOfBirth: DOB } as unknown as Patient,
  currentInstitutionId: 'hosp-a',
  currentInstitutionName: 'District Hospital',
  receivingInstitution: { id: 'hosp-b', name: 'Medical College' } as never,
  ...actor,
  referralDetails: {
    reasonForReferral: 'Needs ventilation',
    diagnosisAtReferral: 'RDS',
    conditionAtReferral: 'On CPAP, FiO2 50%',
    treatmentsProvided: [],
  },
  vitalSigns: {} as never,
  priority: 'High',
});

const referralDoc = (id: string) => ({ id, ...store.docs.get(`referrals/${id}`) } as Referral);

beforeEach(() => {
  store.docs.clear();
  store.nextId = 1;
  store.docs.set('patients/baby-1', clone(sourcePatient));
  store.docs.set('institutions/hosp-b', { name: 'Medical College', isActive: true });
});

describe('what the referral carries', () => {
  it('sends birth details, family contact and the drugs still running', () => {
    expect(buildPatientSnapshot(sourcePatient)).toEqual({
      dateOfBirth: DOB,
      birthWeight: 1.45,
      gestationalAgeWeeks: 32,
      gestationalAgeDays: 3,
      motherName: 'Rina Das',
      contactNo1: '9800000000',
      activeMedications: ['Caffeine citrate 5 mg/kg PO once daily'],
    });
  });

  it('stores it on the referral and marks the baby referred', async () => {
    const id = await sendReferral();
    expect(referralDoc(id).referralDetails.patientSnapshot?.birthWeight).toBe(1.45);
    expect(store.docs.get('patients/baby-1')?.outcome).toBe('Referred');
  });
});

describe('after a referral is declined', () => {
  it('does not allow a second referral while one is in progress', async () => {
    await sendReferral();
    await expect(sendReferral()).rejects.toThrow(/already has a referral in progress to Medical College/);
  });

  it('lets the referring hospital keep the baby, then refer again', async () => {
    const id = await sendReferral();
    store.docs.get(`referrals/${id}`)!.status = 'Rejected';
    await keepPatientAfterClosedReferral(id, actor);

    const patient = store.docs.get('patients/baby-1')!;
    expect(patient.outcome).toBe('In Progress');
    expect(patient).not.toHaveProperty('referredTo');
    expect(patient).not.toHaveProperty('releaseDate');
    const referral = referralDoc(id);
    expect(referral.status).toBe('Rejected');
    expect(referral.statusUpdates.at(-1)?.status).toBe('Kept at Referring Hospital');

    await expect(sendReferral()).resolves.toBeTruthy();
  });

  it('will not put back a baby whose referral is still open', async () => {
    const id = await sendReferral();
    await expect(keepPatientAfterClosedReferral(id, actor)).rejects.toThrow(/Only a declined referral/);
  });
});

describe('admitting at the receiving hospital', () => {
  it('starts from what was sent and makes a full new admission', async () => {
    const id = await sendReferral();
    const referral = referralDoc(id);
    const values = { ...admissionDefaults(referral), arrivalAt: '2026-12-06T09:00:00.000Z', weightOnArrival: 1.4, condition: 'Pink on CPAP' };
    expect(values.motherName).toBe('Rina Das');
    expect(admissionProblems(values, Date.parse('2026-12-06T10:00:00Z'))).toEqual([]);

    const patient = buildReferralAdmissionPatient(referral, values, { id: 'hosp-b', name: 'Medical College' });
    expect(patient).toMatchObject({
      institutionId: 'hosp-b',
      outcome: 'In Progress',
      admissionType: AdmissionType.OutbornHealthFacility,
      referringHospital: 'District Hospital',
      age: 5,
      ageUnit: AgeUnit.Days,
      birthWeight: 1.45,
      weightOnAdmission: 1.4,
      gestationalAgeCategory: 'Moderate to Late Preterm',
      metadata: { referralId: id, referringPatientId: 'baby-1' },
    });
    expect(JSON.stringify(patient)).not.toMatch(/undefined|null/);
  });

  it('lists what stops the admission', () => {
    const referral = { id: 'r', patientName: '', referralDetails: { diagnosisAtReferral: '' } } as unknown as Referral;
    const problems = admissionProblems({ ...admissionDefaults(referral), age: undefined, arrivalAt: '2030-01-01T00:00:00Z' }, Date.parse('2026-12-06T00:00:00Z'));
    expect(problems).toEqual([
      'Enter the baby’s name.',
      'The arrival time is in the future.',
      'Enter the date of birth or the age.',
      'Enter the diagnosis.',
      'Describe the condition on arrival.',
    ]);
  });
});

describe('following the baby to discharge', () => {
  it('maps the receiving hospital outcome to the referral status', () => {
    expect(referralStatusForOutcome({ outcome: 'Discharged' })?.status).toBe('Patient Discharged');
    expect(referralStatusForOutcome({ outcome: 'Deceased' })?.status).toBe('Patient Deceased');
    expect(referralStatusForOutcome({ outcome: 'Referred', referredTo: 'AIIMS' })).toMatchObject({ status: 'Patient Discharged', note: 'Referred on to AIIMS.' });
    expect(referralStatusForOutcome({ outcome: 'In Progress' })).toBeNull();
  });

  it('tells the referring hospital once, and only for the linked patient', async () => {
    const id = await sendReferral();
    Object.assign(store.docs.get(`referrals/${id}`)!, { status: 'Patient Admitted', receivingInstitutionPatientId: 'b-7' });
    const admitted = { id: 'b-7', institutionId: 'hosp-b', outcome: 'Discharged', metadata: { referralId: id } } as unknown as Patient;

    expect(await syncReferralFromPatient({ ...admitted, id: 'someone-else' }, actor)).toBe(false);
    expect(await syncReferralFromPatient(admitted, actor)).toBe(true);
    expect(referralDoc(id).status).toBe('Patient Discharged');
    expect(await syncReferralFromPatient(admitted, actor)).toBe(false);
    expect(referralDoc(id).statusUpdates).toHaveLength(2);
  });
});
