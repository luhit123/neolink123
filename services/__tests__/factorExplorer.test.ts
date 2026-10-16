import { describe, expect, it } from 'vitest';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { analyseFactor, factorPrevalence, makeContext } from '../aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_FACTOR_BY_ID } from '../aiAnalysis/riskFactors';
import { factorExplorerInsight } from '../aiAnalysis/insights';
import { AgeUnit, MaternalRiskFactor, Unit } from '../../types';
import type { Patient } from '../../types';

let n = 0;
const baby = (anemia: boolean | null, died: boolean, weightKg: number): Patient => ({
  id: `b${++n}`, name: 'x', age: 1, ageUnit: AgeUnit.Days, gender: 'Female', admissionDate: '2026-08-01T00:00:00Z',
  diagnosis: 'x', progressNotes: [], outcome: died ? 'Deceased' : 'Discharged', unit: Unit.SNCU,
  institutionId: 'h', institutionName: 'H', district: 'Nalbari', birthWeight: weightKg,
  maternalHistory: anemia === null ? undefined : { riskFactors: anemia ? [MaternalRiskFactor.Anemia] : [] },
} as Patient);

describe('anemia and any-factor view', () => {
  const cases = [
    ...Array.from({ length: 40 }, (_, i) => baby(true, i < 12, i < 25 ? 1.9 : 2.8)),
    ...Array.from({ length: 60 }, (_, i) => baby(false, i < 4, i < 10 ? 2.0 : 3.0)),
    ...Array.from({ length: 30 }, () => baby(null, false, 3.0)),
  ].map((p) => patientToCase(p)!);
  const ctx = makeContext([]);
  const factor = RISK_FACTOR_BY_ID['any-anemia'];

  it('counts only babies whose mother\'s history was recorded', () => {
    const rows = factorPrevalence(cases, factor, () => 'all', ctx);
    expect(rows[0].assessed).toBe(100);
    expect(rows[0].withFactor).toBe(40);
  });

  it('links anemia with death and small babies, and writes a takeaway', () => {
    const death = analyseFactor(cases, factor, OUTCOME_BY_ID['death-in-unit'], ctx);
    const lbw = analyseFactor(cases, factor, OUTCOME_BY_ID['low-birth-weight'], ctx);
    expect(death.relativeRisk).toBeCloseTo((12 / 40) / (4 / 60), 5);
    expect(death.clearlyHigher).toBe(true);
    expect(lbw.clearlyHigher).toBe(true);
    const note = factorExplorerInsight(factor, 40, [death, lbw], 100)!;
    expect(note.headline).toContain('Anemia (any)');
    expect(note.what).toContain('Recorded for 100 babies');
  });
});
