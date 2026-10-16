import { describe, expect, it } from 'vitest';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { buildAlerts, controlChart } from '../aiAnalysis/alerts';
import { AgeUnit, Unit } from '../../types';
import type { Patient } from '../../types';

let n = 0;
const stay = (admitted: string, died: string | null, diag = 'Respiratory distress'): Patient => ({
  id: `a${++n}`, name: 'x', age: 1, ageUnit: AgeUnit.Days, gender: 'Male', admissionDate: admitted,
  diagnosis: diag, progressNotes: [], outcome: died ? 'Deceased' : 'Discharged', unit: Unit.NICU,
  institutionId: 'h', institutionName: 'H', releaseDate: died ?? new Date(Date.parse(admitted) + 5 * 86400_000).toISOString(),
  ...(died ? { dateOfDeath: died, diagnosisAtDeath: diag } : {}),
} as Patient);

describe('alerts', () => {
  it('flags a month far above the usual death rate', () => {
    const patients: Patient[] = [];
    for (let m = 1; m <= 8; m++) {
      const mm = String(m).padStart(2, '0');
      for (let i = 0; i < 40; i++) patients.push(stay(`2026-${mm}-05T00:00:00Z`, i < (m === 6 ? 14 : 3) ? `2026-${mm}-${String(10 + (i % 15)).padStart(2, '0')}T00:00:00Z` : null));
    }
    const cases = patients.map((p) => patientToCase(p)!);
    const chart = controlChart(cases);
    expect(chart.find((p) => p.month === '2026-06')!.flag).toBe('red');
    expect(chart.filter((p) => p.flag).map((p) => p.month)).toEqual(['2026-06']);
    expect(buildAlerts(cases).some((a) => a.kind === 'month' && a.title.startsWith('June 2026'))).toBe(true);
  });

  it('flags three sepsis deaths in a week as a possible outbreak', () => {
    const cases = [
      stay('2026-09-01T00:00:00Z', '2026-09-03T00:00:00Z', 'Late onset sepsis'),
      stay('2026-09-02T00:00:00Z', '2026-09-06T00:00:00Z', 'Neonatal sepsis'),
      stay('2026-09-04T00:00:00Z', '2026-09-08T00:00:00Z', 'Septicaemia'),
      stay('2026-09-20T00:00:00Z', '2026-09-28T00:00:00Z', 'Neonatal sepsis'),
      ...Array.from({ length: 20 }, () => stay('2026-09-01T00:00:00Z', null)),
    ].map((p) => patientToCase(p)!);
    const outbreak = buildAlerts(cases).filter((a) => a.kind === 'cluster');
    expect(outbreak).toHaveLength(1);
    expect(outbreak[0].level).toBe('red');
    expect(outbreak[0].title).toBe('3 deaths from sepsis within a week');
    expect(outbreak[0].action).toMatch(/outbreak/);
  });

  it('stays quiet when nothing unusual happens', () => {
    const cases = Array.from({ length: 60 }, (_, i) => stay(`2026-0${1 + (i % 6)}-05T00:00:00Z`, i % 20 === 0 ? `2026-0${1 + (i % 6)}-15T00:00:00Z` : null))
      .map((p) => patientToCase(p)!);
    expect(buildAlerts(cases)).toEqual([]);
  });
});
