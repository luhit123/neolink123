/**
 * Patient records of one hospital, loaded only as far back as a screen needs.
 *
 * When the hospital's switch is on (institutions/{id}.patientQueryMode ==
 * 'bounded', set by scripts/backfillStay.mjs once every record carries its
 * `stay` field), the live query asks only for babies in care plus stays that
 * ended since `since` (see functions/src/stay.ts). Older records load on
 * demand ("history"), once per session, and are shared by every screen.
 *
 * With the switch off, or if the server cannot run the bounded query (index
 * not built yet), screens get the full list exactly as before.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { collection, doc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import type { FirestoreError } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import type { Patient } from '../types';
import { stayQueryStartKey } from '../services/patientStay';
import { toDashboardPatient } from '../utils/patientDates';

export type PatientQueryMode = 'bounded' | 'full';
export type ToPatient = (id: string, data: Record<string, unknown>) => Patient;

/** A record as stored (screens other than the Dashboard read records this way). */
export const toStoredPatient: ToPatient = (id, data) => ({ ...data, id } as Patient);

export const PATIENT_QUERY_MODE_FIELD = 'patientQueryMode';
const MODE_WAIT_MS = 4000;
const modeKey = (institutionId: string) => `neolink.patientQueryMode.${institutionId}`;

const readStoredMode = (institutionId?: string | null): PatientQueryMode | null => {
  if (!institutionId) return null;
  try {
    const v = window.localStorage.getItem(modeKey(institutionId));
    return v === 'bounded' || v === 'full' ? v : null;
  } catch {
    return null;
  }
};

const storeMode = (institutionId: string, mode: PatientQueryMode) => {
  try { window.localStorage.setItem(modeKey(institutionId), mode); } catch { /* private mode */ }
};

// The server refused the bounded query (its index is not built): use the full list this session.
let boundedUnavailable = false;
const isMissingIndex = (err: unknown) => (err as FirestoreError | undefined)?.code === 'failed-precondition';

/**
 * Whether this hospital's records can be loaded by period. Remembered on the
 * device so the next start does not wait for the server.
 */
