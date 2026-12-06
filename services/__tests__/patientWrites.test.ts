import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Patient, ProgressNote } from '../../types';

// Firestore mocks: record what a save would send to the server.
const mockUpdateDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockRunTransaction = vi.fn();
const arrayUnionMarker = (...items: unknown[]) => ({ __arrayUnion: items });

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  updateDoc: (...args: unknown[]) => mockUpdateDoc(...args),
  runTransaction: (...args: unknown[]) => mockRunTransaction(...args),
  arrayUnion: (...items: unknown[]) => arrayUnionMarker(...items),
}));
vi.mock('../../firebaseConfig', () => ({ db: {} }));
import { STAY_OPEN_END, withStay } from '../patientStay';

import {
  diffNotes,
  estimateFirestoreSize,
  mergeNotes,
  noteKey,
  PATIENT_DOC_BLOCK_BYTES,
  PatientRecordTooLargeError,
  planPatientUpdate,
  sameValue,
  savePatientUpdate,
} from '../patientWrites';

const note = (id: string, text: string, extra: Partial<ProgressNote> = {}): ProgressNote => ({
  id, date: `2026-12-0${id.length}T10:00:00.000Z`, note: text, addedBy: 'Dr A', ...extra,
});

// A record as stored after the backfill: it carries a correct `stay` summary.
const patient = (extra: Partial<Patient> = {}): Patient => withStay(rawPatient(extra));
const rawPatient = (extra: Partial<Patient> = {}): Patient => ({
  id: 'p1',
  name: 'Baby of Anjali',
  age: 2,
  ageUnit: 'days',
  gender: 'Female',
  admissionDate: '2026-12-01T08:00:00.000Z',
  diagnosis: 'RDS',
  progressNotes: [note('n1', 'Day 1')],
  outcome: 'In Progress',
  unit: 'Neonatal Intensive Care Unit',
  institutionId: 'inst1',
  institutionName: 'District Hospital',
  ...extra,
} as unknown as Patient);

beforeEach(() => {
  mockUpdateDoc.mockReset();
  mockGetDoc.mockReset();
  mockRunTransaction.mockReset();
});

describe('sameValue', () => {
  it('treats null and undefined as the same', () => {
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue({ a: 1, b: undefined }, { a: 1, b: null })).toBe(true);
  });
  it('compares dates and timestamps by time', () => {
    const t = { toMillis: () => 1000 };
    expect(sameValue(new Date(1000), t)).toBe(true);
    expect(sameValue(new Date(1001), t)).toBe(false);
  });
  it('compares nested arrays and objects deeply', () => {
    expect(sameValue({ v: [{ hr: 140 }] }, { v: [{ hr: 140 }] })).toBe(true);
    expect(sameValue({ v: [{ hr: 140 }] }, { v: [{ hr: 141 }] })).toBe(false);
  });
});

describe('notes', () => {
  it('keys notes by id, or by time and author for older notes', () => {
    expect(noteKey(note('n1', 'x'))).toBe('id:n1');
    expect(noteKey({ date: '2026-01-01T00:00:00Z', addedByEmail: 'a@b.c', note: 'x' })).toBe('t:2026-01-01T00:00:00Z|a@b.c');
  });

  it('keeps a colleague\'s note when merging an edit', () => {
    const base = [note('n1', 'Day 1'), note('n22', 'Day 2')];
    const server = [...base, note('n333', 'Colleague note')];
    const after = [note('n1', 'Day 1 (corrected)')]; // edited n1, deleted n22
    const merged = mergeNotes(server, diffNotes(base, after));
    expect(merged.map((n) => n.note)).toEqual(['Day 1 (corrected)', 'Colleague note']);
  });
});

describe('planPatientUpdate', () => {
  it('writes only the fields that changed', () => {
    const base = patient();
    const plan = planPatientUpdate({ ...base, diagnosis: 'Sepsis' } as never, base as never, 'exact');
    expect(plan.fields).toEqual({ diagnosis: 'Sepsis' });
    expect(plan.appends).toEqual({});
    expect(plan.notesMerge).toBeNull();
  });

  it('appends a new note instead of rewriting the list', () => {
    const base = patient();
    const added = note('n22', 'Day 2');
    const plan = planPatientUpdate({ ...base, progressNotes: [...base.progressNotes, added] } as never, base as never, 'exact');
    expect(plan.fields).toEqual({});
    expect(plan.appends.progressNotes).toEqual([added]);
  });

  it('never removes notes when it only knows the newest copy', () => {
    const latest = patient({ progressNotes: [note('n1', 'Day 1'), note('n333', 'Colleague note')] });
    // The screen was opened before the colleague's note and adds its own.
    const after = patient({ progressNotes: [note('n1', 'Day 1'), note('n4444', 'My note')] });
    const plan = planPatientUpdate(after as never, latest as never, 'latest');
    expect(plan.notesMerge).toBeNull();
    expect(plan.appends.progressNotes).toEqual([note('n4444', 'My note')]);
  });

  it('appends to other arrays that only grew', () => {
    const base = patient({ editHistory: [{ timestamp: 't1' }] } as never);
    const after = { ...base, editHistory: [{ timestamp: 't1' }, { timestamp: 't2' }] };
    const plan = planPatientUpdate(after as never, base as never, 'exact');
    expect(plan.appends.editHistory).toEqual([{ timestamp: 't2' }]);
  });

  it('never writes id or institutionId', () => {
    const base = patient();
    const plan = planPatientUpdate({ ...base, institutionId: 'other' } as never, base as never, 'exact');
    expect(plan.fields).toEqual({});
  });

  it('turns undefined array elements into null', () => {
    const base = patient({ siblingPatientIds: undefined });
    const plan = planPatientUpdate({ ...base, siblingPatientIds: ['a', undefined] } as never, base as never, 'exact');
    expect(plan.fields.siblingPatientIds).toEqual(['a', null]);
  });
});

