import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/v2';
import { db } from './firebaseAdmin';
import { computeStay, sameStay } from './stay';

// gRPC FAILED_PRECONDITION: the record changed after this event was raised.
const FAILED_PRECONDITION = 9;

/**
 * Keeps `patients/{id}.stay` correct (see ./stay.ts). Runs after every write to
 * a patient record and writes only when the stored value is missing or wrong,
 * so its own write ends the chain. The app usually sets the same value itself;
 * this covers older app versions, admin scripts and anything else.
 *
 * Lives in Mumbai (asia-south1) because Firestore triggers must run in the
 * database's region, unlike the 1st-gen functions in Singapore.
 */
export const syncPatientStay = onDocumentWritten(
  {
    document: 'patients/{patientId}',
    database: 'neolink',
    region: 'asia-south1',
    memory: '256MiB',
    timeoutSeconds: 60,
    maxInstances: 20,
  },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() ?? {};
    const next = computeStay(data);
    if (sameStay(data.stay, next)) return;
    try {
      // Only if nobody has written since: a newer write raises its own event.
      await db.doc(`patients/${event.params.patientId}`).update({ stay: next }, { lastUpdateTime: after.updateTime });
    } catch (err: any) {
      if (err?.code === FAILED_PRECONDITION) return;
      logger.error('syncPatientStay: could not update stay', { patientId: event.params.patientId, code: err?.code });
      throw err;
    }
  },
);
