import { describe, expect, it } from 'vitest';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { arrivalAgeRows, dangerBand, outgoingReferrals, referralTypeRows, sourceRows, transportRows } from '../aiAnalysis/referralAnalysis';
import { arrivalInsight } from '../aiAnalysis/insights';
import { AdmissionType, AgeUnit, Unit } from '../../types';
import type { Patient } from '../../types';

let n = 0;
const baby = (o: Partial<Patient>): Patient => ({
  id: `r${++n}`, name: 'x', age: 0, ageUnit: AgeUnit.Days, gender: 'Male', admissionDate: '2026-08-01T00:00:00Z',
  diagnosis: 'x', progressNotes: [], outcome: 'Discharged', unit: Unit.NICU, institutionId: 'h', institutionName: 'H',
  ...o,
} as Patient);

describe('referral and arrival', () => {
  const patients: Patient[] = [
    ...Array.from({ length: 10 }, (_, i) => baby({ admissionType: AdmissionType.OutbornHealthFacility, ageOnAdmission: 3, ageOnAdmissionUnit: AgeUnit.Days, referringHospital: i % 2 ? 'Nalbari CHC' : ' nalbari  chc ', modeOfTransport: 'Self Arranged' as never, outcome: i < 5 ? 'Deceased' : 'Discharged' })),
    ...Array.from({ length: 12 }, (_, i) => baby({ admissionType: AdmissionType.OutbornCommunity, ageOnAdmission: 0.1, ageOnAdmissionUnit: AgeUnit.Days, modeOfTransport: 'Government Provided' as never, outcome: i < 1 ? 'Deceased' : 'Discharged' })),
    ...Array.from({ length: 8 }, () => baby({ admissionType: AdmissionType.Inborn })),
    baby({ admissionType: AdmissionType.Inborn, outcome: 'Referred', referredTo: 'GMCH Guwahati', referralReason: 'Needs ventilator' }),
    baby({ admissionType: AdmissionType.OutbornHealthFacility, outcome: 'In Progress' }),
  ];
  const cases = patients.map((p) => patientToCase(p)!);

  it('finds the danger point by age on arrival', () => {
    const rows = arrivalAgeRows(cases);
    expect(rows.map((r) => r.label)).toEqual(['< 24 h', '1–3 days']);
    expect(rows[1].deathRate.value).toBe(50);
    expect(dangerBand(rows)!.label).toBe('1–3 days');
    expect(arrivalInsight(rows, dangerBand(rows))!.headline).toContain('1–3 days');
  });

  it('groups senders whatever the spelling, and counts transport and referral type', () => {
    const src = sourceRows(cases);
    expect(src.find((r) => r.key === 'nalbari chc')!.babies).toBe(10);
    expect(src.find((r) => r.key === 'not-recorded')!.babies).toBe(12);
    const t = transportRows(cases);
    expect(t.find((r) => r.key === 'ambulance')!.babies).toBe(12);
    expect(t.find((r) => r.key === 'own')!.deaths).toBe(5);
    const types = referralTypeRows(cases);
    expect(types.map((r) => r.key)).toEqual(['inborn', 'facility', 'community']);
  });

  it('summarises onward referrals', () => {
    const o = outgoingReferrals(cases);
    expect(o.referredOut.events).toBe(1);
    expect(o.destinations[0]).toEqual({ name: 'GMCH Guwahati', n: 1 });
    expect(o.reasons[0].reason).toBe('Needs ventilator');
  });
});
