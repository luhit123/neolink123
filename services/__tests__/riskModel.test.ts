import { describe, expect, it } from 'vitest';
import { areaUnderCurve, fitLogistic, scoreCase, trainRiskModel } from '../aiAnalysis/riskModel';
import { pregnancyWatchlist, unitWatchlist } from '../aiAnalysis/watchlist';
import { generateSampleDataset } from '../aiAnalysis/sampleData';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, outcomePopulation } from '../aiAnalysis/riskFactors';

describe('logistic regression and AUC', () => {
  it('recovers a known effect', () => {
    // y = 1 with probability 0.1 when x = 0 and 0.5 when x = 1 → log odds ratio = ln(9) ≈ 2.2
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const x = i % 2;
      X.push([1, x]);
      y.push(x ? (i % 4 === 1 ? 1 : 0) : (i % 20 === 0 ? 1 : 0));
    }
    const beta = fitLogistic(X, y, 0.01);
    expect(beta[1]).toBeGreaterThan(2);
    expect(beta[1]).toBeLessThan(2.4);
  });

  it('AUC: 1 when perfectly sorted, 0.5 when tied', () => {
    expect(areaUnderCurve([0.1, 0.2, 0.8, 0.9], [0, 0, 1, 1])).toBe(1);
    expect(areaUnderCurve([0.5, 0.5, 0.5, 0.5], [0, 1, 0, 1])).toBe(0.5);
    expect(areaUnderCurve([0.1, 0.2], [0, 0])).toBeNull();
  });
});

describe('AI risk score on the sample districts', () => {
  const ds = generateSampleDataset();
  const ctx = makeContext(ds.areas);

  it('learns death in the unit well enough to use, and explains each score', () => {
    const model = trainRiskModel(outcomePopulation(ds.cases, 'admitted'), OUTCOME_BY_ID['death-in-unit'], ctx);
    expect(model.usable).toBe(true);
    expect(model.auc!).toBeGreaterThan(0.75);
    // Calibrated: high group dies more than low group, as predicted.
    const high = model.calibration.find((c) => c.band === 'high')!;
    const low = model.calibration.find((c) => c.band === 'low')!;
    expect(high.observed).toBeGreaterThan(3 * low.observed);
    const sick = outcomePopulation(ds.cases, 'admitted').find((c) => (c.delivery?.birthWeightG ?? 9999) < 1500 && c.unitStay?.inborn === false)!;
    const s = scoreCase(model, sick, ctx);
    expect(s.reasons.map((r) => r.factor.id)).toEqual(expect.arrayContaining(['very-low-birth-weight']));
  });

  it('withholds the score when there are too few deaths to learn from', () => {
    const few = outcomePopulation(ds.cases, 'admitted').slice(0, 60);
    const model = trainRiskModel(few, OUTCOME_BY_ID['death-in-unit'], ctx);
    expect(model.usable).toBe(false);
    expect(model.reason).toMatch(/at least 20 deaths/);
  });

  it('watchlist: scores recent admissions and flags pregnancies by linked risk factors', () => {
    const unit = unitWatchlist(ds.cases, ctx, { fallbackToRecent: true });
    expect(unit.showingRecent).toBe(true);
    expect(unit.scores.length).toBeGreaterThan(0);
    expect(unit.scores[0].risk).toBeGreaterThanOrEqual(unit.scores[unit.scores.length - 1].risk);
    const preg = pregnancyWatchlist(ds.cases, ctx);
    expect(preg.total).toBeGreaterThan(100);
    expect(preg.flagged.length).toBeGreaterThan(0);
    expect(preg.flagged.every((p) => p.factors.length > 0 || p.score?.band === 'high')).toBe(true);
  });
});
