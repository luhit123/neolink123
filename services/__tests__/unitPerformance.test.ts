import { describe, expect, it } from 'vitest';
import { AdmissionType, Patient, Unit } from '../../types';
import {
  buildIndicators, buildReport, deathTiming, findGaps, matchesOrigin, mortalityByOrigin, patientDays, pct,
  toCelsius, toStay,
} from '../insights/unitPerformance';
import type { Stay } from '../insights/unitPerformance';
import { poissonLimits } from '../insights/caseMix';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 12);
const iso = (t: number) => new Date(t).toISOString();

let seq = 0;
const patient = (over: Partial<Patient> & { admittedDaysAgo: number; stayDays?: number }): Patient => {
  const { admittedDaysAgo, stayDays = 5, ...rest } = over;
  const admitted = NOW - admittedDaysAgo * DAY;
  const ended = admitted + stayDays * DAY;
  const outcome = rest.outcome ?? 'Discharged';
  return {
    id: `p${++seq}`,
    name: `Baby ${seq}`,
    age: 1,
    ageUnit: 'days' as Patient['ageUnit'],
    gender: 'Male',
    admissionDate: iso(admitted),
    diagnosis: 'Test',
    progressNotes: [],
    unit: Unit.NICU,
    institutionId: 'inst',
    institutionName: 'Test hospital',
    admissionType: AdmissionType.Inborn,
    birthWeight: 2.8,
    gestationalAgeWeeks: 38,
    ...(outcome === 'In Progress' ? {} : { releaseDate: iso(ended) }),
    ...(outcome === 'Deceased' ? { dateOfDeath: iso(ended) } : {}),
    ...rest,
    outcome,
  } as Patient;
};

const stays = (ps: Patient[]) => ps.map(toStay).filter((s): s is Stay => !!s);
const last90 = { start: NOW - 90 * DAY, end: NOW };

describe('toCelsius', () => {
  it('reads Celsius, converts Fahrenheit and drops implausible values', () => {
    expect(toCelsius('36.6')).toBe(36.6);
    expect(toCelsius(97.7)).toBe(36.5);
    expect(toCelsius('36,2')).toBe(36.2);
    expect(toCelsius(12)).toBeNull();
    expect(toCelsius('')).toBeNull();
  });
});

describe('toStay', () => {
  it('maps outcomes, origin, weight in grams and the admission temperature', () => {
    const lama = toStay(patient({
      admittedDaysAgo: 10,
      admissionType: AdmissionType.OutbornCommunity,
      birthWeight: 1.45,
      vitalSigns: { temperature: '35.8' } as Patient['vitalSigns'],
      savedDischargeSummary: { dischargeType: 'Left Against Medical Advice' } as Patient['savedDischargeSummary'],
    }))!;
    expect(lama.outcome).toBe('lama');
    expect(lama.origin).toBe('outborn-community');
    expect(lama.birthWeightG).toBe(1450);
    expect(lama.admissionTempC).toBe(35.8);

    const died = toStay(patient({ admittedDaysAgo: 10, stayDays: 0.5, outcome: 'Deceased' }))!;
    expect(died.outcome).toBe('died');
    expect(died.hoursAfterAdmission).toBeCloseTo(12, 5);

    expect(toStay(patient({ admittedDaysAgo: 2, outcome: 'In Progress' }))!.endedAt).toBeNull();
    expect(toStay(patient({ admittedDaysAgo: 2, isDraft: true } as Partial<Patient> & { admittedDaysAgo: number }))).toBeNull();
  });

  it('filters by place of birth', () => {
    const [a, b] = stays([patient({ admittedDaysAgo: 3 }), patient({ admittedDaysAgo: 3, admissionType: AdmissionType.OutbornHealthFacility })]);
    expect(matchesOrigin(a, 'inborn')).toBe(true);
    expect(matchesOrigin(b, 'outborn')).toBe(true);
    expect(matchesOrigin(b, 'inborn')).toBe(false);
  });
});

describe('patientDays (SUMAN)', () => {
  it('counts only the days inside the range, and open stays up to now', () => {
    const s = stays([
      patient({ admittedDaysAgo: 100, stayDays: 20 }), // 10 days fall inside the last 90
      patient({ admittedDaysAgo: 4, outcome: 'In Progress' }), // 4 days so far
    ]);
    expect(patientDays(s, last90, NOW)).toBeCloseTo(14, 5);
  });
});

