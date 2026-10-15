import { describe, expect, it } from 'vitest';
import { classifyDeath, isInScope, patientToCase } from '../aiAnalysis/neolinkAdapter';
import { hospitalRates, weightBandMortality, factorCompleteness } from '../aiAnalysis/hospitalMetrics';
import { analyseFactor, makeContext } from '../aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_FACTOR_BY_ID, outcomePopulation } from '../aiAnalysis/riskFactors';
import { AdmissionType, AgeUnit, MaternalRiskFactor, Unit } from '../../types';
import type { Patient } from '../../types';
import type { AnalysisCase } from '../aiAnalysis/types';

let n = 0;
const patient = (over: Partial<Patient> = {}): Patient => ({
  id: `p${++n}`,
  name: 'Baby of Secret Name',
  motherName: 'Secret Name',
  contactNo1: '9999999999',
  age: 2,
  ageUnit: AgeUnit.Days,
  gender: 'Female',
  admissionDate: '2026-09-01T10:00:00.000Z',
  diagnosis: 'Neonatal sepsis',
  progressNotes: [],
  outcome: 'Discharged',
  unit: Unit.NICU,
  institutionId: 'hosp-a',
  institutionName: 'Hospital A',
  ...over,
} as Patient);

describe('cause of death from NeoLink records', () => {
  it('uses ICD-10 codes, then wording', () => {
    expect(classifyDeath(patient({ outcome: 'Deceased', savedDeathCertificate: { causeOfDeathPartI: { immediateCause: 'Shock', immediateCauseICD10: 'P36.9' } } as never })).main).toBe('sepsis');
    expect(classifyDeath(patient({ outcome: 'Deceased', diagnosisAtDeath: 'Preterm 30 weeks with RDS' })).main).toBe('prematurity');
    expect(classifyDeath(patient({ outcome: 'Deceased', diagnosisAtDeath: 'Perinatal asphyxia, HIE stage 3' })).main).toBe('birth-asphyxia');
    expect(classifyDeath(patient({ outcome: 'Deceased', diagnosisAtDeath: 'Cardiac arrest', diagnosis: '' })).main).toBe('other');
  });

  it('prefers the certificate\'s underlying cause over the immediate one', () => {
    const c = classifyDeath(patient({
      outcome: 'Deceased',
      savedDeathCertificate: { causeOfDeathPartI: { immediateCause: 'Septic shock', underlyingCause: 'Congenital heart disease' } } as never,
    }));
    expect(c.main).toBe('congenital-anomaly');
    expect(c.contributing).toContain('sepsis');
  });
});