describe('stay summary on save', () => {
  it('updates it when a baby is discharged', () => {
    const base = patient();
    const plan = planPatientUpdate({ ...base, outcome: 'Discharged', finalDischargeDate: '2026-12-06T09:00:00.000Z' } as never, base as never, 'exact');
    expect(plan.fields).toEqual({
      outcome: 'Discharged',
      finalDischargeDate: '2026-12-06T09:00:00.000Z',
      stay: { v: 1, active: false, endKey: '2026-12-06T09:00:00.000Z' },
    });
  });

  it('reopens it when a baby is readmitted', () => {
    const base = patient({ outcome: 'Discharged', finalDischargeDate: '2026-12-03T09:00:00.000Z' } as Partial<Patient>);
    expect((base as any).stay.endKey).toBe('2026-12-03T09:00:00.000Z');
    const plan = planPatientUpdate({ ...base, outcome: 'In Progress', finalDischargeDate: '' } as never, base as never, 'exact');
    expect(plan.fields.stay).toEqual({ v: 1, active: true, endKey: STAY_OPEN_END });
  });

  it('never copies a stay value from the screen', () => {
    const base = patient();
    const plan = planPatientUpdate({ ...base, stay: { v: 1, active: false, endKey: '2000-01-01T00:00:00.000Z' } } as never, base as never, 'exact');
    expect(plan.fields).toEqual({});
  });

  it('fills in a missing one only alongside a real change', () => {
    const legacy = rawPatient();
    expect(planPatientUpdate({ ...legacy } as never, legacy as never, 'exact').fields).toEqual({});
    const plan = planPatientUpdate({ ...legacy, diagnosis: 'Sepsis' } as never, legacy as never, 'exact');
    expect(plan.fields).toEqual({ diagnosis: 'Sepsis', stay: { v: 1, active: true, endKey: STAY_OPEN_END } });
  });

  it('works it out from the server copy inside a note transaction', async () => {
    const opened = patient({ progressNotes: [note('n1', 'Day 1'), note('n22', 'Day 2')] });
    // A colleague discharged the baby meanwhile; this screen deletes a note.
    const serverNow = patient({ progressNotes: opened.progressNotes, outcome: 'Discharged', finalDischargeDate: '2026-12-05T08:00:00.000Z' } as Partial<Patient>);
    const tx = { get: vi.fn().mockResolvedValue({ exists: () => true, data: () => serverNow }), update: vi.fn() };
    mockRunTransaction.mockImplementation(async (_db, fn) => fn(tx));
    await savePatientUpdate({ ...opened, progressNotes: [opened.progressNotes[0]] }, opened, 'exact');
    const written = tx.update.mock.calls[0][1];
    expect(written.stay).toBeUndefined(); // the server copy is already right
    expect(written.progressNotes.map((n: ProgressNote) => n.id)).toEqual(['n1']);
  });
});

describe('savePatientUpdate', () => {
  it('sends an atomic append, not the whole record (two doctors at once)', async () => {
    const opened = patient();
    const mine = { ...opened, progressNotes: [...opened.progressNotes, note('n22', 'Dr A note')] };
    await savePatientUpdate(mine, opened, 'exact');
    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(Object.keys(data)).toEqual(['progressNotes']);
    expect(data.progressNotes).toEqual({ __arrayUnion: [note('n22', 'Dr A note')] });
  });

  it('does nothing when nothing changed', async () => {
    const opened = patient();
    expect(await savePatientUpdate({ ...opened }, opened)).toBe(false);
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('reads the current record when the screen gives no copy', async () => {
    const server = patient();
    mockGetDoc.mockResolvedValue({ exists: () => true, id: 'p1', data: () => server });
    await savePatientUpdate({ ...server, weight: 1.9 } as Patient, null);
    expect(mockGetDoc).toHaveBeenCalledTimes(1);
    expect(mockUpdateDoc.mock.calls[0][1]).toEqual({ weight: 1.9 });
  });

  it('merges note edits with the server list in a transaction', async () => {
    const opened = patient({ progressNotes: [note('n1', 'Day 1'), note('n22', 'Day 2')] });
    const serverNow = patient({ progressNotes: [...opened.progressNotes, note('n333', 'Colleague')] });
    const tx = {
      get: vi.fn().mockResolvedValue({ exists: () => true, data: () => serverNow }),
      update: vi.fn(),
    };
    mockRunTransaction.mockImplementation(async (_db, fn) => fn(tx));
    const after = { ...opened, progressNotes: [opened.progressNotes[0]] }; // delete n22
    await savePatientUpdate(after, opened, 'exact');
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    const written = tx.update.mock.calls[0][1];
    expect(written.progressNotes.map((n: ProgressNote) => n.id)).toEqual(['n1', 'n333']);
  });

  it('refuses a record that Firestore would reject for size', async () => {
    const opened = patient();
    const huge = 'x'.repeat(PATIENT_DOC_BLOCK_BYTES);
    await expect(savePatientUpdate({ ...opened, diagnosis: huge }, opened)).rejects.toBeInstanceOf(PatientRecordTooLargeError);
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });
});

describe('estimateFirestoreSize', () => {
  it('follows the Firestore storage-size rules', () => {
    // "a" (1+1) + "hi" (2+1) + "n" (1+1) + 8 + "t" (1+1) + true 1 + "z" (1+1) + null 1
    expect(estimateFirestoreSize({ a: 'hi', n: 5, t: true, z: null })).toBe(5 + 10 + 3 + 3);
  });
});
