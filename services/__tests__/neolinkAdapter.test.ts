import { describe, expect, it } from 'vitest';
import { blocksFromPatients, classifyDeath, isInScope, labsFrom, patientToCase, withOccupancy } from '../aiAnalysis/neolinkAdapter';
import { hospitalRates, weightBandMortality, factorCompleteness } from '../aiAnalysis/hospitalMetrics';
import { analyseFactor, makeContext } from '../aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_FACTOR_BY_ID, outcomePopulation } from '../aiAnalysis/riskFactors';
import { AdmissionType, AgeUnit, MaternalRiskFactor, ModeOfTransport, Unit } from '../../types';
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

describe('background, labs and review answers reach the analysis', () => {
  const ctx = makeContext([]);
  const test = (id: string, c: AnalysisCase) => RISK_FACTOR_BY_ID[id].test(c, ctx);

  it('maps the mother, birth care and the journey, so those factors can be counted', () => {
    const c = patientToCase(patient({
      unit: Unit.SNCU,
      admissionType: AdmissionType.OutbornHealthFacility,
      referringHospital: 'Boko CHC',
      modeOfTransport: ModeOfTransport.SelfArranged,
      maternalHistory: {
        gravida: 2, birthIntervalMonths: 14, education: 'none', bplCard: true, ancVisits: 2, firstAncWeek: 20,
        ifaTablets: 90, calciumGiven: false, tdDoses: 0, hiv: 'Negative', malaria: true, heightCm: 142, muacCm: 21,
        hbReadings: [{ at: 'T3', value: 6.5 }, { at: 'T1', value: 9 }], anemiaTreatment: ['oral-iron'],
      } as never,
      birthCare: { attendant: 'TBA', labourHours: 20, keptWarm: false, skinToSkin: false, breastfedWithin1h: false, vitaminK: false },
      arrival: {
        tempC: 35.2, glucoseMgDl: 38, spo2: 86, hoursToDecide: 2, hoursToReach: 3.5, minutesToTreatment: 45,
        transport: 'other-ambulance', informedBeforehand: false, passedNearerUnit: true, careOnTransfer: ['warmth'],
      },
      district: 'Kamrup',
      block: ' Boko ',
      travelToSncuMinutes: 150,
    }))!;
    expect(c.mother).toMatchObject({
      birthIntervalMonths: 14, education: 'none', economicStatus: 'BPL', firstAncWeek: 20, ifaTabletsConsumed: 90,
      calciumGiven: false, ttGiven: false, hiv: false, malaria: true, heightCm: 142, muacCm: 21, anemiaTreatment: ['oral-iron'],
    });
    expect(c.delivery).toMatchObject({ attendant: 'TBA', labourHours: 20, warmthCare: false, skinToSkin: false, breastfedWithin1h: false, vitaminK: false });
    expect(c.journey).toMatchObject({
      transport: 'other-ambulance', facilitiesSkipped: 1, receivingFacilityInformed: false, arrivalTempC: 35.2,
      arrivalGlucoseMgDl: 38, arrivalSpo2: 86, careOnTransfer: ['warmth'], fromLevel: 'CHC', referralType: 'facility',
      delayMinutes: { deciding: 120, reaching: 210, receivingCare: 45 },
    });
    expect(c.homeTravelMinToSncu).toBe(150);
    expect(c.blockName).toBe('Boko');
    expect(c.blockId).toBe('block:kamrup:boko');

    for (const id of [
      'short-birth-interval', 'no-schooling', 'poor-household', 'short-stature', 'low-muac', 'late-first-anc', 'low-ifa',
      'no-calcium', 'no-tt', 'malaria', 'severe-anemia', 'untreated-severe-anemia', 'hb-worsened', 'unskilled-attendant',
      'prolonged-labour', 'no-skin-to-skin', 'no-early-breastfeeding', 'no-vitamin-k', 'no-warmth-care', 'long-travel-to-sncu',
      'arrived-cold', 'arrived-low-sugar', 'arrived-low-oxygen', 'not-informed', 'not-stabilised', 'no-escort',
      'skipped-facility', 'delay-deciding', 'delay-reaching', 'delay-care',
    ]) expect([id, test(id, c)]).toEqual([id, true]);
    expect(test('hiv', c)).toBe(false);
    expect(test('no-ambulance', c)).toBe(false);
  });

  it('keeps "not known" apart from "no": first babies, no ANC, nothing ticked', () => {
    const first = patientToCase(patient({ maternalHistory: { gravida: 1, ancVisits: 0 } as never }))!;
    expect(first.mother.birthIntervalMonths).toBeNull();
    expect(first.mother.firstAncWeek).toBeNull();
    expect(test('late-first-anc', first)).toBe(true);
    const blank = patientToCase(patient())!;
    for (const id of ['no-schooling', 'no-tt', 'no-skin-to-skin', 'culture-positive', 'late-antibiotics', 'no-kmc', 'overcrowded-unit']) {
      expect([id, test(id, blank)]).toEqual([id, null]);
    }
    expect(blank.blockId).toBe('');
  });

  it('times only antibiotics charted in the first 6 hours', () => {
    const at = (min: number) => new Date(Date.parse('2026-09-01T10:00:00.000Z') + min * 60_000).toISOString();
    const timed = (medications: Patient['medications']) => patientToCase(patient({ admissionDateTime: '2026-09-01T10:00:00.000Z', medications }))!.unitStay!;
    expect(timed([{ name: 'Ampicillin', dose: '50 mg/kg', startDate: at(95) }, { name: 'Gentamicin', dose: '5 mg/kg', startDate: at(40) }]))
      .toMatchObject({ antibiotics: true, antibioticMinutes: 40 });
    expect(timed([{ name: 'Cefotaxime', dose: '50 mg/kg', startDate: at(600) }]).antibioticMinutes).toBeUndefined();
    expect(timed([{ name: 'Cefotaxime', dose: '50 mg/kg', startDate: at(30), source: 'note' }])).toMatchObject({ antibiotics: true });
    expect(timed([{ name: 'Cefotaxime', dose: '50 mg/kg', startDate: at(30), source: 'note' }]).antibioticMinutes).toBeUndefined();
    expect(timed([{ name: 'Caffeine citrate', dose: '5 mg/kg', startDate: at(30) }]).antibiotics).toBeUndefined();
  });

  it('reads lab results, KMC and the death review', () => {
    const labs = labsFrom([
      { id: 'a', test: 'blood-culture', growth: 'grew', organism: 'Klebsiella pneumoniae', resistantTo: ['Gentamicin', 'Cefotaxime'], takenAt: '2026-09-02T10:00:00.000Z', source: 'entered' },
      { id: 'b', test: 'glucose', value: 52, takenAt: '2026-09-01T10:30:00.000Z', source: 'entered' },
      { id: 'c', test: 'glucose', value: 38, takenAt: '2026-09-01T14:00:00.000Z', source: 'note' },
      { id: 'd', test: 'crp', value: 48, takenAt: '2026-09-02T10:00:00.000Z', source: 'entered' },
      { id: 'e', test: 'platelets', value: 42, takenAt: '2026-09-03T10:00:00.000Z', source: 'entered' },
    ]);
    expect(labs).toMatchObject({ cultureDone: true, culturePositive: true, resistantOrganism: true, organisms: ['Klebsiella pneumoniae'], lowestGlucoseMgDl: 38, highestCrpMgL: 48, lowestPlatelets: 42 });
    expect(labs!.highestBilirubinMgDl).toBeUndefined();
    expect(labsFrom([{ id: 'x', test: 'blood-culture', growth: 'contaminant', takenAt: '2026-09-02T10:00:00.000Z', source: 'entered' }]))
      .toMatchObject({ cultureDone: true, culturePositive: false, resistantOrganism: false });

    const died = patientToCase(patient({
      outcome: 'Deceased', dateOfDeath: '2026-09-04T10:00:00.000Z', birthWeight: 1.6, kmc: { given: false },
      labResults: [{ id: 'a', test: 'blood-culture', growth: 'grew', organism: 'Klebsiella pneumoniae', resistantTo: ['Meropenem'], takenAt: '2026-09-02T10:00:00.000Z', source: 'entered' }],
      savedDeathCertificate: { reviewFindings: { preventable: 'possibly', delays: ['reaching'], factors: ['no-ambulance', 'monitoring-gap'] } } as never,
    }))!;
    expect(test('no-kmc', died)).toBe(true);
    expect(test('resistant-organism', died)).toBe(true);
    expect(died.death!.review).toEqual({ preventable: 'possibly', delays: ['reaching'], factors: ['no-ambulance', 'monitoring-gap'] });
    expect(patientToCase(patient({ outcome: 'Deceased', dateOfDeath: '2026-09-04T10:00:00.000Z', savedDeathCertificate: { reviewFindings: {} } as never }))!.death!.review).toBeUndefined();
  });

  it('lists home blocks once per district', () => {
    const areas = blocksFromPatients([
      patient({ district: 'Kamrup', block: 'Boko' }),
      patient({ district: 'Kamrup', block: ' boko ' }),
      patient({ district: 'Barpeta', block: 'Boko' }),
      patient({ district: 'Kamrup' }),
    ]);
    expect(areas.map((a) => a.id).sort()).toEqual(['block:barpeta:boko', 'block:kamrup:boko']);
    expect(areas.every((a) => a.level === 'block' && a.parentId === a.districtId)).toBe(true);
  });

  it('works out how full the newborn unit was at each admission', () => {
    const stay = (id: string, from: string, to?: string, over: Partial<Patient> = {}) => patientToCase(patient({
      id, unit: Unit.SNCU, admissionDateTime: from, admissionDate: from,
      outcome: to ? 'Discharged' : 'In Progress', dischargeDateTime: to, ...over,
    }))!;
    const cases = [
      stay('a', '2026-09-01T00:00:00.000Z', '2026-09-05T00:00:00.000Z'),
      stay('b', '2026-09-02T00:00:00.000Z', '2026-09-03T00:00:00.000Z'),
      stay('c', '2026-09-02T12:00:00.000Z'),
      stay('d', '2026-09-04T00:00:00.000Z'),
      stay('e', '2026-09-01T00:00:00.000Z', undefined, { outcome: 'Discharged' }), // ended, date unknown: not counted
    ];
    const facility = { id: 'hosp-a', newbornBeds: 2 } as never;
    const byId = Object.fromEntries(withOccupancy(cases, [facility], Date.parse('2026-09-10T00:00:00.000Z')).map((c) => [c.neolinkPatientId, c.unitStay!.occupancyPct]));
    expect(byId).toEqual({ a: 50, b: 100, c: 150, d: 150, e: 100 });
    expect(withOccupancy(cases, [], Date.now()).every((c) => c.unitStay!.occupancyPct === undefined)).toBe(true);
  });
});
