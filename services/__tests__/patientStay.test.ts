import { describe, expect, it } from 'vitest';
import type { Patient } from '../../types';
import {
  STAY_OPEN_END,
  STAY_QUERY_SLACK_MS,
  computeStay,
  parseStayDate,
  sameStay,
  stayKeyFor,
  stayQueryStartKey,
  withStay,
} from '../patientStay';
import { isPatientActiveDuringRange, isPatientAdmittedWithinRange, toAnalyticsPatient } from '../../utils/analytics';
import { convertPatientDates } from '../../utils/patientDates';
import { toStay } from '../insights/unitPerformance';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 12);

describe('stay key', () => {
  it('keeps babies in care and in step down open', () => {
    expect(computeStay({ outcome: 'In Progress', admissionDate: '2026-12-01' })).toEqual({ v: 1, active: true, endKey: STAY_OPEN_END });
    expect(computeStay({ outcome: 'Step Down', admissionDate: '2026-12-01', stepDownDate: '2026-12-03' }).endKey).toBe(STAY_OPEN_END);
    expect(computeStay({}).endKey).toBe(STAY_OPEN_END);
  });

  it('ends a finished stay at its latest date', () => {
    expect(computeStay({ outcome: 'Discharged', admissionDate: '2026-11-01T08:00:00.000Z', finalDischargeDate: '2026-11-09T10:00:00.000Z' }))
      .toEqual({ v: 1, active: false, endKey: '2026-11-09T10:00:00.000Z' });
    expect(computeStay({ outcome: 'Deceased', admissionDate: '2026-11-01', dateOfDeath: '2026-11-02T03:00:00.000Z' }).endKey)
      .toBe('2026-11-02T03:00:00.000Z');
    // A wrong discharge date before admission: the admission still places it.
    expect(computeStay({ outcome: 'Discharged', admissionDate: '2026-11-05T00:00:00.000Z', finalDischargeDate: '2026-11-01T00:00:00.000Z' }).endKey)
      .toBe('2026-11-05T00:00:00.000Z');
  });

  it('keeps a finished stay open when its end date is unusable (the dashboard counts it in every period)', () => {
    expect(computeStay({ outcome: 'Discharged', admissionDate: '2026-11-01', finalDischargeDate: 'not a date' }).endKey).toBe(STAY_OPEN_END);
    expect(computeStay({ outcome: 'Referred', admissionDate: '2026-11-01' }).endKey).toBe(STAY_OPEN_END);
  });

  it('reopens a stay readmitted from step down', () => {
    const p = { outcome: 'Step Down', stepDownDate: '2026-11-03', readmissionFromStepDown: true, admissionDate: '2026-11-01', releaseDate: '2026-11-03' };
    expect(computeStay(p).endKey).toBe(STAY_OPEN_END);
  });

  it('reads a date and time with no zone the same way on every device', () => {
    expect(parseStayDate('2026-12-06T10:30')!.toISOString()).toBe('2026-12-06T10:30:00.000Z');
    expect(parseStayDate('2026-12-06 10:30:15')!.toISOString()).toBe('2026-12-06T10:30:15.000Z');
    expect(parseStayDate('2026-12-06T10:30:00+05:30')!.toISOString()).toBe('2026-12-06T05:00:00.000Z');
    expect(parseStayDate({ toDate: () => new Date('2026-12-06T00:00:00Z') })!.toISOString()).toBe('2026-12-06T00:00:00.000Z');
    expect(parseStayDate('')).toBeNull();
    expect(parseStayDate('garbage')).toBeNull();
  });

  it('builds fixed-width keys that sort like time', () => {
    expect(stayKeyFor(Date.UTC(2026, 0, 1))).toBe('2026-01-01T00:00:00.000Z');
    expect(stayKeyFor(Date.UTC(10000, 0, 1))).toBe(STAY_OPEN_END);
    expect(stayQueryStartKey(Date.UTC(2026, 0, 3))).toBe(stayKeyFor(Date.UTC(2026, 0, 3) - STAY_QUERY_SLACK_MS));
    expect('2026-01-02T00:00:00.000Z' < STAY_OPEN_END).toBe(true);
  });

  it('compares stored values exactly', () => {
    const next = computeStay({ outcome: 'In Progress' });
    expect(sameStay(next, next)).toBe(true);
    expect(sameStay({ ...next, extra: 1 }, next)).toBe(false);
    expect(sameStay(undefined, next)).toBe(false);
    expect(sameStay({ ...next, endKey: '2026-01-01T00:00:00.000Z' }, next)).toBe(false);
  });

  it('ignores a stay value already on the record and sets the right one', () => {
    const record = withStay({ outcome: 'In Progress', stay: { v: 1, active: false, endKey: '2000-01-01T00:00:00.000Z' } });
    expect(record.stay).toEqual({ v: 1, active: true, endKey: STAY_OPEN_END });
    expect(computeStay(record)).toEqual(record.stay);
  });
});

// ------------------------------------------------------------------ never hides a record a screen shows

