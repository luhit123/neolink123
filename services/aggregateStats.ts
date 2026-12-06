/**
 * Counts computed by Firestore on the server.
 *
 * The SuperAdmin screens used to download every patient record in every
 * hospital just to count them. That grows with the whole country's data: at
 * 100,000 records it is hundreds of MB per page view and the browser stalls.
 * A count query returns one number; Firestore bills one read per 1,000 index
 * entries it counts, and nothing else leaves the server (no patient data).
 */
import {
  collection,
  getCountFromServer,
  query,
  QueryConstraint,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebaseConfig';

/** Number of documents in `collectionName` matching `constraints`. */
export const countWhere = async (collectionName: string, ...constraints: QueryConstraint[]): Promise<number> => {
  const snap = await getCountFromServer(query(collection(db, collectionName), ...constraints));
  return snap.data().count;
};

/**
 * Number of documents whose `field` falls in [start, end). Older records keep
 * some dates as Firestore Timestamps and newer ones as ISO strings; a range
 * filter only matches one type, so both are counted and added.
 */
export const countInDateRange = async (
  collectionName: string,
  field: string,
  start: Date,
  end: Date,
  ...constraints: QueryConstraint[]
): Promise<number> => {
  const [asText, asTimestamp] = await Promise.all([
    countWhere(collectionName, ...constraints, where(field, '>=', start.toISOString()), where(field, '<', end.toISOString())),
    countWhere(collectionName, ...constraints, where(field, '>=', Timestamp.fromDate(start)), where(field, '<', Timestamp.fromDate(end))),
  ]);
  return asText + asTimestamp;
};

/** Runs `fn` over `items` with at most `limit` running at once. */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

/** Local midnight of `date` (the ward's day, not UTC). */
export const startOfLocalDay = (date = new Date()): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const addDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const PATIENT_OUTCOMES = ['In Progress', 'Discharged', 'Deceased', 'Referred', 'Step Down'] as const;

export interface InstitutionPatientCounts {
  total: number;
  active: number;
  discharged: number;
  deceased: number;
}

/** Patient counts for one institution (4 count queries). */
export const countInstitutionPatients = async (institutionId: string): Promise<InstitutionPatientCounts> => {
  const inst = where('institutionId', '==', institutionId);
  const [total, active, discharged, deceased] = await Promise.all([
    countWhere('patients', inst),
    countWhere('patients', inst, where('outcome', '==', 'In Progress')),
    countWhere('patients', inst, where('outcome', '==', 'Discharged')),
    countWhere('patients', inst, where('outcome', '==', 'Deceased')),
  ]);
  return { total, active, discharged, deceased };
};