describe('NeoLink admission → analysis case', () => {
  it('includes newborn units and PICU babies under one year only', () => {
    expect(isInScope(patient({ unit: Unit.SNCU }))).toBe(true);
    expect(isInScope(patient({ unit: Unit.PICU, age: 3, ageUnit: AgeUnit.Months }))).toBe(true);
    expect(isInScope(patient({ unit: Unit.PICU, age: 5, ageUnit: AgeUnit.Years }))).toBe(false);
  });

  it('copies no names or phone numbers', () => {
    const c = patientToCase(patient({ outcome: 'Deceased', dateOfDeath: '2026-09-02T10:00:00.000Z' }))!;
    const json = JSON.stringify(c);
    expect(json).not.toContain('Secret Name');
    expect(json).not.toContain('9999999999');
    expect(c.neolinkPatientId).toBeTruthy();
  });

  it('maps outcome, inborn/outborn, birth weight and death', () => {
    const c = patientToCase(patient({
      outcome: 'Deceased', admissionType: AdmissionType.OutbornHealthFacility, birthWeight: 1.2,
      gestationalAgeWeeks: 30, dateOfDeath: '2026-09-01T20:00:00.000Z', diagnosisAtDeath: 'Late onset sepsis',
    }))!;
    expect(c.outcome).toBe('died');
    expect(c.unitStay?.outcome).toBe('died');
    expect(c.unitStay?.inborn).toBe(false);
    expect(c.journey).toBeDefined();
    expect(c.delivery?.birthWeightG).toBe(1200);
    expect(c.death?.mainCause).toBe('sepsis');
    expect(c.death!.ageHours).toBeCloseTo(2 * 24 + 10, 0);
  });

  it('keeps babies still admitted out of outcome analysis', () => {
    const c = patientToCase(patient({ outcome: 'In Progress' }))!;
    expect(c.unitStay?.outcome).toBeUndefined();
    expect(outcomePopulation([c], 'admitted')).toHaveLength(0);
  });

  it('treats a missing maternal history as unknown, and an unticked risk factor as no', () => {
    const ctx = makeContext([]);
    const blank = patientToCase(patient())!;
    expect(RISK_FACTOR_BY_ID['young-mother'].test(blank, ctx)).toBeNull();
    expect(RISK_FACTOR_BY_ID['pre-eclampsia'].test(blank, ctx)).toBeNull();
    expect(RISK_FACTOR_BY_ID['low-birth-weight'].test(blank, ctx)).toBeNull();

    const filled = patientToCase(patient({
      maternalHistory: { maternalAge: 17, ancVisits: 2, riskFactors: [MaternalRiskFactor.Anemia] },
    }))!;
    expect(RISK_FACTOR_BY_ID['young-mother'].test(filled, ctx)).toBe(true);
    expect(RISK_FACTOR_BY_ID['fewer-than-4-anc'].test(filled, ctx)).toBe(true);
    expect(RISK_FACTOR_BY_ID['pre-eclampsia'].test(filled, ctx)).toBe(false);
    expect(RISK_FACTOR_BY_ID['any-anemia'].test(filled, ctx)).toBe(true);
  });
});

describe('hospital measures', () => {
  const cases: AnalysisCase[] = [
    ...Array.from({ length: 16 }, () => patient({ admissionType: AdmissionType.Inborn, birthWeight: 3 })),
    ...Array.from({ length: 2 }, () => patient({ admissionType: AdmissionType.Inborn, birthWeight: 1.1, outcome: 'Deceased', dateOfDeath: '2026-09-01T12:00:00.000Z' })),
    ...Array.from({ length: 8 }, () => patient({ admissionType: AdmissionType.OutbornCommunity, birthWeight: 2 })),
    ...Array.from({ length: 4 }, () => patient({ admissionType: AdmissionType.OutbornCommunity, birthWeight: 1.4, outcome: 'Deceased', dateOfDeath: '2026-09-05T12:00:00.000Z' })),
    patient({ outcome: 'In Progress' }),
  ].map((p) => patientToCase(p)!);

  it('counts deaths among finished stays, early deaths, inborn and outborn', () => {
    const r = hospitalRates(cases);
    expect(r.admissions).toBe(30);
    expect(r.stillAdmitted).toBe(1);
    expect(r.deaths).toBe(6);
    expect(r.deathRate.value).toBeCloseTo(20, 5);
    expect(r.deathsWithin24hOfAdmission).toBe(2);
    expect(r.inborn.value).toBeCloseTo(100 * 2 / 18, 5);
    expect(r.outborn.value).toBeCloseTo(100 * 4 / 12, 5);
  });

  it('shows deaths by birth weight and which factors are recorded', () => {
    const rows = weightBandMortality(cases);
    expect(rows.find((b) => b.band === 'VLBW')!.deaths).toBe(6);
    expect(rows.find((b) => b.band === 'normal')!.deaths).toBe(0);
    const ctx = makeContext([]);
    const lbw = factorCompleteness(cases, ctx).find((f) => f.factor.id === 'low-birth-weight')!;
    expect(lbw.recorded.value).toBe(100);
    const vlbw = analyseFactor(cases, RISK_FACTOR_BY_ID['very-low-birth-weight'], OUTCOME_BY_ID['death-in-unit'], ctx);
    expect(vlbw.exposed.n).toBe(6);
    expect(vlbw.exposed.events).toBe(6);
  });
});