describe('buildIndicators', () => {
  it('computes rates from finished stays and judges them against targets', () => {
    const ps: Patient[] = [];
    // 40 finished stays in the period: 4 deaths, 2 left against advice.
    for (let i = 0; i < 34; i++) ps.push(patient({ admittedDaysAgo: 60, vitalSigns: { temperature: i < 20 ? '36.8' : '35.9' } as Patient['vitalSigns'] }));
    for (let i = 0; i < 4; i++) ps.push(patient({ admittedDaysAgo: 50, outcome: 'Deceased', savedDeathCertificate: i < 2 ? ({} as Patient['savedDeathCertificate']) : undefined }));
    for (let i = 0; i < 2; i++) ps.push(patient({ admittedDaysAgo: 40, savedDischargeSummary: { dischargeType: 'Discharge Against Medical Advice' } as Patient['savedDischargeSummary'] }));

    const ind = Object.fromEntries(buildIndicators(stays(ps), last90, 10, NOW).map((i) => [i.id, i]));
    expect(ind.mortality.rate).toMatchObject({ n: 4, d: 40, value: 10 });
    expect(ind.lama.rate).toMatchObject({ n: 2, d: 40 });
    expect(ind.certificates.rate).toMatchObject({ n: 2, d: 4 });
    // 20 of 34 with a temperature were warm: 59%, below the 80% working target.
    expect(ind.normothermia.rate.n).toBe(20);
    expect(ind.normothermia.status).toBe('act');
    // No previous year: no baseline, so mortality is not coloured.
    expect(ind.mortality.target).toBeNull();
    // Under 10 babies: shown but not judged.
    expect(ind.certificates.status).toBe('none');
  });

  it('sets the MusQan baseline target 20% below the previous 12 months', () => {
    const ps: Patient[] = [];
    // Previous year: 10 deaths in 100 finished stays (10%).
    for (let i = 0; i < 90; i++) ps.push(patient({ admittedDaysAgo: 200 }));
    for (let i = 0; i < 10; i++) ps.push(patient({ admittedDaysAgo: 200, outcome: 'Deceased' }));
    // This period: 3 in 50 (6%), better than the 8% target.
    for (let i = 0; i < 47; i++) ps.push(patient({ admittedDaysAgo: 30 }));
    for (let i = 0; i < 3; i++) ps.push(patient({ admittedDaysAgo: 30, outcome: 'Deceased' }));

    const mortality = buildIndicators(stays(ps), last90, null, NOW).find((i) => i.id === 'mortality')!;
    expect(mortality.target?.value).toBeCloseTo(8, 5);
    expect(mortality.target?.kind).toBe('baseline');
    expect(mortality.status).toBe('good');
  });
});

describe('gaps and groups', () => {
  it('flags higher mortality in babies born elsewhere', () => {
    const ps: Patient[] = [];
    for (let i = 0; i < 40; i++) ps.push(patient({ admittedDaysAgo: 30, outcome: i < 2 ? 'Deceased' : 'Discharged' }));
    for (let i = 0; i < 40; i++) ps.push(patient({ admittedDaysAgo: 30, admissionType: AdmissionType.OutbornHealthFacility, outcome: i < 8 ? 'Deceased' : 'Discharged' }));
    const finished = stays(ps);
    const byOrigin = mortalityByOrigin(finished);
    const gaps = findGaps([], byOrigin);
    expect(gaps[0].id).toBe('outborn');
    expect(gaps[0].status).toBe('act'); // 20% vs 5% = 4×
  });

  it('groups deaths by time after admission', () => {
    const s = stays([
      patient({ admittedDaysAgo: 20, stayDays: 0.25, outcome: 'Deceased' }),
      patient({ admittedDaysAgo: 20, stayDays: 2, outcome: 'Deceased' }),
      patient({ admittedDaysAgo: 20, stayDays: 10, outcome: 'Deceased' }),
    ]);
    const t = Object.fromEntries(deathTiming(s).map((r) => [r.id, r.rate.n]));
    expect(t).toEqual({ lt24h: 1, '1-3d': 1, '4-7d': 0, gt7d: 1 });
  });

  it('builds a full report without throwing on an empty unit', () => {
    const r = buildReport([], last90, 12, NOW);
    expect(r.admitted).toHaveLength(0);
    expect(r.months).toHaveLength(12);
    expect(r.gaps).toEqual([]);
  });
});

describe('helpers', () => {
  it('pct handles an empty denominator', () => {
    expect(pct(0, 0).value).toBeNull();
    expect(pct(1, 4).value).toBe(25);
  });

  it('poissonLimits brackets the observed count', () => {
    const [lo, hi] = poissonLimits(10);
    expect(lo).toBeGreaterThan(4.5);
    expect(lo).toBeLessThan(10);
    expect(hi).toBeGreaterThan(10);
    expect(hi).toBeLessThan(19);
    expect(poissonLimits(0)[0]).toBe(0);
  });
});
