import { describe, expect, it } from 'vitest';
import { Patient, Unit } from '../../types';
import {
  calculateOperationsOverview,
  calculatePatientSurveillance,
  parseBloodPressure,
  parseVitalSigns,
} from '../operationsIntelligenceService';

const patient = (overrides: Partial<Patient> = {}): Patient => ({
  id: 'patient-1',
  name: 'Test patient',
  age: 4,
  ageUnit: 'years' as Patient['ageUnit'],
  gender: 'Female',
  admissionDate: '2026-08-09T08:00:00.000Z',
  diagnosis: 'Respiratory illness',
  progressNotes: [],
  outcome: 'In Progress',
  unit: Unit.PICU,
  institutionId: 'institution-1',
  institutionName: 'Test institution',
  ...overrides,
});

describe('operations intelligence', () => {
  it('parses structured vital signs without treating text as a clinical score', () => {
    expect(parseBloodPressure('90/50 mmHg')).toEqual({ systolicBp: 90, diastolicBp: 50 });
    expect(parseVitalSigns({ spo2: '86%', rr: '30', crt: '4' })).toMatchObject({
      spo2: 86,
      respiratoryRate: 30,
      capillaryRefillSeconds: 4,
    });
  });

  it('surfaces a falling oxygen trend as an urgent review signal', () => {
    const result = calculatePatientSurveillance(patient({
      progressNotes: [
        { date: '2026-08-09T10:00:00.000Z', vitals: { spo2: '96', rr: '20' } },
        { date: '2026-08-10T10:00:00.000Z', vitals: { spo2: '86', rr: '32' } },
      ],
    }), new Date('2026-08-10T12:00:00.000Z'));

    expect(result.level).toBe('Urgent review');
    expect(result.signals.map((signal) => signal.id)).toEqual(expect.arrayContaining([
      'low-oxygen-saturation',
      'falling-oxygen-saturation',
      'rising-respiratory-rate',
    ]));
  });

  it('keeps capacity and outcome denominators explicit', () => {
    const overview = calculateOperationsOverview([
      patient(),
      patient({ id: 'patient-2', outcome: 'Deceased', releaseDate: '2026-08-10T09:00:00.000Z' }),
    ], { PICU: 4, NICU: 0 }, [], new Date('2026-08-10T12:00:00.000Z'));

    expect(overview.activePatients).toBe(1);
    expect(overview.occupancy.find((item) => item.unit === Unit.PICU)).toMatchObject({ occupied: 1, capacity: 4 });
    expect(overview.deaths28d).toBe(1);
    expect(overview.caseFatalityRate28d).toBe(50);
  });
});
