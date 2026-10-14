/**
 * Security rules for the AI Analysis collections (ai_areas, ai_facilities,
 * ai_cases, ai_identities). Run with: npm run test:rules
 */
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  setupFirestoreTests,
  cleanupFirestoreTests,
  clearFirestoreData,
  getAuthenticatedContext,
  getUnauthenticatedContext,
  assertFails,
  assertSucceeds,
  seedTestData,
  testContexts,
} from '../utils/firebaseTestUtils';

const EMULATOR_AVAILABLE = process.env.FIRESTORE_EMULATOR_HOST !== undefined;

const assignedOfficial = () => getAuthenticatedContext('official-assigned', { email: 'district@health.gov' });

describe.skipIf(!EMULATOR_AVAILABLE)('AI Analysis rules', () => {
  beforeAll(async () => { await setupFirestoreTests(); });
  afterAll(async () => { await cleanupFirestoreTests(); });

  beforeEach(async () => {
    await clearFirestoreData();
    await seedTestData({
      superAdmins: [{ id: 'super@neolink.com' }],
      users: [
        { id: 'doctor-a-123', email: 'doctor@hospital-a.com', role: 'Doctor', institutionId: 'hospital-a' },
        { id: 'doctor-b-456', email: 'doctor@hospital-b.com', role: 'Doctor', institutionId: 'hospital-b' },
        { id: 'admin-a-789', email: 'admin@hospital-a.com', role: 'Admin', institutionId: 'hospital-a' },
        { id: 'nurse-a-111', email: 'nurse@hospital-a.com', role: 'Nurse', institutionId: 'hospital-a' },
        { id: 'official-111', email: 'official@health.gov', role: 'Official', canViewAllInstitutions: true },
        { id: 'official-assigned', email: 'district@health.gov', role: 'Official', canViewAllInstitutions: false, assignedInstitutionIds: ['hospital-a'] },
      ],
      ai_areas: [{ id: 'area-1', dataset: 'sample', level: 'district', name: 'Kalapani' }],
      ai_facilities: [{ id: 'fac-1', dataset: 'sample', name: 'Kalapani DH', level: 'DH' }],
      ai_cases: [
        { id: 'sample-1', dataset: 'sample', reportingInstitutionId: 'sample-fac', outcome: 'died' },
        { id: 'live-a', dataset: 'live', reportingInstitutionId: 'hospital-a', outcome: 'alive' },
        { id: 'live-b', dataset: 'live', reportingInstitutionId: 'hospital-b', outcome: 'alive' },
      ],
      ai_identities: [
        { id: 'sample-1', dataset: 'sample', reportingInstitutionId: 'sample-fac', motherName: 'Sample Mother' },
        { id: 'live-a', dataset: 'live', reportingInstitutionId: 'hospital-a', motherName: 'Mother A' },
        { id: 'live-b', dataset: 'live', reportingInstitutionId: 'hospital-b', motherName: 'Mother B' },
      ],
    });
  });

  it('denies everything without sign-in', async () => {
    const anon = getUnauthenticatedContext().firestore();
    await assertFails(anon.doc('ai_cases/sample-1').get());
    await assertFails(anon.doc('ai_areas/area-1').get());
    await assertFails(anon.doc('ai_identities/sample-1').get());
  });

  it('lets doctors, admins and officials read areas and facilities, but not nurses', async () => {
    await assertSucceeds(testContexts.getDoctorHospitalA().firestore().doc('ai_areas/area-1').get());
    await assertSucceeds(testContexts.getAdminHospitalA().firestore().doc('ai_facilities/fac-1').get());
    await assertSucceeds(testContexts.getOfficial().firestore().doc('ai_areas/area-1').get());
    await assertFails(testContexts.getNurseHospitalA().firestore().doc('ai_areas/area-1').get());
  });

  it('shows sample cases to everyone in the section', async () => {
    await assertSucceeds(testContexts.getOfficial().firestore().doc('ai_cases/sample-1').get());
    await assertSucceeds(testContexts.getDoctorHospitalB().firestore().doc('ai_cases/sample-1').get());
    await assertSucceeds(
      testContexts.getOfficial().firestore().collection('ai_cases').where('dataset', '==', 'sample').get()
    );
    await assertFails(testContexts.getNurseHospitalA().firestore().doc('ai_cases/sample-1').get());
  });

  it('keeps real cases inside the reporting institution', async () => {
    const doctorA = testContexts.getDoctorHospitalA().firestore();
    await assertSucceeds(doctorA.doc('ai_cases/live-a').get());
    await assertFails(doctorA.doc('ai_cases/live-b').get());
    // An unfiltered query could return other hospitals' cases, so it is refused.
    await assertFails(doctorA.collection('ai_cases').get());
    await assertSucceeds(
      doctorA.collection('ai_cases').where('dataset', '==', 'live').where('reportingInstitutionId', '==', 'hospital-a').get()
    );
  });

  it('limits officials to their assigned institutions', async () => {
    await assertSucceeds(assignedOfficial().firestore().doc('ai_cases/live-a').get());
    await assertFails(assignedOfficial().firestore().doc('ai_cases/live-b').get());
    await assertSucceeds(testContexts.getOfficial().firestore().doc('ai_cases/live-b').get());
  });

  it('shows names only to SuperAdmins and the reporting hospital’s doctors and admins', async () => {
    await assertSucceeds(testContexts.getSuperAdmin().firestore().doc('ai_identities/live-b').get());
    await assertSucceeds(testContexts.getDoctorHospitalA().firestore().doc('ai_identities/live-a').get());
    await assertSucceeds(testContexts.getAdminHospitalA().firestore().doc('ai_identities/live-a').get());
    await assertFails(testContexts.getDoctorHospitalA().firestore().doc('ai_identities/live-b').get());
    await assertFails(testContexts.getNurseHospitalA().firestore().doc('ai_identities/live-a').get());
    // Officials see numbers and areas, never names.
    await assertFails(testContexts.getOfficial().firestore().doc('ai_identities/live-a').get());
    await assertFails(testContexts.getOfficial().firestore().doc('ai_identities/sample-1').get());
  });

  it('only SuperAdmins load or remove data', async () => {
    const sa = testContexts.getSuperAdmin().firestore();
    await assertSucceeds(sa.doc('ai_cases/sample-2').set({ dataset: 'sample', reportingInstitutionId: 'x' }));
    await assertFails(sa.doc('ai_cases/sample-3').set({ dataset: 'made-up', reportingInstitutionId: 'x' }));
    await assertSucceeds(sa.doc('ai_cases/sample-1').delete());
    await assertSucceeds(sa.doc('ai_identities/sample-1').delete());

    const doctorA = testContexts.getDoctorHospitalA().firestore();
    await assertFails(doctorA.doc('ai_cases/new').set({ dataset: 'live', reportingInstitutionId: 'hospital-a' }));
    await assertFails(doctorA.doc('ai_cases/live-a').delete());
    await assertFails(doctorA.doc('ai_areas/area-2').set({ dataset: 'live', level: 'village' }));
    await assertFails(testContexts.getOfficial().firestore().doc('ai_identities/x').set({ dataset: 'live' }));
  });
});
