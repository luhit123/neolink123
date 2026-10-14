import {
  collection,
  doc,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebaseConfig';
import { generateNTID } from '../utils/ntidGenerator';
import {
  Institution,
  Patient,
  Referral,
  ReferralDetails,
  ReferralStatusUpdate,
  Unit,
  UserRole,
  VitalSigns,
} from '../types';

const MAX_STATUS_HISTORY = 50;
const MAX_TEXT_LENGTH = 10_000;

type ReferralStatus = Referral['status'];

interface ReferralActor {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
}

interface CreateReferralInput {
  patient: Patient;
  currentInstitutionId: string;
  currentInstitutionName: string;
  receivingInstitution: Institution;
  userEmail: string;
  userRole: UserRole;
  userName: string;
  selectedUnit?: Unit;
  referralDetails: ReferralDetails;
  vitalSigns: VitalSigns;
  referralLetter?: string;
  priority: Referral['priority'];
}

const requireActor = (input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>): ReferralActor => {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('You must be signed in to manage referrals.');
  }

  return {
    uid: user.uid,
    email: (user.email || input.userEmail).trim().toLowerCase(),
    name: input.userName.trim().slice(0, 200),
    role: input.userRole,
  };
};

const boundedText = (value: string | undefined, fieldName: string, required = false): string => {
  const text = (value || '').trim();
  if (required && !text) throw new Error(`${fieldName} is required.`);
  if (text.length > MAX_TEXT_LENGTH) throw new Error(`${fieldName} is too long.`);
  return text;
};

const assertReferralDetails = (details: ReferralDetails) => {
  boundedText(details.reasonForReferral, 'Reason for referral', true);
  boundedText(details.diagnosisAtReferral, 'Diagnosis at referral', true);
  boundedText(details.conditionAtReferral, 'Patient condition', true);
  boundedText(details.investigationsPerformed, 'Investigations performed');
  boundedText(details.recommendedTreatment, 'Recommended treatment');
  boundedText(details.clinicalSummary, 'Clinical summary');

  if (!Array.isArray(details.treatmentsProvided) || details.treatmentsProvided.length > 100) {
    throw new Error('Treatments provided must contain at most 100 items.');
  }
  details.treatmentsProvided.forEach((treatment) => boundedText(treatment, 'Treatment'));
};

const createStatusUpdate = (
  actor: ReferralActor,
  status: string,
  notes?: string,
  condition?: string,
  vitalSigns?: VitalSigns,
): ReferralStatusUpdate & { updatedByUid: string } => ({
  timestamp: new Date().toISOString(),
  updatedBy: actor.name,
  updatedByEmail: actor.email,
  updatedByRole: actor.role,
  updatedByUid: actor.uid,
  status,
  ...(condition ? { condition: boundedText(condition, 'Patient condition') } : {}),
  ...(notes ? { notes: boundedText(notes, 'Notes') } : {}),
  ...(vitalSigns && Object.values(vitalSigns).some(Boolean) ? { vitalSigns } : {}),
});

const appendStatusUpdate = (
  current: ReferralStatusUpdate[] | undefined,
  next: ReferralStatusUpdate,
): ReferralStatusUpdate[] => {
  const history = Array.isArray(current) ? current : [];
  if (history.length >= MAX_STATUS_HISTORY) {
    throw new Error('This referral has reached its status-history limit.');
  }
  return [...history, next];
};

const assertStatusTransition = (current: ReferralStatus, next: ReferralStatus) => {
  const allowed: Record<ReferralStatus, ReferralStatus[]> = {
    Pending: ['Accepted', 'Rejected', 'Patient Admitted', 'Patient Did Not Arrive'],
    Accepted: ['Patient Admitted', 'Patient Did Not Arrive'],
    Rejected: [],
    'Patient Did Not Arrive': [],
    'Patient Admitted': ['Patient Discharged', 'Patient Deceased'],
    'Patient Discharged': [],
    'Patient Deceased': [],
  };

  if (!allowed[current]?.includes(next)) {
    throw new Error(`Cannot change referral status from ${current} to ${next}.`);
  }
};

