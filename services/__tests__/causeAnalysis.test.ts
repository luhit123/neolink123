import { describe, expect, it } from 'vitest';
import { causeMatrix } from '../aiAnalysis/causeAnalysis';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { OUTCOME_BY_ID } from '../aiAnalysis/riskFactors';
import { causeMatrixInsight } from '../aiAnalysis/insights';
import { AdmissionType, AgeUnit, Unit } from '../../types';
import type { Patient } from '../../types';

let n = 0;
const death = (diag: string, hoursAfterArrival: number, opts: Partial<Patient> = {}): Patient => {
  const admitted = new Date(Date.UTC(2026, 0, 10, 6));
  return {
    id: `d${++n}`, name: 'x', age: 0, ageUnit: AgeUnit.Days, gender: 'Male',
    admissionDate: admitted.toISOString(), admissionDateTime: admitted.toISOString(),
    dateOfBirth: admitted.toISOString(), diagnosis: diag, progressNotes: [], outcome: 'Deceased', unit: Unit.NICU,
    institutionId: 'h', institutionName: 'H', diagnosisAtDeath: diag,
    dateOfDeath: new Date(admitted.getTime() + hoursAfterArrival * 3600_000).toISOString(),
    ...opts,
  } as Patient;
};

describe('causes of death table', () => {
  const cases = [
    death('Birth asphyxia, HIE', 5, { birthWeight: 3.0, admissionType: AdmissionType.Inborn }),
    death('Birth asphyxia', 10, { birthWeight: 2.8, admissionType: AdmissionType.OutbornCommunity }),
    death('Late onset sepsis', 100, { birthWeight: 1.2, admissionType: AdmissionType.OutbornHealthFacility }),
    death('Preterm RDS', 30, { birthWeight: 0.9 }),
  ].map((p) => patientToCase(p)!);

  it('splits deaths by time after arrival', () => {
    const m = causeMatrix(cases, 'afterArrival');
    expect(m.total).toBe(4);
    expect(m.columns.slice(0, 4)).toEqual(['Within 24 h', '1–3 days', '4–7 days', 'After a week']);
    const asph = m.rows.find((r) => r.cause === 'birth-asphyxia')!;
    expect(asph.counts[0]).toBe(2);
    expect(m.columnTotals[0]).toBe(2);
  });

  it('marks missing details as "Not recorded"', () => {
    const m = causeMatrix(cases, 'origin');
    expect(m.columns).toContain('Not recorded');
    expect(m.columnTotals[m.columns.indexOf('Not recorded')]).toBe(1);
  });

  it('season uses the date of death', () => {
    const m = causeMatrix(cases, 'season');
    expect(m.columnTotals[0]).toBe(4); // January: winter
    expect(causeMatrixInsight(m, 'season')!.action).toMatch(/Winter plan/);
  });

  it('death within 24 h of arrival is its own outcome', () => {
    const o = OUTCOME_BY_ID['death-within-24h-of-arrival'];
    expect(cases.map((c) => o.test(c))).toEqual([true, true, false, false]);
  });
});
