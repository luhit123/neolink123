import { describe, expect, it } from 'vitest';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { caseTimeline, redFlagCount } from '../aiAnalysis/timeline';
import { AdmissionType, AgeUnit, MaternalRiskFactor, Unit } from '../../types';
import type { Patient } from '../../types';

describe('case timeline', () => {
  it('shows birth, arrival, stay and death with red flags, and no names', () => {
    const p = {
      id: 'p1', name: 'Baby of Secret Mother', motherName: 'Secret Mother', ntid: 'DMC2026001',
      age: 2, ageUnit: AgeUnit.Days, gender: 'Female', unit: Unit.NICU, institutionId: 'h', institutionName: 'H',
      dateOfBirth: '2026-09-01T00:00:00Z', admissionDateTime: '2026-09-02T12:00:00Z', admissionDate: '2026-09-02T12:00:00Z',
      birthWeight: 1.1, gestationalAgeWeeks: 29, admissionType: AdmissionType.OutbornHealthFacility,
      referringHospital: 'Nalbari CHC', modeOfTransport: 'Self Arranged',
      maternalHistory: { riskFactors: [MaternalRiskFactor.Preeclampsia], antenatalSteroidsGiven: false },
      diagnosis: 'RDS', progressNotes: [], outcome: 'Deceased', dateOfDeath: '2026-09-02T20:00:00Z', diagnosisAtDeath: 'Preterm RDS',
    } as unknown as Patient;
    const steps = caseTimeline(patientToCase(p)!);
    expect(steps.map((s) => s.key)).toEqual(['birth', 'arrival', 'stay', 'outcome']);
    const labels = steps.flatMap((s) => s.flags.map((f) => f.label));
    expect(labels).toEqual(expect.arrayContaining([
      'Under 1.5 kg', 'Very preterm', 'Mother: pre-eclampsia', 'No full antenatal steroids',
      'Born elsewhere', 'No ambulance', 'Arrived after day 1', 'Died within 24 h of arrival',
    ]));
    expect(steps[1].facts).toContain('Sent by Nalbari CHC');
    expect(steps[3].title).toBe('Died');
    expect(redFlagCount(steps)).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(steps)).not.toContain('Secret');
  });

  it('a baby still in the unit has no outcome yet', () => {
    const p = {
      id: 'p2', name: 'x', age: 1, ageUnit: AgeUnit.Days, gender: 'Male', unit: Unit.SNCU, institutionId: 'h', institutionName: 'H',
      admissionDate: '2026-10-10T00:00:00Z', admissionType: AdmissionType.Inborn, diagnosis: 'Jaundice', progressNotes: [], outcome: 'In Progress',
    } as unknown as Patient;
    const steps = caseTimeline(patientToCase(p)!);
    expect(steps[steps.length - 1].title).toBe('Still in the unit');
    expect(steps[1].facts).toContain('Born in this hospital');
  });
});
