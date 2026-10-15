/**
 * The one engine every risk factor goes through.
 *
 *   analyseFactor        how much a factor raises an outcome, preventable events
 *   analyseAllFactors    all 62 factors against an outcome, ranked
 *   factorPrevalence     how common a factor is, by any grouping (area, month, trimester…)
 *   dangerousCombinations pairs of factors whose joint risk is far above either alone
 *   factorsBehindCause   which factors are most over-represented among deaths from a cause
 */
import type { AnalysisCase, Area, CauseOfDeath } from './types';
import { AnalysisSettings, DEFAULT_SETTINGS, isLiveBirth, isDelivered } from './derive';
import {
  RISK_FACTORS,
  RiskFactor,
  OutcomeDef,
  FactorContext,
  outcomePopulation,
} from './riskFactors';
import { RelativeRiskResult, relativeRisk, rate, RateResult, reliabilityOf, Reliability } from './stats';

export const makeContext = (areas: Area[], settings: AnalysisSettings = DEFAULT_SETTINGS): FactorContext => {
  const byId = new Map(areas.map((a) => [a.id, a]));
  return { settings, village: (id) => byId.get(id) };
};

/** Cases a factor applies to, intersected with the outcome's population. */
const factorPopulation = (cases: AnalysisCase[], factor: RiskFactor, outcome: OutcomeDef): AnalysisCase[] => {
  let base = outcomePopulation(cases, outcome.population);
  if (factor.population === 'preterm-births') base = base.filter((c) => (c.delivery?.gestationalWeeks ?? 99) < 34);
  if (factor.population === 'admitted') base = base.filter((c) => isLiveBirth(c) && !!c.unitStay?.outcome);
  if (factor.population === 'referred') base = base.filter((c) => !!c.journey);
  return base;
};

export interface FactorAnalysis extends RelativeRiskResult {
  factor: RiskFactor;
  outcome: OutcomeDef;
  /** Cases where the factor could not be determined (missing data). */
  unknown: number;
}

export const analyseFactor = (
  cases: AnalysisCase[],
  factor: RiskFactor,
  outcome: OutcomeDef,
  ctx: FactorContext
): FactorAnalysis => {
  let eN = 0, eE = 0, uN = 0, uE = 0, unknown = 0;
  for (const c of factorPopulation(cases, factor, outcome)) {
    const has = factor.test(c, ctx);
    if (has == null) { unknown++; continue; }
    const event = outcome.test(c);
    if (has) { eN++; if (event) eE++; } else { uN++; if (event) uE++; }
  }
  return { ...relativeRisk(eE, eN, uE, uN), factor, outcome, unknown };
};

/**
 * All factors against one outcome, ranked by estimated preventable events.
 * Factors that ARE the outcome (e.g. "low birth weight" vs "low birth weight")
 * are skipped.
 */
export const analyseAllFactors = (
  cases: AnalysisCase[],
  outcome: OutcomeDef,
  ctx: FactorContext,
  factors: RiskFactor[] = RISK_FACTORS
): FactorAnalysis[] =>
  factors
    .filter((f) => !(f.id === outcome.id || (outcome.id === 'low-birth-weight' && f.id.includes('birth-weight'))
      || (outcome.id === 'preterm' && f.id.includes('preterm'))
      || (outcome.id === 'asphyxia' && (f.id === 'low-apgar' || f.id === 'needed-resuscitation'))))
    .map((f) => analyseFactor(cases, f, outcome, ctx))
    .sort((a, b) => (b.preventableEvents ?? -1) - (a.preventableEvents ?? -1));

export interface PrevalenceRow {
  key: string;
  withFactor: number;
  assessed: number;
  share: RateResult; // per 100
}

/** How common a factor is in each group (area id, month, trimester…). */
export const factorPrevalence = (
  cases: AnalysisCase[],
  factor: RiskFactor,
  groupBy: (c: AnalysisCase) => string | null,
  ctx: FactorContext
): PrevalenceRow[] => {
  const groups = new Map<string, { yes: number; n: number }>();
  for (const c of cases.filter(isDelivered)) {
    const key = groupBy(c);
    if (key === null) continue;
    const has = factor.test(c, ctx);
    if (has == null) continue;
    const g = groups.get(key) ?? { yes: 0, n: 0 };
    g.n++;
    if (has) g.yes++;
    groups.set(key, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, withFactor: g.yes, assessed: g.n, share: rate(g.yes, g.n, 100) }))
    .sort((a, b) => a.key.localeCompare(b.key));
};