/**
 * Create the referral and mark the source patient as referred atomically.
 * The transaction re-reads the patient and destination institution so a stale
 * browser view cannot route a referral to an inactive institution or a patient
 * that has already left the source institution.
 */
export const createReferral = async (input: CreateReferralInput): Promise<string> => {
  const actor = requireActor(input);
  assertReferralDetails(input.referralDetails);

  if (!input.currentInstitutionId || input.currentInstitutionId === input.receivingInstitution.id) {
    throw new Error('A referral must be sent to a different institution.');
  }
  if (input.receivingInstitution.id.startsWith('custom_')) {
    throw new Error('Only verified institutions in the referral network can receive referrals.');
  }

  const patientRef = doc(db, 'patients', input.patient.id);
  const destinationRef = doc(db, 'institutions', input.receivingInstitution.id);
  const referralRef = doc(collection(db, 'referrals'));
  const now = new Date().toISOString();
  const initialUpdate = createStatusUpdate(actor, 'Referral Created', 'Patient referral initiated.');

  await runTransaction(db, async (transaction) => {
    const patientSnapshot = await transaction.get(patientRef);
    const destinationSnapshot = await transaction.get(destinationRef);

    if (!patientSnapshot.exists()) throw new Error('The patient record could not be found.');
    if (!destinationSnapshot.exists() || destinationSnapshot.data().isActive === false) {
      throw new Error('The receiving institution is not available.');
    }

    const patientData = patientSnapshot.data();
    if (patientData.institutionId !== input.currentInstitutionId) {
      throw new Error('This patient no longer belongs to your institution.');
    }

    const outcome = String(patientData.outcome || input.patient.outcome || '').toLowerCase();
    if (['discharged', 'deceased', 'referred'].includes(outcome)) {
      throw new Error('A discharged, deceased, or already referred patient cannot be referred again.');
    }

    const destination = destinationSnapshot.data();
    const referral = {
      patientId: input.patient.id,
      patientName: boundedText(patientData.name || input.patient.name, 'Patient name', true),
      patientAge: Number(patientData.age ?? input.patient.age),
      patientAgeUnit: patientData.ageUnit || input.patient.ageUnit,
      patientGender: patientData.gender || input.patient.gender,
      patientAdmissionDate: patientData.admissionDate || input.patient.admissionDate,
      fromInstitutionId: input.currentInstitutionId,
      fromInstitutionName: boundedText(input.currentInstitutionName, 'Referring institution', true),
      fromUnit: patientData.unit || input.patient.unit,
      referredBy: actor.name,
      referredByEmail: actor.email,
      referredByRole: actor.role,
      referredByUid: actor.uid,
      referralDate: now,
      toInstitutionId: input.receivingInstitution.id,
      toInstitutionName: boundedText(destination.name || input.receivingInstitution.name, 'Receiving institution', true),
      ...(input.selectedUnit ? { toUnit: input.selectedUnit } : {}),
      referralDetails: {
        ...input.referralDetails,
        vitalSignsAtReferral: input.vitalSigns,
      },
      ...(input.referralLetter ? { referralLetter: boundedText(input.referralLetter, 'Referral letter') } : {}),
      status: 'Pending' as const,
      statusUpdates: [initialUpdate],
      createdAt: now,
      lastUpdatedAt: now,
      lastUpdatedByUid: actor.uid,
      createdByUid: actor.uid,
      isRead: false,
      priority: input.priority || 'Medium',
    };

    transaction.set(referralRef, referral);
    transaction.update(patientRef, {
      outcome: 'Referred',
      referralReason: input.referralDetails.reasonForReferral.trim(),
      referredTo: destination.name || input.receivingInstitution.name,
      releaseDate: now,
      lastUpdatedBy: actor.role,
      lastUpdatedByEmail: actor.email,
      lastEditedAt: now,
      'metadata.lastUpdatedBy': actor.email,
      'metadata.lastUpdatedAt': now,
    });
  });

  return referralRef.id;
};

