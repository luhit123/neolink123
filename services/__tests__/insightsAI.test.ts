import { describe, expect, it } from 'vitest';
import { AdmissionType, Patient, Unit } from '../../types';
import { admissionChecks } from '../insights/admissionChecks';
import { buildDeathReviewDraft, draftToText } from '../insights/deathReviewDraft';
import { buildReport, toStay } from '../insights/unitPerformance';
import type { Stay } from '../insights/unitPerformance';
import { unitSummaryFacts } from '../insights/unitSummaryFacts';
import { buildWardRisk, restoreRiskModel, scoreDraftPatient, storeRiskModel, wardRiskFromModel } from '../insights/wardRisk';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 12);
const iso = (t: number) => new Date(t).toISOString();

let seq = 0;
const baby = (over: Partial<Patient> & { daysAgo: number; stayDays?: number }): Patient => {
  const { daysAgo, stayDays = 6, ...rest } = over;
  const admitted = NOW - daysAgo * DAY;
  const outcome = rest.outcome ?? 'Discharged';
  const ended = admitted + stayDays * DAY;
  return {
    id: `b${++seq}`,
    name: `Baby of Secret Mother ${seq}`,
    age: 1,
    ageUnit: 'days' as Patient['ageUnit'],
    gender: 'Female',
    admissionDate: iso(admitted),
    diagnosis: 'Test',
    progressNotes: [],
    unit: Unit.NICU,
    institutionId: 'inst',
    institutionName: 'Test hospital',
    admissionType: AdmissionType.Inborn,
    birthWeight: 2.9,
    gestationalAgeWeeks: 38,
    ...(outcome === 'In Progress' ? {} : { releaseDate: iso(ended) }),
    ...(outcome === 'Deceased' ? { dateOfDeath: iso(ended) } : {}),
    ...rest,
    outcome,
  } as Patient;
};

/** A unit where very small, very preterm babies die far more often. */
const unitHistory = (): Patient[] => {
  const ps: Patient[] = [];
  for (let i = 0; i < 160; i++) {
    const small = i % 4 === 0;
    const dies = small ? i % 8 === 0 || i % 12 === 0 : i % 40 === 1;
    ps.push(baby({
      daysAgo: 30 + (i % 300),
      birthWeight: small ? 1.2 : 2.9,
      gestationalAgeWeeks: small ? 30 : 38,
      outcome: dies ? 'Deceased' : 'Discharged',
    }));
  }
  return ps;
};

describe('ward risk (AI)', () => {
  it('learns from the unit history and flags a very small baby in the unit now', () => {
    const history = unitHistory();
    const small = baby({ daysAgo: 1, outcome: 'In Progress', birthWeight: 1.1, gestationalAgeWeeks: 29 });
    const big = baby({ daysAgo: 1, outcome: 'In Progress' });
    const ward = buildWardRisk([...history, small, big]);
    expect(ward.usable).toBe(true);
    expect(ward.byPatientId[small.id].band).toBe('high');
    expect(ward.byPatientId[small.id].reasons.length).toBeGreaterThan(0);
    expect(ward.byPatientId[big.id].band).toBe('low');
    // Finished stays are not on the ward list.
    expect(ward.byPatientId[history[0].id]).toBeUndefined();
  });

  it('scores a baby whose admission form is still open', () => {
    const ward = buildWardRisk(unitHistory());
    const risk = scoreDraftPatient(ward, { unit: Unit.NICU, birthWeight: 1.0, gestationalAgeWeeks: 28, isDraft: true, name: 'x', institutionId: 'inst' });
    expect(risk?.band).toBe('high');
    expect(risk!.timesUsual).toBeGreaterThan(2);
  });

  it('shows nothing when there is too little history to learn from', () => {
    const ward = buildWardRisk([baby({ daysAgo: 3, outcome: 'In Progress' })]);
    expect(ward.usable).toBe(false);
    expect(ward.byPatientId).toEqual({});
    expect(scoreDraftPatient(ward, { unit: Unit.NICU })).toBeNull();
  });
});