export const usePatientQueryMode = (institutionId?: string | null): PatientQueryMode | null => {
  const [mode, setMode] = useState<PatientQueryMode | null>(() => readStoredMode(institutionId));

  useEffect(() => {
    if (!institutionId) { setMode(null); return; }
    setMode(readStoredMode(institutionId));
    let timer: number | undefined;
    const unsubscribe = onSnapshot(
      doc(db, 'institutions', institutionId),
      (snap) => {
        const fromCache = snap.metadata.fromCache;
        if (!snap.exists() && fromCache) {
          // Nothing on this device yet: give the server a moment, then load everything.
          if (timer === undefined) timer = window.setTimeout(() => setMode((m) => m ?? 'full'), MODE_WAIT_MS);
          return;
        }
        window.clearTimeout(timer);
        const next: PatientQueryMode = snap.get(PATIENT_QUERY_MODE_FIELD) === 'bounded' ? 'bounded' : 'full';
        storeMode(institutionId, next);
        setMode(next);
      },
      () => {
        window.clearTimeout(timer);
        setMode((m) => m ?? 'full');
      },
    );
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, [institutionId]);

  return mode === 'bounded' && boundedUnavailable ? 'full' : mode;
};

// ------------------------------------------------------------------ live list

export interface LivePatients {
  patients: Patient[];
  /** True until the first list for this hospital arrives. */
  loading: boolean;
  /** True while a changed period is being fetched (the previous list is still shown). */
  updating: boolean;
  error: string | null;
  /** True when the list holds every record of the hospital. */
  complete: boolean;
}

/**
 * Record-ID order, the order Firestore returns the full list in. The by-period
 * query returns records by end date instead; some calculations (e.g. the
 * held-out check of the risk models) depend on order, so keep it the same.
 */
const byId = (a: Patient, b: Patient) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const inIdOrder = (patients: Patient[]): Patient[] => patients.sort(byId);

interface LiveState {
  institutionId: string | null;
  key: string | null;
  patients: Patient[];
  error: string | null;
  complete: boolean;
}

/**
 * Live list. `sinceMs` is the earliest time the screen shows; null asks for
 * every record. Keep it stable (e.g. start of a day) so the query is not
 * rebuilt on every render.
 */
export const useLivePatients = (
  institutionId: string | null | undefined,
  mode: PatientQueryMode | null,
  sinceMs: number | null,
  toPatient: ToPatient = toDashboardPatient,
): LivePatients => {
  const [state, setState] = useState<LiveState>({ institutionId: null, key: null, patients: [], error: null, complete: false });
  const [fellBack, setFellBack] = useState(false);
  const sinceKey = mode === 'bounded' && !fellBack && sinceMs !== null ? stayQueryStartKey(sinceMs) : null;
  const queryKey = institutionId && mode ? `${institutionId}|${sinceKey ?? 'all'}` : null;

  useEffect(() => {
    if (!institutionId || !mode) return;
    const filters = [where('institutionId', '==', institutionId)];
    if (sinceKey) filters.push(where('stay.endKey', '>=', sinceKey));
    return onSnapshot(
      query(collection(db, 'patients'), ...filters),
      (snap) => {
        setState({
          institutionId,
          key: queryKey,
          patients: inIdOrder(snap.docs.map((d) => toPatient(d.id, d.data()))),
          error: null,
          complete: !sinceKey,
        });
      },
      (err) => {
        if (sinceKey && isMissingIndex(err)) {
          console.warn('Patient list: the by-period index is not ready; loading every record instead.');
          boundedUnavailable = true;
          setFellBack(true);
          return;
        }
        console.error('❌ Error loading patients:', err);
        setState({ institutionId, key: queryKey, patients: [], error: 'Could not load patient records.', complete: false });
      },
    );
    // toPatient is a module-level function at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institutionId, mode, sinceKey]);

  if (!institutionId) return { patients: [], loading: false, updating: false, error: null, complete: true };
  const mine = state.institutionId === institutionId;
  return {
    patients: mine ? state.patients : [],
    loading: !mine,
    updating: mine && state.key !== queryKey,
    error: mine ? state.error : null,
    complete: mine && state.complete,
  };
};

/** One-off load for reports: records shown from `sinceMs` on (null = all). */
export const fetchPatientsSince = async (
  institutionId: string,
  mode: PatientQueryMode | null,
  sinceMs: number | null,
  toPatient: ToPatient = toStoredPatient,
): Promise<Patient[]> => {
  const all = query(collection(db, 'patients'), where('institutionId', '==', institutionId));
  if (mode === 'bounded' && !boundedUnavailable && sinceMs !== null) {
    try {
      const snap = await getDocs(query(all, where('stay.endKey', '>=', stayQueryStartKey(sinceMs))));
      return inIdOrder(snap.docs.map((d) => toPatient(d.id, d.data())));
    } catch (err) {
      if (!isMissingIndex(err)) throw err;
      console.warn('Patient list: the by-period index is not ready; loading every record instead.');
      boundedUnavailable = true;
    }
  }
  const snap = await getDocs(all);
  return snap.docs.map((d) => toPatient(d.id, d.data()));
};

// ------------------------------------------------------------------ history (older records, on demand)

export type HistoryStatus = 'idle' | 'loading' | 'ready' | 'error';
export interface PatientHistory {
  status: HistoryStatus;
  patients: Patient[];
  loadedAt: number;
  refreshing: boolean;
}

const IDLE_HISTORY: PatientHistory = { status: 'idle', patients: [], loadedAt: 0, refreshing: false };
// The live list already holds every record (switch off): nothing older to load.
const FULL_LIST_HISTORY: PatientHistory = { status: 'ready', patients: [], loadedAt: 0, refreshing: false };
/** A loaded history is reused for this long before the next request reloads it. */
export const HISTORY_MAX_AGE_MS = 15 * 60_000;

const histories = new Map<string, PatientHistory>();
const pendingHistory = new Map<string, Promise<void>>();
const historyListeners = new Set<() => void>();

const setHistory = (institutionId: string, next: PatientHistory) => {
  histories.set(institutionId, next);
  historyListeners.forEach((fn) => fn());
};
const subscribeHistory = (fn: () => void) => {
  historyListeners.add(fn);
  return () => { historyListeners.delete(fn); };
};

/** Loads every record of the hospital once (Dashboard format), shared by all screens. */
export const loadPatientHistory = (institutionId: string, { force = false } = {}): Promise<void> => {
  const pending = pendingHistory.get(institutionId);
  if (pending) return pending;
  const current = histories.get(institutionId) ?? IDLE_HISTORY;
  if (!force && current.status === 'ready' && Date.now() - current.loadedAt < HISTORY_MAX_AGE_MS) return Promise.resolve();

  const hadCopy = current.status === 'ready';
  setHistory(institutionId, { ...current, status: hadCopy ? 'ready' : 'loading', refreshing: hadCopy });
  const job = getDocs(query(collection(db, 'patients'), where('institutionId', '==', institutionId)))
    .then((snap) => {
      setHistory(institutionId, {
        status: 'ready',
        patients: snap.docs.map((d) => toDashboardPatient(d.id, d.data())),
        loadedAt: Date.now(),
        refreshing: false,
      });
    })
    .catch((err) => {
      console.error('❌ Error loading older patient records:', err);
      const latest = histories.get(institutionId) ?? IDLE_HISTORY;
      setHistory(institutionId, { ...latest, status: hadCopy ? 'ready' : 'error', refreshing: false });
    })
    .finally(() => { pendingHistory.delete(institutionId); });
  pendingHistory.set(institutionId, job);
  return job;
};

/** Keep a loaded history in step with a save made on this device. */
export const patchHistoryPatient = (institutionId: string | null | undefined, patient: Patient) => {
  const h = institutionId ? histories.get(institutionId) : undefined;
  if (!institutionId || !h || h.status !== 'ready' || !h.patients.some((p) => p.id === patient.id)) return;
  setHistory(institutionId, { ...h, patients: h.patients.map((p) => (p.id === patient.id ? patient : p)) });
};

/** Drop deleted records from a loaded history. */
export const forgetHistoryPatients = (institutionId: string | null | undefined, ids: string[]) => {
  const h = institutionId ? histories.get(institutionId) : undefined;
  if (!institutionId || !h || !ids.length) return;
  const gone = new Set(ids);
  setHistory(institutionId, { ...h, patients: h.patients.filter((p) => !gone.has(p.id)) });
};

/** Forget every loaded history (sign-out). */
export const clearPatientHistory = () => {
  histories.clear();
  historyListeners.forEach((fn) => fn());
};

export const usePatientHistory = (institutionId: string | null | undefined, wanted: boolean): PatientHistory => {
  const entry = useSyncExternalStore(
    subscribeHistory,
    () => (institutionId ? histories.get(institutionId) : undefined) ?? IDLE_HISTORY,
    () => IDLE_HISTORY,
  );
  useEffect(() => {
    if (institutionId && wanted) void loadPatientHistory(institutionId);
  }, [institutionId, wanted]);
  return entry;
};

/** Live records first; older copies only for records the live list does not hold. */
export const mergePatients = (live: Patient[], older: Patient[]): Patient[] => {
  if (!older.length) return live;
  const liveIds = new Set(live.map((p) => p.id));
  return inIdOrder([...live, ...older.filter((p) => !liveIds.has(p.id))]);
};

// ------------------------------------------------------------------ the Dashboard's list

export interface InstitutionPatients {
  /** Live records, plus older ones once history has loaded. */
  patients: Patient[];
  loading: boolean;
  /** A changed period is being fetched; the previous list is still shown. */
  updating: boolean;
  error: string | null;
  mode: PatientQueryMode | null;
  /** True when `patients` holds every record of the hospital. */
  complete: boolean;
  history: PatientHistory;
  refreshHistory: () => void;
}

export const useInstitutionPatients = ({
  institutionId,
  since,
  needHistory,
}: {
  institutionId: string | null | undefined;
  /** Earliest time the current view shows (keep it stable, e.g. start of a day). */
  since: number;
  /** Load older records too (registry, All Time, death analysis…). */
  needHistory: boolean;
}): InstitutionPatients => {
  const mode = usePatientQueryMode(institutionId);
  const live = useLivePatients(institutionId, mode, since);
  const history = usePatientHistory(institutionId, needHistory && !live.complete && !live.loading);
  const older = live.complete ? [] : history.patients;
  const patients = useMemo(() => mergePatients(live.patients, older), [live.patients, older]);

  return {
    patients,
    loading: live.loading,
    updating: live.updating,
    error: live.error,
    mode,
    complete: live.complete || history.status === 'ready',
    history: live.complete ? FULL_LIST_HISTORY : history,
    refreshHistory: () => { if (institutionId && !live.complete) void loadPatientHistory(institutionId, { force: true }); },
  };
};
