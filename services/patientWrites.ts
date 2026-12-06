/**
 * Safe writes to a patient record (`patients/{id}`).
 *
 * Why this exists: screens used to save a change by writing the WHOLE patient
 * object back (`updateDoc(ref, { ...patient })`). The copy on screen is often
 * minutes old, so when two people worked on the same baby the later save
 * silently put back the older copy: a colleague's progress note disappeared.
 * The more staff use the app at once, the more often that happens.
 *
 * Here a save writes only the fields that actually changed:
 *  - New progress notes are appended with `arrayUnion`, which the server
 *    applies atomically, so two people adding notes at once both keep theirs.
 *    It also works offline: the write is queued and sent when back online.
 *  - Editing or deleting a note (admins) runs in a transaction against the
 *    server's current list, so it removes or changes only that note.
 *  - Other array fields that only grew (edit history, lab results, siblings)
 *    are appended the same way. Any other field is written only if it changed.
 *
 * It also checks the record size before writing. Firestore refuses a record
 * over 1 MiB; very long stays with many notes get close to that.
 */
import { arrayUnion, doc, getDoc, runTransaction, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import type { Patient, ProgressNote } from '../types';
import { stayChange } from './patientStay';

/** Firestore's hard limit for one document. */
export const FIRESTORE_MAX_DOC_BYTES = 1_048_576;
/** Refuse to write above this estimate (a little under the hard limit). */
export const PATIENT_DOC_BLOCK_BYTES = 1_030_000;
/** Log a warning above this estimate so oversized records can be found early. */
export const PATIENT_DOC_WARN_BYTES = 750_000;

/** Fields a save must never change. */
// `stay` is derived from the other fields (see services/patientStay), never copied from a screen.
const NEVER_WRITTEN = new Set(['id', 'institutionId', 'stay']);

type AnyRecord = Record<string, unknown>;

export class PatientRecordTooLargeError extends Error {
  constructor(public readonly estimatedBytes: number) {
    super(
      `This baby's record is too large to save (about ${Math.round(estimatedBytes / 1024)} KB; the limit is 1024 KB). ` +
      'Nothing was lost on this screen. Please tell your NeoLink administrator so older notes can be archived.',
    );
    this.name = 'PatientRecordTooLargeError';
  }
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

const isPlainObject = (v: unknown): v is AnyRecord =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

const millisOf = (v: unknown): number | null => {
  if (v instanceof Date) return v.getTime();
  if (v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return null;
};

/**
 * Deep equality for Firestore-shaped values. `null` and `undefined` count as
 * the same ("no value"), so a form that turns a missing field into `null`
 * does not cause a write.
 */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  const ma = millisOf(a);
  const mb = millisOf(b);
  if (ma !== null || mb !== null) return ma === mb;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameValue(x, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ao = a as AnyRecord;
    const bo = b as AnyRecord;
    const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
    for (const k of keys) if (!sameValue(ao[k], bo[k])) return false;
    return true;
  }
  return false;
};

/**
 * Firestore cannot store `undefined`. Objects drop such keys (the app sets
 * ignoreUndefinedProperties) but an `undefined` array element is an error, so
 * it becomes `null`. Timestamps, Dates and other class instances are kept.
 */
export const firestoreSafe = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : firestoreSafe(v))) as T;
  if (isPlainObject(value)) {
    const out: AnyRecord = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = firestoreSafe(v);
    return out as T;
  }
  return value;
};

/**
 * Identity of a progress note. Newer notes carry an id; older ones are told
 * apart by their time and author.
 */
export const noteKey = (n: ProgressNote): string =>
  n.id ? `id:${n.id}` : `t:${n.date ?? n.timestamp ?? ''}|${n.addedByEmail ?? n.authorEmail ?? n.addedBy ?? n.authorName ?? ''}`;

export interface NotesChange {
  added: ProgressNote[];
  removed: Set<string>;
  edited: Map<string, ProgressNote>;
}

