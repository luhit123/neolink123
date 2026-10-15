/**
 * AI risk prediction: a penalised logistic regression learned from finished
 * cases, used to score babies still in the unit (or pregnancies still ongoing)
 * and to explain each score with the risk factors behind it.
 *
 * - Inputs are the risk factors (present / absent). A factor that is not
 *   recorded for a case is filled with how common it is (mean imputation).
 * - Ridge penalty keeps the model stable with many factors and few deaths.
 * - Accuracy is measured on cases the model did not learn from
 *   (cross-validation), and the score is withheld when it is not good enough.
 */
import type { AnalysisCase } from './types';
import { RISK_FACTORS, RiskFactor, OutcomeDef, FactorContext, RiskDomain } from './riskFactors';

export interface RiskModel {
  outcome: OutcomeDef;
  features: RiskFactor[];
  intercept: number;
  coef: number[];
  /** Share of training cases with each factor present (used for missing values). */
  means: number[];
  trainedOn: number;
  events: number;
  /** Area under the ROC curve on held-out cases: 0.5 = no better than chance, 1 = perfect. */
  auc: number | null;
  /** Observed vs predicted risk in held-out cases, by predicted-risk group. */
  calibration: Array<{ band: RiskBand; cases: number; predicted: number; observed: number }>;
  baseRisk: number;
  usable: boolean;
  /** Why the score is withheld, when it is. */
  reason?: string;
}

export type RiskBand = 'high' | 'medium' | 'low';

export interface CaseScore {
  case: AnalysisCase;
  risk: number;
  band: RiskBand;
  reasons: Array<{ factor: RiskFactor; weight: number }>;
  /** Factors that could not be checked for this case. */
  unknownFactors: number;
}

const MIN_EVENTS = 20;
const MIN_AUC = 0.65;

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Solve A x = b for symmetric positive-definite A (Cholesky). */
const solveSpd = (A: number[][], b: number[]): number[] => {
  const n = b.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) L[i][i] = Math.sqrt(Math.max(sum, 1e-10));
      else L[i][j] = sum / L[j][j];
    }
  }
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= L[i][k] * y[k];
    y[i] = sum / L[i][i];
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= L[k][i] * x[k];
    x[i] = sum / L[i][i];
  }
  return x;
};

/** Ridge logistic regression by iteratively reweighted least squares. Column 0 is the intercept (not penalised). */
export const fitLogistic = (X: number[][], y: number[], lambda = 1, iterations = 12): number[] => {
  const p = X[0]?.length ?? 0;
  let beta = new Array<number>(p).fill(0);
  const mean = y.reduce((s, v) => s + v, 0) / Math.max(1, y.length);
  beta[0] = Math.log(Math.max(mean, 1e-4) / Math.max(1 - mean, 1e-4));
  for (let it = 0; it < iterations; it++) {
    const H = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const g = new Array<number>(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const xi = X[i];
      let z = 0;
      for (let j = 0; j < p; j++) z += xi[j] * beta[j];
      const mu = sigmoid(z);
      const w = Math.max(mu * (1 - mu), 1e-6);
      const r = y[i] - mu;
      for (let j = 0; j < p; j++) {
        if (xi[j] === 0) continue;
        g[j] += xi[j] * r;
        const wx = w * xi[j];
        for (let k = 0; k <= j; k++) if (xi[k] !== 0) H[j][k] += wx * xi[k];
      }
    }
    for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) H[k][j] = H[j][k];
    for (let j = 1; j < p; j++) { H[j][j] += lambda; g[j] -= lambda * beta[j]; }
    const step = solveSpd(H, g);
    let change = 0;
    beta = beta.map((b, j) => { change = Math.max(change, Math.abs(step[j])); return b + step[j]; });
    if (change < 1e-6) break;
  }
  return beta;
};

