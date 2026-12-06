/**
 * Case-mix adjusted mortality (observed ÷ expected deaths), the standard way to
 * compare a unit's results fairly when some periods bring smaller or sicker babies.
 *
 * "Expected" comes from the AI Analysis risk model (penalised logistic regression
 * on recorded risk factors), trained on the unit's own finished stays in the 12
 * months before the period and applied to the stays that finished in the period.
 * So the ratio answers: "for babies like these, did fewer or more die than our
 * own last year would predict?" It is withheld when the model is not accurate
 * enough on held-out cases (the model's own AUC rule) or has too few deaths.
 */
import type { Patient } from '../../types';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { scoreCase, trainRiskModel } from '../aiAnalysis/riskModel';
import { OUTCOME_BY_ID, outcomePopulation } from '../aiAnalysis/riskFactors';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import { unitWatchlist } from '../aiAnalysis/watchlist';
import type { AnalysisCase } from '../aiAnalysis/types';
import type { Range } from './unitPerformance';
import { getCanonicalOutcome } from '../../utils/analytics';

const DAY = 86_400_000;

export interface CaseMixResult {
  available: boolean;
  /** Why the adjusted figure is not shown. */
  reason?: string;
  observed: number;
  expected: number;
  /** observed ÷ expected; below 1 = fewer deaths than expected. */
  ratio: number | null;
  /** 95% range for the ratio (Byar's approximation for a Poisson count). */
  ratioLow: number | null;
  ratioHigh: number | null;
  cases: number;
  /** Model accuracy on held-out cases (0.5 = chance, 1 = perfect). */
  auc: number | null;
  trainedOn: number;
  /** Babies in the unit now that the model rates high risk. */
  highRiskNow: number;
  inUnitNow: number;
}

/** Byar's 95% limits for an observed Poisson count. */
export const poissonLimits = (o: number): [number, number] => {
  const z = 1.96;
  const low = o === 0 ? 0 : o * (1 - 1 / (9 * o) - z / (3 * Math.sqrt(o))) ** 3;
  const o1 = o + 1;
  const high = o1 * (1 - 1 / (9 * o1) + z / (3 * Math.sqrt(o1))) ** 3;
  return [Math.max(0, low), high];
};

const endedIn = (c: AnalysisCase, start: number, end: number) => {
  const t = Date.parse(c.unitStay?.endedAt ?? '');
  return Number.isFinite(t) && t >= start && t <= end;
};

export const caseMixAdjusted = (patients: Patient[], range: Range): CaseMixResult => {
  const cases = patients.map(patientToCase).filter((c): c is AnalysisCase => !!c);
  const ctx = makeContext([]);
  const population = outcomePopulation(cases, 'admitted');
  const train = population.filter((c) => endedIn(c, range.start - 365 * DAY, range.start - 1));
  const current = population.filter((c) => endedIn(c, range.start, range.end));
  const observed = current.filter((c) => c.unitStay?.outcome === 'died').length;
  const model = trainRiskModel(train, OUTCOME_BY_ID['death-in-unit'], ctx);

  const empty: CaseMixResult = {
    available: false, observed, expected: 0, ratio: null, ratioLow: null, ratioHigh: null, cases: current.length,
    auc: model.auc, trainedOn: model.trainedOn, highRiskNow: 0, inUnitNow: 0,
  };
  if (!model.usable) return { ...empty, reason: model.reason ?? 'Not enough finished stays in the previous 12 months.' };
  if (current.length < 20) return { ...empty, reason: 'Fewer than 20 finished stays in this period.' };

  const expected = current.reduce((s, c) => s + scoreCase(model, c, ctx).risk, 0);
  // "In the unit now" = babies the dashboard still shows in care or in step down.
  // A record whose outcome text was left as "Step Down" after discharge is not
  // in the unit, and it may not even be loaded when only recent stays are.
  const stillHere = new Set(
    patients.filter((p) => ['In Progress', 'Step Down'].includes(getCanonicalOutcome(p))).map((p) => `neolink-${p.id}`),
  );
  const nowScores = unitWatchlist(cases, ctx).scores.filter((s) => stillHere.has(s.case.id));
  const [low, high] = poissonLimits(observed);
  return {
    available: true,
    observed,
    expected,
    ratio: expected > 0 ? observed / expected : null,
    ratioLow: expected > 0 ? low / expected : null,
    ratioHigh: expected > 0 ? high / expected : null,
    cases: current.length,
    auc: model.auc,
    trainedOn: model.trainedOn,
    highRiskNow: nowScores.filter((s) => s.band === 'high').length,
    inUnitNow: nowScores.length,
  };
};
