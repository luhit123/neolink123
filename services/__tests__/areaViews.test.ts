import { describe, expect, it } from 'vitest';
import { ASSAM_DISTRICTS, MAP_COLS, MAP_ROWS, matchAssamDistrict } from '../aiAnalysis/assamDistricts';
import { districtIdFor, districtsFromPatients, patientToCase } from '../aiAnalysis/neolinkAdapter';
import { districtRows } from '../aiAnalysis/hospitalMetrics';
import { AdmissionType, AgeUnit, Unit } from '../../types';
import type { Patient } from '../../types';

describe('Assam districts', () => {
  it('has all 35 districts, each on its own tile inside the map', () => {
    expect(ASSAM_DISTRICTS).toHaveLength(35);
    const cells = new Set(ASSAM_DISTRICTS.map((d) => `${d.col},${d.row}`));
    expect(cells.size).toBe(35);
    expect(ASSAM_DISTRICTS.every((d) => d.col < MAP_COLS && d.row < MAP_ROWS)).toBe(true);
  });

  it('understands the spellings found in records', () => {
    expect(matchAssamDistrict('Kamrup (M)')?.id).toBe('kamrup-metropolitan');
    expect(matchAssamDistrict('KAMRUP METRO')?.id).toBe('kamrup-metropolitan');
    expect(matchAssamDistrict('Kamrup')?.id).toBe('kamrup');
    expect(matchAssamDistrict('Marigaon')?.id).toBe('morigaon');
    expect(matchAssamDistrict('Sibsagar')?.id).toBe('sivasagar');
    expect(matchAssamDistrict('Karimganj')?.id).toBe('sribhumi');
    expect(matchAssamDistrict('Nagaon District, Assam')?.id).toBe('nagaon');
    expect(matchAssamDistrict('Shillong')).toBeNull();
    expect(matchAssamDistrict('')).toBeNull();
    expect(districtIdFor('West Garo Hills')).toBe('district:other');
  });
});

let n = 0;
const patient = (district: string, died: boolean): Patient => ({
  id: `p${++n}`, name: 'x', age: 1, ageUnit: AgeUnit.Days, gender: 'Male', admissionDate: '2026-09-01T00:00:00Z',
  diagnosis: 'x', progressNotes: [], outcome: died ? 'Deceased' : 'Discharged', unit: Unit.NICU,
  institutionId: 'h', institutionName: 'H', district, admissionType: AdmissionType.OutbornCommunity,
} as Patient);

describe('results by home district', () => {
  it('merges spellings and ranks districts by deaths', () => {
    const patients = [
      ...Array.from({ length: 30 }, (_, i) => patient(i % 2 ? 'Kamrup (M)' : 'Kamrup Metro', i < 9)),
      ...Array.from({ length: 30 }, (_, i) => patient('Nalbari', i < 3)),
      patient('Shillong', false),
    ];
    const cases = patients.map((p) => patientToCase(p)!);
    const areas = districtsFromPatients(patients);
    expect(areas.map((a) => a.name).sort()).toEqual(['Kamrup Metropolitan', 'Nalbari', 'Outside Assam or not recorded']);
    const rows = districtRows(cases, areas);
    expect(rows[0].name).toBe('Kamrup Metropolitan');
    expect(rows[0].rates.deathRate.value).toBeCloseTo(30, 5);
    expect(rows[0].vsRest.relativeRisk!).toBeGreaterThan(2.5);
    expect(rows.find((r) => r.name === 'Nalbari')!.rates.deaths).toBe(3);
  });
});