export const diffNotes = (before: ProgressNote[] = [], after: ProgressNote[] = []): NotesChange => {
  const beforeByKey = new Map(before.map((n) => [noteKey(n), n]));
  const afterKeys = new Set<string>();
  const added: ProgressNote[] = [];
  const edited = new Map<string, ProgressNote>();
  for (const n of after) {
    const key = noteKey(n);
    afterKeys.add(key);
    const old = beforeByKey.get(key);
    if (!old) added.push(n);
    else if (!sameValue(old, n)) edited.set(key, n);
  }
  const removed = new Set([...beforeByKey.keys()].filter((k) => !afterKeys.has(k)));
  return { added, removed, edited };
};

/**
 * Applies one person's note changes to the server's current list: removes and
 * edits only the notes that person touched, keeps everyone else's notes, and
 * appends new ones that are not there yet.
 */
export const mergeNotes = (server: ProgressNote[] = [], change: NotesChange): ProgressNote[] => {
  const merged = server
    .filter((n) => !change.removed.has(noteKey(n)))
    .map((n) => change.edited.get(noteKey(n)) ?? n);
  const present = new Set(merged.map(noteKey));
  for (const n of change.added) if (!present.has(noteKey(n))) merged.push(n);
  return merged;
};

/**
 * Size of a value as Firestore counts it (field names + values), see
 * https://firebase.google.com/docs/firestore/storage-size
 */
