import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Patient } from '../../types';

// Firestore mocks: queries are plain objects listing their filters.
const mockGetDocs = vi.fn();
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collection: name, filters: [] as unknown[] }),
  query: (base: { collection: string; filters: unknown[] }, ...filters: unknown[]) => ({ ...base, filters: [...base.filters, ...filters] }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  doc: vi.fn(),
  onSnapshot: vi.fn(),
}));
vi.mock('../../firebaseConfig', () => ({ db: {} }));

import {
  fetchPatientsSince,
  forgetHistoryPatients,
  loadPatientHistory,
  mergePatients,
  patchHistoryPatient,
} from '../useInstitutionPatients';
import { stayQueryStartKey } from '../../services/patientStay';

const docs = (...ids: string[]) => ({ docs: ids.map((id) => ({ id, data: () => ({ institutionId: 'inst', name: id }) })) });

beforeEach(() => {
  mockGetDocs.mockReset();
});

describe('mergePatients', () => {
  it('keeps the live copy and adds only older records the live list lacks', async () => {
    const live = [{ id: 'a', name: 'live A' }, { id: 'b', name: 'live B' }] as Patient[];
    const older = [{ id: 'a', name: 'old A' }, { id: 'c', name: 'old C' }] as Patient[];
    expect(mergePatients(live, older).map((p) => p.name)).toEqual(['live A', 'live B', 'old C']);
    expect(mergePatients(live, [])).toBe(live);
  });

  it('keeps record-ID order, like the full list', () => {
    const live = [{ id: 'b' }, { id: 'd' }] as Patient[];
    const older = [{ id: 'a' }, { id: 'c' }, { id: 'e' }] as Patient[];
    expect(mergePatients(live, older).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('fetchPatientsSince', () => {
  it('asks only for records still in care or ended since the date when the switch is on', async () => {
    // The by-period query returns records by end date; the list comes back in record-ID order.
    mockGetDocs.mockResolvedValue(docs('c', 'a', 'b'));
    const since = Date.UTC(2026, 11, 1);
    const rows = await fetchPatientsSince('inst', 'bounded', since);
    expect(rows.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(mockGetDocs.mock.calls[0][0].filters).toEqual([
      { field: 'institutionId', op: '==', value: 'inst' },
      { field: 'stay.endKey', op: '>=', value: stayQueryStartKey(since) },
    ]);
  });

  it('loads every record when the switch is off or no date is given', async () => {
    mockGetDocs.mockResolvedValue(docs('a', 'b'));
    await fetchPatientsSince('inst', 'full', Date.UTC(2026, 11, 1));
    await fetchPatientsSince('inst', 'bounded', null);
    for (const [q] of mockGetDocs.mock.calls) expect(q.filters).toEqual([{ field: 'institutionId', op: '==', value: 'inst' }]);
  });

  it('does not hide other errors', async () => {
    mockGetDocs.mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    let caught: unknown = null;
    try {
      await fetchPatientsSince('inst', 'bounded', Date.UTC(2026, 11, 1));
    } catch (err) {
      caught = err;
    }
    expect((caught as { code?: string } | null)?.code).toBe('permission-denied');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });
});

describe('patient history', () => {
  it('loads once, is shared, and follows saves and deletes made on this device', async () => {
    mockGetDocs.mockResolvedValue(docs('a', 'b'));
    await Promise.all([loadPatientHistory('inst'), loadPatientHistory('inst')]);
    await loadPatientHistory('inst'); // fresh enough: no second download
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    patchHistoryPatient('inst', { id: 'a', name: 'edited' } as Patient);
    forgetHistoryPatients('inst', ['b']);
    await loadPatientHistory('inst', { force: true });
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });
});

// Last: after this the module stops trying the by-period query for the session.
describe('fetchPatientsSince when the index is missing', () => {
  it('falls back to every record while the index is still building', async () => {
    mockGetDocs
      .mockRejectedValueOnce(Object.assign(new Error('index'), { code: 'failed-precondition' }))
      .mockResolvedValue(docs('a', 'b', 'c'));
    const rows = await fetchPatientsSince('inst', 'bounded', Date.UTC(2026, 11, 1));
    expect(rows).toHaveLength(3);
    expect(mockGetDocs.mock.calls[1][0].filters).toHaveLength(1);
    // And it stops trying the by-period query for this session.
    await fetchPatientsSince('inst', 'bounded', Date.UTC(2026, 11, 1));
    expect(mockGetDocs.mock.calls[2][0].filters).toHaveLength(1);
  });
});
