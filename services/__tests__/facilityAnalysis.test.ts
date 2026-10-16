import { describe, expect, it } from 'vitest';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { byFacility, byUnit, caseMixModel, crowding, performanceRows } from '../aiAnalysis/facilityAnalysis';
import { performanceInsight } from '../aiAnalysis/insights';
import { AdmissionType, AgeUnit, Unit } from '../../types';
import type { Patient } from '../../types';
import type { Facility } from '../aiAnalysis/types';

let n = 0;
const baby = (hosp: string, small: boolean, died: boolean, unit: Unit = Unit.NICU, extra: Partial<Patient> = {}): Patient => ({
  id: `f${++n}`, name: 'x', age: 1, ageUnit: AgeUnit.Days, gender: 'Male',
  admissionDate: '2026-08-01T00:00:00Z', releaseDate: '2026-08-05T00:00:00Z',
  diagnosis: 'x', progressNotes: [], outcome: died ? 'Deceased' : 'Discharged', unit,
  institutionId: hosp, institutionName: hosp, birthWeight: small ? 1.2 : 3.0, admissionType: AdmissionType.Inborn,
  ...extra,
} as Patient);

const facility = (id: string, beds = 0): Facility => ({
  id, dataset: 'live', name: `Hospital ${id}`, level: 'DH', areaId: '', districtId: '', blockId: null, lat: 0, lng: 0,
  hasSNCU: true, hasNBSU: false, hasNICU: true, sncuFunctional: true, newbornBeds: beds, radiantWarmers: 0,
  cpapMachines: 0, ventilators: 0, nursesPerShift: 0, doctorsPerShift: 0,
});

describe('fair comparison of hospitals', () => {
  // Hospital A takes mostly small babies (high raw death rate, but as expected for them).
  // Hospital B takes mostly big babies yet loses more of them than expected.
  const patients = [
    ...Array.from({ length: 60 }, (_, i) => baby('A', true, i < 24)),
    ...Array.from({ length: 20 }, (_, i) => baby('A', false, i < 1)),
    ...Array.from({ length: 20 }, (_, i) => baby('B', true, i < 8)),
    ...Array.from({ length: 80 }, (_, i) => baby('B', false, i < 12)),
  ];
  const cases = patients.map((p) => patientToCase(p)!);

  it('adjusts for case mix: the hospital with sicker babies is not blamed for it', () => {
    const model = caseMixModel(cases)!;
    expect(model).not.toBeNull();
    const rows = performanceRows(cases, model, byFacility([facility('A'), facility('B')]));
    const a = rows.find((r) => r.key === 'A')!;
    const b = rows.find((r) => r.key === 'B')!;
    expect(a.crudeRate).toBeGreaterThan(b.crudeRate); // A looks worse on raw rates...
    expect(b.ratio!).toBeGreaterThan(a.ratio!); // ...but B is worse for its case mix.
    expect(a.observed + b.observed).toBeCloseTo(a.expected + b.expected, 0);
    expect(performanceInsight(rows, 'hospital')!.basis).toContain('180 finished stays');
  });

  it('compares units within one hospital', () => {
    const units = [
      ...Array.from({ length: 30 }, (_, i) => baby('A', false, i < 3, Unit.SNCU)),
      ...Array.from({ length: 30 }, (_, i) => baby('A', true, i < 9, Unit.NICU)),
    ].map((p) => patientToCase(p)!);
    const rows = performanceRows(units, caseMixModel(units)!, byUnit);
    expect(rows.map((r) => r.label).sort()).toEqual(['NICU', 'SNCU']);
  });
});

describe('crowding', () => {
  it('counts babies in the unit each day against beds', () => {
    const patients = Array.from({ length: 24 }, (_, i) => baby('C', false, i % 6 === 0, Unit.NICU, {
      admissionDate: `2026-08-0${1 + (i % 3)}T08:00:00Z`, releaseDate: `2026-08-0${5 + (i % 3)}T08:00:00Z`,
    }));
    const cases = patients.map((p) => patientToCase(p)!);
    const c = crowding(cases, facility('C', 10), Date.parse('2026-08-10T00:00:00Z'))!;
    expect(c.beds).toBe(10);
    expect(c.peak).toBe(24);
    expect(c.daysOver).toBeGreaterThan(0);
    expect(crowding(cases, facility('C', 0))).toBeNull();
  });
});
