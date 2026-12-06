/**
 * Loads the data AI Analysis works on: the NeoLink patients the signed-in user
 * is allowed to read, converted in the browser to analysis cases (no names).
 */
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebaseConfig';
import type { AnalysisCase, Area, Dataset, Facility } from './types';
import type { Institution, Patient } from '../../types';
import { blocksFromPatients, districtsFromPatients, facilitiesFromInstitutions, patientToCase, withOccupancy } from './neolinkAdapter';

export interface AnalysisData {
  dataset: Dataset;
  areas: Area[];
  facilities: Facility[];
  cases: AnalysisCase[];
  loadedAt: number;
}

/** Whose records the reader may see: everything (SuperAdmin) or some institutions. */
export type AnalysisScope = { kind: 'all' } | { kind: 'institutions'; ids: string[] };

const cache = new Map<string, AnalysisData>();
const cacheKey = (scope: AnalysisScope) => (scope.kind === 'all' ? 'all' : [...scope.ids].sort().join(','));

/**
 * Real data: the NeoLink admissions the reader may see, converted to analysis
 * cases in the browser (names are never copied). Rules decide what can be read:
 * SuperAdmins and all-access Officials read every patient; everyone else reads
 * their institutions' patients only.
 */
const loadNeolinkAdmissions = async (scope: AnalysisScope): Promise<Omit<AnalysisData, 'loadedAt'>> => {
  let patients: Patient[] = [];
  if (scope.kind === 'all') {
    const snap = await getDocs(collection(db, 'patients'));
    patients = snap.docs.map((d) => ({ ...(d.data() as Patient), id: d.id }));
  } else {
    for (let i = 0; i < scope.ids.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'patients'), where('institutionId', 'in', scope.ids.slice(i, i + 30))));
      patients.push(...snap.docs.map((d) => ({ ...(d.data() as Patient), id: d.id })));
    }
  }
  // Institution names for the facility comparison. Non-SuperAdmins may only list active ones.
  let institutions: Institution[] = [];
  try {
    const snap = await getDocs(scope.kind === 'all'
      ? collection(db, 'institutions')
      : query(collection(db, 'institutions'), where('isActive', '==', true)));
    institutions = snap.docs.map((d) => ({ ...(d.data() as Institution), id: d.id }));
  } catch {
    // An all-access Official cannot list inactive institutions; fall back to active ones.
    const snap = await getDocs(query(collection(db, 'institutions'), where('isActive', '==', true)));
    institutions = snap.docs.map((d) => ({ ...(d.data() as Institution), id: d.id }));
  }
  const converted = patients.map(patientToCase).filter((c): c is AnalysisCase => c !== null);
  const used = new Set(converted.map((c) => c.reportingInstitutionId));
  const inUse = patients.filter((p) => used.has(p.institutionId));
  const facilities = facilitiesFromInstitutions(institutions.filter((i) => used.has(i.id)));
  return {
    dataset: 'live',
    cases: withOccupancy(converted, facilities),
    areas: [...districtsFromPatients(inUse), ...blocksFromPatients(inUse)],
    facilities,
  };
};

export const loadAnalysisData = async (scope: AnalysisScope, { refresh = false } = {}): Promise<AnalysisData> => {
  const key = cacheKey(scope);
  if (!refresh && cache.has(key)) return cache.get(key)!;
  const data: AnalysisData = { ...(await loadNeolinkAdmissions(scope)), loadedAt: Date.now() };
  cache.set(key, data);
  return data;
};

export const clearAnalysisCache = () => cache.clear();