// Small seeded random generator so failures can be reproduced.
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const pad = (n: number) => String(n).padStart(2, '0');
const localNaive = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localDateOnly = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const makeRandomPatient = (r: () => number, i: number): Patient => {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  // A date in one of the formats found in real records (or a broken one).
  const fmt = (t: number): unknown => {
    const d = new Date(t);
    return pick<unknown>([
      d.toISOString(), d.toISOString(), localNaive(d), localDateOnly(d),
      { toDate: () => new Date(t), seconds: Math.floor(t / 1000), nanoseconds: 0 },
      { seconds: Math.floor(t / 1000), nanoseconds: 0 },
      t, 'unknown', undefined, '',
    ]);
  };
  const admitted = Date.UTC(2025, 0, 1) + r() * 700 * DAY;
  const ended = admitted + (r() < 0.1 ? -r() * 10 * DAY : r() * 60 * DAY);
  const maybe = (p: number, v: () => unknown) => (r() < p ? v() : undefined);
  const p: Record<string, unknown> = {
    id: `p${i}`,
    institutionId: 'inst',
    outcome: pick(['In Progress', 'Discharged', 'Deceased', 'Referred', 'Step Down', 'LAMA', 'expired', 'transferred', 'step_down', 'Admitted', '', undefined]),
    admissionDate: fmt(admitted),
    admissionDateTime: maybe(0.6, () => fmt(admitted)),
    dateOfDeath: maybe(0.25, () => fmt(ended)),
    savedDeathCertificate: maybe(0.1, () => ({ dateOfDeath: fmt(ended) })),
    diagnosisAtDeath: maybe(0.05, () => 'Sepsis'),
    releaseDate: maybe(0.4, () => fmt(ended + (r() - 0.5) * DAY)),
    dischargeDateTime: maybe(0.3, () => fmt(ended)),
    finalDischargeDate: maybe(0.3, () => fmt(ended + r() * 3 * DAY)),
    stepDownDate: maybe(0.2, () => fmt(admitted + r() * 20 * DAY)),
    isStepDown: maybe(0.1, () => true),
    readmissionFromStepDown: maybe(0.08, () => true),
    savedDischargeSummary: maybe(0.1, () => ({ dischargeType: pick(['Normal', 'LAMA']) })),
    referredTo: maybe(0.1, () => 'District hospital'),
    unit: 'NICU',
  };
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  return p as unknown as Patient;
};

describe('stay key never leaves out a record a screen would show', () => {
  it('covers the dashboard, registry, reports and unit performance for 4,000 random records', () => {
    const r = rng(20261206);
    let checks = 0;
    for (let i = 0; i < 4000; i++) {
      const raw = makeRandomPatient(r, i);
      const { endKey } = computeStay(raw);
      const dashboard = convertPatientDates(raw) as Patient;
      const report = toAnalyticsPatient(raw);
      const unitStay = toStay(raw);
      // Dates the record holds, to try periods that start just before or after them.
      const near = [computeStay(raw).endKey, (raw as any).admissionDate, (raw as any).finalDischargeDate, (raw as any).releaseDate, (raw as any).dateOfDeath]
        .map((v) => parseStayDate(v)?.getTime())
        .filter((t): t is number => typeof t === 'number' && t < Date.UTC(9000, 0, 1));
      for (let j = 0; j < 12; j++) {
        const start = j % 2 === 0 && near.length
          ? near[j % near.length] + (r() - 0.5) * 2 * DAY
          : Date.UTC(2024, 11, 1) + r() * 800 * DAY;
        const range = { startDate: new Date(start), endDate: new Date(start + r() * 90 * DAY) };
        const key = stayQueryStartKey(start);
        const shown =
          isPatientActiveDuringRange(dashboard, range) || isPatientAdmittedWithinRange(dashboard, range) ||
          isPatientActiveDuringRange(raw, range) || isPatientAdmittedWithinRange(raw, range) ||
          isPatientAdmittedWithinRange(report, range);
        const s = unitStay;
        const rs = range.startDate.getTime();
        const re = range.endDate.getTime();
        const inUnitPerformance = !!s && (
          (s.admittedAt >= rs && s.admittedAt <= re) ||
          (s.outcome !== 'active' && s.endedAt !== null && s.endedAt >= rs && s.endedAt <= re) ||
          Math.min(s.endedAt ?? NOW, re) > Math.max(s.admittedAt, rs)
        );
        if (shown || inUnitPerformance) {
          checks++;
          if (endKey < key) {
            throw new Error(`record ${JSON.stringify(raw)} hidden for range ${range.startDate.toISOString()}–${range.endDate.toISOString()} (endKey ${endKey})`);
          }
        }
      }
      if (unitStay?.outcome === 'active') expect(endKey).toBe(STAY_OPEN_END);
      // The app and the server compute the same value from the same record.
      expect(computeStay({ ...raw, stay: computeStay(raw) })).toEqual(computeStay(raw));
    }
    expect(checks).toBeGreaterThan(2000);
  });
});