export const markReferralRead = async (referralId: string, input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>) => {
  const actor = requireActor(input);
  await updateDoc(doc(db, 'referrals', referralId), {
    isRead: true,
    lastUpdatedAt: new Date().toISOString(),
    lastUpdatedByUid: actor.uid,
  });
};

export const acceptReferral = async (referralId: string, input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>) => {
  const actor = requireActor(input);
  await runTransaction(db, async (transaction) => {
    const referralRef = doc(db, 'referrals', referralId);
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;
    if (referral.status !== 'Pending') throw new Error('Only pending referrals can be accepted.');
    const update = createStatusUpdate(actor, 'Accepted', 'Referral accepted. Patient awaiting admission.');
    transaction.update(referralRef, {
      status: 'Accepted',
      acceptedBy: actor.name,
      acceptedByEmail: actor.email,
      acceptedAt: update.timestamp,
      lastUpdatedAt: update.timestamp,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, update),
      isRead: true,
    });
  });
};

export const rejectReferral = async (referralId: string, reason: string, input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>) => {
  const actor = requireActor(input);
  const rejectionReason = boundedText(reason, 'Rejection reason', true);
  await runTransaction(db, async (transaction) => {
    const referralRef = doc(db, 'referrals', referralId);
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;
    if (referral.status !== 'Pending') throw new Error('Only pending referrals can be rejected.');
    const update = createStatusUpdate(actor, 'Rejected', rejectionReason);
    transaction.update(referralRef, {
      status: 'Rejected',
      responseNotes: rejectionReason,
      lastUpdatedAt: update.timestamp,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, update),
      isRead: true,
    });
  });
};

/** Record that the referred patient did not arrive at the receiving institution. */
export const markReferralDidNotArrive = async (
  referralId: string,
  reason: string,
  input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>,
) => {
  const actor = requireActor(input);
  const boundedReason = boundedText(reason, 'Reason patient did not arrive', true);

  await runTransaction(db, async (transaction) => {
    const referralRef = doc(db, 'referrals', referralId);
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;
    if (referral.status !== 'Pending' && referral.status !== 'Accepted') {
      throw new Error('Only pending or accepted referrals can be marked as not arrived.');
    }

    const update = createStatusUpdate(actor, 'Patient Did Not Arrive', boundedReason);
    transaction.update(referralRef, {
      status: 'Patient Did Not Arrive',
      responseNotes: boundedReason,
      lastUpdatedAt: update.timestamp,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, update),
      isRead: true,
    });
  });
};

/**
 * Admit a referred patient into the receiving institution in one transaction.
 * The receiving patient record and referral status are written together, so a
 * successful admission always appears in the receiving institution dashboard.
 */
