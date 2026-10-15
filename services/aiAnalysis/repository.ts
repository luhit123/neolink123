/**
 * Reading and writing AI Analysis data in Firestore (named database "neolink").
 *
 *   ai_areas        state → village, with travel times
 *   ai_facilities   facility capacity and staffing
 *   ai_cases        one record per pregnancy/baby, no names
 *   ai_identities   names and phone numbers, restricted (see firestore.rules)
 *
 * Every document carries `dataset` ('sample' | 'live') so the demo data can be
 * loaded and removed without touching real records.
 */
import {
  collection, doc, getCountFromServer, getDoc, getDocs, limit, query, where, writeBatch,
} from 'firebase/firestore';
import { db } from '../../firebaseConfig';
import { AI_COLLECTIONS } from './types';
import type { AnalysisCase, Area, CaseIdentity, Dataset, Facility } from './types';
import type { Institution, Patient } from '../../types';
import { generateSampleDataset } from './sampleData';
import { districtsFromPatients, facilitiesFromInstitutions, patientToCase } from './neolinkAdapter';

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
const cacheKey = (dataset: Dataset, scope: AnalysisScope) =>
  `${dataset}:${scope.kind === 'all' ? 'all' : [...scope.ids].sort().join(',')}`;

const readAll = async <T>(name: string, dataset: Dataset): Promise<T[]> => {
  const snap = await getDocs(query(collection(db, name), where('dataset', '==', dataset)));
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
};

/** Firestore `in` accepts at most 30 values. */
const readCasesFor = async (dataset: Dataset, institutionIds: string[]): Promise<AnalysisCase[]> => {
  const out: AnalysisCase[] = [];
  for (let i = 0; i < institutionIds.length; i += 30) {
    const snap = await getDocs(query(
      collection(db, AI_COLLECTIONS.cases),
      where('dataset', '==', dataset),
      where('reportingInstitutionId', 'in', institutionIds.slice(i, i + 30)),
    ));
    out.push(...snap.docs.map((d) => ({ ...(d.data() as AnalysisCase), id: d.id })));
  }
  return out;
};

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
  const cases = patients.map(patientToCase).filter((c): c is AnalysisCase => c !== null);
  const used = new Set(cases.map((c) => c.reportingInstitutionId));
  return {
    dataset: 'live',
    cases,
    areas: districtsFromPatients(patients.filter((p) => used.has(p.institutionId))),
    facilities: facilitiesFromInstitutions(institutions.filter((i) => used.has(i.id))),
  };
};

export const loadAnalysisData = async (
  dataset: Dataset,
  scope: AnalysisScope,
  { refresh = false } = {}
): Promise<AnalysisData> => {
  const key = cacheKey(dataset, scope);
  if (!refresh && cache.has(key)) return cache.get(key)!;
  if (dataset === 'live') {
    // Field data entry (ai_cases, step 9) will be merged here once it exists.
    const data: AnalysisData = { ...(await loadNeolinkAdmissions(scope)), loadedAt: Date.now() };
    cache.set(key, data);
    return data;
  }
  const [areas, facilities, cases] = await Promise.all([
    readAll<Area>(AI_COLLECTIONS.areas, dataset),
    readAll<Facility>(AI_COLLECTIONS.facilities, dataset),
    // Sample data is shared demo data; real cases are limited to the reader's institutions.
    scope.kind === 'all' || dataset === 'sample'
      ? readAll<AnalysisCase>(AI_COLLECTIONS.cases, dataset)
      : readCasesFor(dataset, scope.ids),
  ]);
  const data: AnalysisData = { dataset, areas, facilities, cases, loadedAt: Date.now() };
  cache.set(key, data);
  return data;
};

export const clearAnalysisCache = () => cache.clear();

/** Number of sample cases currently stored. */
export const countSampleCases = async (): Promise<number> => {
  const snap = await getCountFromServer(query(collection(db, AI_COLLECTIONS.cases), where('dataset', '==', 'sample')));
  return snap.data().count;
};

const BATCH_SIZE = 400; // Firestore allows 500 writes per batch

export type Progress = (done: number, total: number) => void;

/** Generate the sample districts and write them (SuperAdmin only). */
export const loadSampleData = async (onProgress?: Progress): Promise<{ cases: number; areas: number; facilities: number }> => {
  const ds = generateSampleDataset();
  const writes: Array<[string, string, object]> = [
    ...ds.areas.map((a) => [AI_COLLECTIONS.areas, a.id, a] as [string, string, object]),
    ...ds.facilities.map((f) => [AI_COLLECTIONS.facilities, f.id, f] as [string, string, object]),
    ...ds.cases.map((c) => [AI_COLLECTIONS.cases, c.id, c] as [string, string, object]),
    ...ds.identities.map((i) => [AI_COLLECTIONS.identities, i.caseId, i] as [string, string, object]),
  ];
  for (let i = 0; i < writes.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const [name, id, data] of writes.slice(i, i + BATCH_SIZE)) batch.set(doc(db, name, id), data);
    await batch.commit();
    onProgress?.(Math.min(i + BATCH_SIZE, writes.length), writes.length);
  }
  clearAnalysisCache();
  return { cases: ds.cases.length, areas: ds.areas.length, facilities: ds.facilities.length };
};

/** Delete every sample document; real ('live') records are never touched. */
export const removeSampleData = async (onProgress?: Progress): Promise<number> => {
  let removed = 0;
  for (const name of [AI_COLLECTIONS.identities, AI_COLLECTIONS.cases, AI_COLLECTIONS.facilities, AI_COLLECTIONS.areas]) {
    for (;;) {
      const snap = await getDocs(query(collection(db, name), where('dataset', '==', 'sample'), limit(BATCH_SIZE)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      removed += snap.size;
      onProgress?.(removed, 0);
    }
  }
  clearAnalysisCache();
  return removed;
};

/** Name and contact for one case. Only works for people the rules allow. */
export const getCaseIdentity = async (caseId: string): Promise<CaseIdentity | null> => {
  const snap = await getDoc(doc(db, AI_COLLECTIONS.identities, caseId));
  return snap.exists() ? (snap.data() as CaseIdentity) : null;
};