/** Area under the ROC curve (Mann–Whitney), ties counted half. */
export const areaUnderCurve = (scores: number[], labels: number[]): number | null => {
  const pairs = scores.map((s, i) => [s, labels[i]] as const).sort((a, b) => a[0] - b[0]);
  const pos = labels.filter((l) => l === 1).length;
  const neg = labels.length - pos;
  if (!pos || !neg) return null;
  let rankSum = 0;
  for (let i = 0; i < pairs.length;) {
    let j = i;
    while (j < pairs.length && pairs[j][0] === pairs[i][0]) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (pairs[k][1] === 1) rankSum += avgRank;
    i = j;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
};

const bandOf = (risk: number, base: number): RiskBand => (risk >= 2 * base ? 'high' : risk >= base ? 'medium' : 'low');

export interface ModelOptions {
  /** Which risk-factor groups may be used (e.g. only what is known before birth). */
  domains?: RiskDomain[];
  excludeFactorIds?: string[];
  folds?: number;
  lambda?: number;
}

/**
 * Learn a risk model for `outcome` from finished cases. `population` must be
 * the cases whose outcome is known (e.g. finished stays, live births).
 */
export const trainRiskModel = (
  population: AnalysisCase[],
  outcome: OutcomeDef,
  ctx: FactorContext,
  opts: ModelOptions = {}
): RiskModel => {
  const { domains, excludeFactorIds = [], folds = 3, lambda = 1 } = opts;
  const labels = population.map((c) => (outcome.test(c) ? 1 : 0));
  const events = labels.filter((l) => l === 1).length;
  const baseRisk = population.length ? events / population.length : 0;
  const empty: RiskModel = {
    outcome, features: [], intercept: 0, coef: [], means: [], trainedOn: population.length, events,
    auc: null, calibration: [], baseRisk, usable: false,
  };
  if (events < MIN_EVENTS || population.length - events < MIN_EVENTS) {
    return { ...empty, reason: `Needs at least ${MIN_EVENTS} deaths and ${MIN_EVENTS} survivors with known outcome to learn from; there are ${events} deaths.` };
  }

  // Candidate factors: allowed group, recorded for at least 30% of cases, present in at least 10.
  const candidates = RISK_FACTORS.filter((f) => (!domains || domains.includes(f.domain))
    && !excludeFactorIds.includes(f.id) && f.id !== outcome.id);
  const raw = candidates.map((f) => population.map((c) => f.test(c, ctx)));
  const keep = candidates.map((_, j) => {
    const col = raw[j];
    const known = col.filter((v) => v != null).length;
    const present = col.filter((v) => v === true).length;
    return known >= 0.3 * population.length && present >= 10 && known - present >= 10;
  });
  const features = candidates.filter((_, j) => keep[j]);
  const columns = raw.filter((_, j) => keep[j]);
  if (!features.length) return { ...empty, reason: 'Too few risk factors are recorded to build a score.' };

  const means = columns.map((col) => {
    const known = col.filter((v) => v != null);
    return known.filter((v) => v).length / known.length;
  });
  const rowOf = (i: number) => [1, ...columns.map((col, j) => (col[i] == null ? means[j] : col[i] ? 1 : 0))];
  const X = population.map((_, i) => rowOf(i));

  // Held-out predictions (k-fold, deterministic split).
  const heldOut = new Array<number>(population.length).fill(0);
  for (let f = 0; f < folds; f++) {
    const trainIdx = X.map((_, i) => i).filter((i) => i % folds !== f);
    const beta = fitLogistic(trainIdx.map((i) => X[i]), trainIdx.map((i) => labels[i]), lambda);
    for (let i = f; i < X.length; i += folds) heldOut[i] = sigmoid(X[i].reduce((s, x, j) => s + x * beta[j], 0));
  }
  const auc = areaUnderCurve(heldOut, labels);
  const calibration = (['high', 'medium', 'low'] as RiskBand[]).map((band) => {
    const idx = heldOut.map((r, i) => [r, i] as const).filter(([r]) => bandOf(r, baseRisk) === band).map(([, i]) => i);
    return {
      band,
      cases: idx.length,
      predicted: idx.length ? idx.reduce((s, i) => s + heldOut[i], 0) / idx.length : 0,
      observed: idx.length ? idx.reduce((s, i) => s + labels[i], 0) / idx.length : 0,
    };
  });

  const beta = fitLogistic(X, labels, lambda);
  const usable = auc !== null && auc >= MIN_AUC;
  return {
    outcome, features, intercept: beta[0], coef: beta.slice(1), means, trainedOn: population.length, events,
    auc, calibration, baseRisk, usable,
    reason: usable ? undefined : `The score sorts babies correctly only ${Math.round((auc ?? 0.5) * 100)} times in 100 on cases it did not learn from (needs ${MIN_AUC * 100}).`,
  };
};

/** Score one case and list the factors that raise its risk most. */
export const scoreCase = (model: RiskModel, c: AnalysisCase, ctx: FactorContext): CaseScore => {
  let z = model.intercept;
  let unknown = 0;
  const reasons: CaseScore['reasons'] = [];
  model.features.forEach((f, j) => {
    const v = f.test(c, ctx);
    if (v == null) unknown++;
    const x = v == null ? model.means[j] : v ? 1 : 0;
    z += model.coef[j] * x;
    if (v === true && model.coef[j] > 0) reasons.push({ factor: f, weight: model.coef[j] * (1 - model.means[j]) });
  });
  const risk = sigmoid(z);
  return {
    case: c, risk, band: bandOf(risk, model.baseRisk), unknownFactors: unknown,
    reasons: reasons.sort((a, b) => b.weight - a.weight).slice(0, 4),
  };
};