describe('ward risk from a saved model', () => {
  it('scores babies in care exactly as a fresh training does', () => {
    const history = unitHistory();
    const inCare = [
      baby({ daysAgo: 1, outcome: 'In Progress', birthWeight: 1.1, gestationalAgeWeeks: 29 }),
      baby({ daysAgo: 2, outcome: 'In Progress' }),
    ];
    const fresh = buildWardRisk([...history, ...inCare]);
    expect(fresh.usable).toBe(true);
    const restored = restoreRiskModel(JSON.parse(JSON.stringify(storeRiskModel(fresh.model!))));
    expect(restored).not.toBeNull();
    // Only the babies in care are on the device: the saved model scores them.
    const fromSaved = wardRiskFromModel(restored!, inCare);
    expect(fromSaved.byPatientId).toEqual(fresh.byPatientId);
    expect(fromSaved.auc).toBe(fresh.auc);
    expect(fromSaved.trainedOn).toBe(fresh.trainedOn);
  });

  it('refuses a saved model whose factors no longer exist', () => {
    const fresh = buildWardRisk(unitHistory());
    const saved = storeRiskModel(fresh.model!);
    expect(restoreRiskModel({ ...saved, featureIds: [...saved.featureIds.slice(1), 'no-such-factor'] })).toBeNull();
    expect(restoreRiskModel({ ...saved, outcomeId: 'no-such-outcome' })).toBeNull();
    expect(restoreRiskModel({ ...saved, coef: saved.coef.slice(1) })).toBeNull();
    expect(restoreRiskModel(null)).toBeNull();
  });
});

describe('admission checks', () => {
  it('asks for missing weight and gestation', () => {
    const ids = admissionChecks({ unit: Unit.NICU }).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['weight', 'gestation', 'temperature']));
  });

  it('flags steroids for a baby under 34 weeks and very-small-baby care', () => {
    const checks = admissionChecks({ unit: Unit.SNCU, birthWeight: 1.3, gestationalAgeWeeks: 31, admissionType: AdmissionType.OutbornHealthFacility });
    const ids = checks.map((c) => c.id);
    expect(ids).toContain('steroids');
    expect(ids).toContain('very-small');
    expect(checks.find((c) => c.id === 'temperature')!.title).toMatch(/born elsewhere/i);
  });

  it('does not nag when steroids are recorded, and skips non-newborn units', () => {
    const ids = admissionChecks({ unit: Unit.NICU, birthWeight: 2.1, gestationalAgeWeeks: 33, maternalHistory: { antenatalSteroidsGiven: true } as Patient['maternalHistory'] }).map((c) => c.id);
    expect(ids).not.toContain('steroids');
    expect(ids).toContain('lbw');
    expect(admissionChecks({ unit: Unit.PICU })).toEqual([]);
  });
});

describe('death review draft', () => {
  it('summarises the record, groups the risk factors and lists what is missing', () => {
    const p = baby({
      daysAgo: 5, stayDays: 0.5, outcome: 'Deceased', birthWeight: 1.2, gestationalAgeWeeks: 30,
      admissionType: AdmissionType.OutbornCommunity, diagnosisAtDeath: 'Respiratory distress due to prematurity',
    });
    const d = buildDeathReviewDraft(p);
    expect(d.facts.join(' ')).toMatch(/12 hours after admission/);
    expect(d.cause).toMatch(/Prematurity/i);
    const atBirth = d.stages.find((s) => s.id === 'birth')!.factors.map((f) => f.id);
    expect(atBirth).toEqual(expect.arrayContaining(['very-preterm', 'very-low-birth-weight']));
    expect(d.notRecorded).toContain('Antenatal steroids');
    expect(d.recordGaps.some((g) => /certificate/i.test(g.title))).toBe(true);
    const text = draftToText(d);
    expect(text).toMatch(/Questions for the review meeting/);
    expect(text).toMatch(/Check and complete before filing/);
  });
});

describe('unit brief facts', () => {
  it('holds totals only: no names or record ids reach the AI', () => {
    const ps = unitHistory();
    const stays = ps.map(toStay).filter((s): s is Stay => !!s);
    const report = buildReport(stays, { start: NOW - 365 * DAY, end: NOW }, 14, NOW);
    const facts = unitSummaryFacts(report, null, 'NICU', 'last 12 months');
    const json = JSON.stringify(facts);
    expect(json).not.toMatch(/Secret Mother/);
    expect(json).not.toMatch(/"b\d+"/);
    expect(facts['Deaths']).toBe(report.deaths.length);
  });
});