export interface CombinationResult {
  a: RiskFactor;
  b: RiskFactor;
  both: { n: number; events: number };
  neither: { n: number; events: number };
  /** Risk with both factors vs neither. */
  relativeRiskBoth: number | null;
  relativeRiskAOnly: number | null;
  relativeRiskBOnly: number | null;
  /**
   * Extra risk from having both, beyond the two effects added up (RERI).
   * Above 0 means the pair is worse together than separately.
   */
  excessRisk: number | null;
  reliability: Reliability;
}

/**
 * Pairs of factors whose combined risk is much higher than expected from each
 * alone. Pairs that mostly describe the same babies (e.g. "preterm" and "very
 * preterm") are skipped, as are pairs with too few babies having both.
 */
export const dangerousCombinations = (
  cases: AnalysisCase[],
  outcome: OutcomeDef,
  ctx: FactorContext,
  factors: RiskFactor[] = RISK_FACTORS,
  minBoth = 20
): CombinationResult[] => {
  const pop = outcomePopulation(cases, outcome.population);
  const flags = factors.map((f) => pop.map((c) => f.test(c, ctx)));
  const events = pop.map((c) => outcome.test(c));
  const results: CombinationResult[] = [];

  for (let i = 0; i < factors.length; i++) {
    for (let k = i + 1; k < factors.length; k++) {
      const cells = { both: [0, 0], aOnly: [0, 0], bOnly: [0, 0], neither: [0, 0] };
      for (let p = 0; p < pop.length; p++) {
        const fa = flags[i][p];
        const fb = flags[k][p];
        if (fa == null || fb == null) continue;
        const cell = fa && fb ? cells.both : fa ? cells.aOnly : fb ? cells.bOnly : cells.neither;
        cell[0]++;
        if (events[p]) cell[1]++;
      }
      if (cells.both[0] < minBoth || cells.neither[0] < minBoth) continue;
      // Mostly the same babies → not a combination.
      const overlap = cells.both[0] / (cells.both[0] + cells.aOnly[0] + cells.bOnly[0]);
      if (overlap > 0.6) continue;
      const risk = (cell: number[]) => (cell[0] ? (cell[1] + 0.5) / (cell[0] + 1) : null);
      const r00 = risk(cells.neither)!;
      const rr = (cell: number[]) => { const r = risk(cell); return r === null ? null : r / r00; };
      const rr11 = rr(cells.both);
      const rr10 = rr(cells.aOnly);
      const rr01 = rr(cells.bOnly);
      const excessRisk = rr11 !== null && rr10 !== null && rr01 !== null ? rr11 - rr10 - rr01 + 1 : null;
      results.push({
        a: factors[i], b: factors[k],
        both: { n: cells.both[0], events: cells.both[1] },
        neither: { n: cells.neither[0], events: cells.neither[1] },
        relativeRiskBoth: rr11, relativeRiskAOnly: rr10, relativeRiskBOnly: rr01, excessRisk,
        reliability: reliabilityOf(cells.both[1], cells.both[0]),
      });
    }
  }
  return results
    .filter((r) => r.reliability !== 'insufficient' && (r.relativeRiskBoth ?? 0) > 3 && (r.excessRisk ?? 0) > 1)
    .sort((x, y) => (y.excessRisk ?? 0) - (x.excessRisk ?? 0));
};

/** Factors most over-represented among deaths from one cause, vs all other live births. */
export const factorsBehindCause = (
  cases: AnalysisCase[],
  cause: CauseOfDeath,
  ctx: FactorContext,
  factors: RiskFactor[] = RISK_FACTORS
): FactorAnalysis[] => {
  const outcome: OutcomeDef = {
    id: `death-from-${cause}`,
    label: `Death from ${cause}`,
    population: 'live-births',
    test: (c) => c.outcome === 'died' && c.death?.mainCause === cause,
  };
  return analyseAllFactors(cases, outcome, ctx, factors)
    .filter((r) => (r.relativeRisk ?? 0) > 1 && r.exposed.events > 0)
    .sort((a, b) => (b.relativeRisk ?? 0) - (a.relativeRisk ?? 0));
};