export const admitReferral = async (
  referralId: string,
  patient: Patient,
  condition: string,
  input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>,
): Promise<string> => {
  const actor = requireActor(input);
  if (![UserRole.SuperAdmin, UserRole.Admin, UserRole.Doctor].includes(actor.role)) {
    throw new Error('Only an administrator or doctor can admit a referred patient.');
  }

  const patientName = boundedText(patient.name, 'Patient name', true);
  const boundedCondition = boundedText(condition, 'Patient condition', true);
  if (!Number.isFinite(patient.age) || patient.age < 0) {
    throw new Error('Please enter a valid patient age.');
  }
  if (!patient.institutionId || !patient.institutionName) {
    throw new Error('Receiving institution details are required.');
  }

  const referralRef = doc(db, 'referrals', referralId);
  const receivingPatientRef = doc(collection(db, 'patients'));
  const now = new Date().toISOString();

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;

    if (referral.status !== 'Pending' && referral.status !== 'Accepted') {
      throw new Error('Only pending or accepted referrals can be admitted.');
    }
    if (referral.receivingInstitutionPatientId) {
      throw new Error('This referral is already linked to an admitted patient.');
    }
    if (patient.institutionId !== referral.toInstitutionId) {
      throw new Error('The receiving patient must belong to the referral destination institution.');
    }

    const statusUpdate = createStatusUpdate(
      actor,
      'Patient Admitted',
      'Patient arrived and was admitted at the receiving institution.',
      boundedCondition,
    );

    const receivingPatient = {
      ...patient,
      id: receivingPatientRef.id,
      name: patientName,
      ntid: patient.ntid || generateNTID(patient.institutionName),
      admissionDate: patient.admissionDate || now,
      admissionDateTime: patient.admissionDateTime || patient.admissionDate || now,
      outcome: 'In Progress' as const,
      progressNotes: Array.isArray(patient.progressNotes) ? patient.progressNotes : [],
      isDraft: false,
      createdAt: patient.createdAt || now,
      createdBy: actor.role,
      createdByEmail: actor.email,
      createdByName: actor.name,
      lastUpdatedBy: actor.role,
      lastUpdatedByEmail: actor.email,
      lastUpdatedByName: actor.name,
      lastEditedAt: now,
      referralReason: patient.referralReason || referral.referralDetails.reasonForReferral,
      referringHospital: patient.referringHospital || referral.fromInstitutionName,
      metadata: {
        ...(patient.metadata || {}),
        referralId,
        referringPatientId: referral.patientId,
        referredFromInstitutionId: referral.fromInstitutionId,
        referredFromInstitutionName: referral.fromInstitutionName,
        referralDate: referral.referralDate,
        admittedFromReferralAt: now,
      },
    } satisfies Patient;

    transaction.set(receivingPatientRef, receivingPatient);
    transaction.update(referralRef, {
      status: 'Patient Admitted',
      receivingInstitutionPatientId: receivingPatientRef.id,
      acceptedBy: referral.acceptedBy || actor.name,
      acceptedByEmail: referral.acceptedByEmail || actor.email,
      acceptedAt: referral.acceptedAt || now,
      lastUpdatedAt: now,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, statusUpdate),
      isRead: true,
    });
  });

  return receivingPatientRef.id;
};

export const updateReferralStatus = async (
  referralId: string,
  nextStatus: ReferralStatus,
  condition: string,
  notes: string,
  vitalSigns: VitalSigns,
  input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>,
) => {
  const actor = requireActor(input);
  const boundedCondition = boundedText(condition, 'Patient condition', true);
  const boundedNotes = boundedText(notes, 'Notes');

  await runTransaction(db, async (transaction) => {
    const referralRef = doc(db, 'referrals', referralId);
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;
    assertStatusTransition(referral.status, nextStatus);
    const update = createStatusUpdate(actor, nextStatus, boundedNotes, boundedCondition, vitalSigns);
    transaction.update(referralRef, {
      status: nextStatus,
      lastUpdatedAt: update.timestamp,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, update),
      isRead: true,
    });
  });
};

export const updateReferralDate = async (
  referralId: string,
  referralDate: string,
  input: Pick<CreateReferralInput, 'userEmail' | 'userName' | 'userRole'>,
) => {
  const actor = requireActor(input);
  const parsedDate = new Date(referralDate);
  if (Number.isNaN(parsedDate.getTime())) throw new Error('Please enter a valid referral date and time.');
  const normalizedDate = parsedDate.toISOString();

  await runTransaction(db, async (transaction) => {
    const referralRef = doc(db, 'referrals', referralId);
    const snapshot = await transaction.get(referralRef);
    if (!snapshot.exists()) throw new Error('Referral not found.');
    const referral = snapshot.data() as Referral;
    if (['Rejected', 'Patient Did Not Arrive', 'Patient Discharged', 'Patient Deceased'].includes(referral.status)) {
      throw new Error('The referral date cannot be changed after the referral is closed.');
    }
    const now = new Date().toISOString();
    const update = createStatusUpdate(actor, 'Referral Date Updated', `Referral date changed to ${normalizedDate}.`);
    transaction.update(referralRef, {
      referralDate: normalizedDate,
      lastUpdatedAt: now,
      lastUpdatedByUid: actor.uid,
      statusUpdates: appendStatusUpdate(referral.statusUpdates, update),
    });
  });
};