export const estimateFirestoreSize = (value: unknown): number => {
  if (value == null) return 1;
  if (typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return new TextEncoder().encode(value).length + 1;
  if (millisOf(value) !== null) return 8;
  if (Array.isArray(value)) return value.reduce((s: number, v) => s + estimateFirestoreSize(v), 0);
  if (typeof value === 'object') {
    let size = 0;
    for (const [k, v] of Object.entries(value as AnyRecord)) {
      if (v === undefined) continue;
      size += new TextEncoder().encode(k).length + 1 + estimateFirestoreSize(v);
    }
    return size;
  }
  return 8;
};

/** Document size including the document name and fixed overhead. */
export const estimatePatientDocSize = (patient: AnyRecord, patientId: string): number =>
  // name: "patients/<id>" (each segment + 1) + 16 bytes; document overhead 32 bytes
  new TextEncoder().encode('patients').length + 1 + new TextEncoder().encode(patientId).length + 1 + 16 +
  estimateFirestoreSize(patient) + 32;

export type BaseKind = 'exact' | 'latest';

export interface PatientUpdatePlan {
  /** Plain field writes (top-level fields that changed). */
  fields: AnyRecord;
  /** Array fields that only grew: elements to append with arrayUnion. */
  appends: Record<string, unknown[]>;
  /** Note edits/removals that must be merged with the server list in a transaction. */
  notesMerge: NotesChange | null;
  /** The record as it will look after the write (for the size check). */
  projected: AnyRecord;
}

/**
 * Works out what to write.
 *
 * `base` is the copy the change was made from:
 *  - 'exact': the screen built `after` from exactly this copy, so removed or
 *    edited notes are real removals/edits.
 *  - 'latest': the newest copy we know of, which may be newer than the one the
 *    screen started from. Notes are then only ever added, never removed or
 *    edited, so an out-of-date screen cannot delete a colleague's note.
 */
export const planPatientUpdate = (after: AnyRecord, base: AnyRecord, kind: BaseKind): PatientUpdatePlan => {
  const fields: AnyRecord = {};
  const appends: Record<string, unknown[]> = {};
  let notesMerge: NotesChange | null = null;
  const projected: AnyRecord = { ...base };

  for (const [key, value] of Object.entries(after)) {
    if (NEVER_WRITTEN.has(key) || value === undefined) continue;
    const old = base[key];
    if (sameValue(old, value)) continue;

    if (key === 'progressNotes' && Array.isArray(value)) {
      const change = diffNotes((old as ProgressNote[]) ?? [], value as ProgressNote[]);
      if (kind === 'latest') {
        if (change.removed.size || change.edited.size) {
          console.warn('[patientWrites] note edits/removals ignored: the screen did not say which copy it changed');
        }
        change.removed.clear();
        change.edited.clear();
      }
      if (change.removed.size || change.edited.size) {
        notesMerge = change;
        projected.progressNotes = mergeNotes((old as ProgressNote[]) ?? [], change);
      } else if (change.added.length) {
        appends.progressNotes = change.added.map(firestoreSafe);
        projected.progressNotes = [...((old as ProgressNote[]) ?? []), ...change.added];
      }
      continue;
    }

    // An array that only grew: append the new elements atomically.
    if (Array.isArray(value) && Array.isArray(old) && old.length > 0 && value.length > old.length &&
        old.every((x, i) => sameValue(x, value[i]))) {
      appends[key] = value.slice(old.length).map(firestoreSafe);
      projected[key] = value;
      continue;
    }

    fields[key] = firestoreSafe(value);
    projected[key] = value;
  }
  // Keep the query summary in step when something real changed (discharge,
  // death, readmission, a corrected date…).
  if (Object.keys(fields).length || Object.keys(appends).length || notesMerge) {
    const stay = stayChange(projected);
    if (stay) {
      fields.stay = stay;
      projected.stay = stay;
    }
  }
  return { fields, appends, notesMerge, projected };
};

export const planIsEmpty = (plan: PatientUpdatePlan): boolean =>
  Object.keys(plan.fields).length === 0 && Object.keys(plan.appends).length === 0 && !plan.notesMerge;

// ---------------------------------------------------------------------------
// Firestore
// ---------------------------------------------------------------------------

const checkSize = (projected: AnyRecord, patientId: string) => {
  const bytes = estimatePatientDocSize(projected, patientId);
  if (bytes >= PATIENT_DOC_BLOCK_BYTES) throw new PatientRecordTooLargeError(bytes);
  if (bytes >= PATIENT_DOC_WARN_BYTES) {
    console.warn(`[patientWrites] patient ${patientId} record is ${Math.round(bytes / 1024)} KB (limit 1024 KB)`);
  }
};

/**
 * Saves the changes in `after` to `patients/{after.id}`.
 *
 * @param base  the copy the change was made from, or null to use the newest
 *              copy on this device (see planPatientUpdate for `kind`).
 * @returns whether anything was written.
 */
export const savePatientUpdate = async (
  after: Patient,
  base: Patient | null | undefined,
  kind: BaseKind = 'exact',
): Promise<boolean> => {
  if (!after?.id) throw new Error('Cannot save a patient without an id');
  const ref = doc(db, 'patients', after.id);

  let baseRecord = base as unknown as AnyRecord | null | undefined;
  if (!baseRecord) {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('This patient record no longer exists.');
    baseRecord = { ...snap.data(), id: snap.id };
    kind = 'latest';
  }

  const plan = planPatientUpdate(after as unknown as AnyRecord, baseRecord, kind);
  if (planIsEmpty(plan)) return false;
  checkSize(plan.projected, after.id);

  const appendWrites: AnyRecord = {};
  for (const [key, items] of Object.entries(plan.appends)) appendWrites[key] = arrayUnion(...items);

  if (!plan.notesMerge) {
    await updateDoc(ref, { ...plan.fields, ...appendWrites });
    return true;
  }

  // Note edit or removal: merge with the server's current notes.
  const notesChange = plan.notesMerge;
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This patient record no longer exists.');
    const server = snap.data() as AnyRecord;
    const mergedNotes = mergeNotes((server.progressNotes as ProgressNote[]) ?? [], notesChange).map(firestoreSafe);
    const { stay: _planned, ...fields } = plan.fields;
    const stay = stayChange({ ...server, ...fields });
    checkSize({ ...server, ...fields, progressNotes: mergedNotes }, after.id);
    tx.update(ref, { ...fields, ...(stay ? { stay } : {}), ...appendWrites, progressNotes: mergedNotes });
  });
  return true;
};
