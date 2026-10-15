/**
 * Watchlist: who needs attention now, and why.
 *
 *  - Babies still in the unit: AI risk score (riskModel.ts), shown only when the
 *    model passes its accuracy check on cases it did not learn from.
 *  - Ongoing pregnancies: risk factors present that this data links with
 *    newborn deaths. An AI score is tried too, and used only if accurate enough.
 */
import type { AnalysisCase } from './types';
import { analyseAllFactors, FactorAnalysis } from './riskAnalysis';
import { OUTCOME_BY_ID, outcomePopulation, RiskDomain, FactorContext } from './riskFactors';
import { CaseScore, RiskModel, scoreCase, trainRiskModel } from './riskModel';

/** Factors that are known before birth (no delivery, referral or unit data). */
export const ANTENATAL_DOMAINS: RiskDomain[] = ['mother', 'pregnancy-care', 'maternal-illness', 'anemia', 'access-referral'];
const NOT_ANTENATAL = [
  'no-steroids-preterm', 'outborn', 'arrived-cold', 'arrived-low-sugar', 'arrived-low-oxygen', 'not-informed',
  'no-ambulance', 'skipped-facility', 'delay-deciding', 'delay-reaching', 'delay-care',
];

export interface UnitWatch {
  model: RiskModel;
  scores: CaseScore[];
  /** True when no baby is still admitted and recent admissions are shown instead (tests / demos only). */
  showingRecent: boolean;
}

export const unitWatchlist = (cases: AnalysisCase[], ctx: FactorContext, { fallbackToRecent = false } = {}): UnitWatch => {
  const model = trainRiskModel(outcomePopulation(cases, 'admitted'), OUTCOME_BY_ID['death-in-unit'], ctx);
  let current = cases.filter((c) => c.unitStay && !c.unitStay.outcome && c.outcome !== 'stillbirth');
  let showingRecent = false;
  if (!current.length && fallbackToRecent) {
    // Generated test data has no babies still admitted: score the last 30 days of admissions instead.
    const times = cases.filter((c) => c.unitStay).map((c) => Date.parse(c.unitStay!.admittedAt));
    const latest = times.length ? Math.max(...times) : 0;
    current = cases.filter((c) => c.unitStay && Date.parse(c.unitStay.admittedAt) > latest - 30 * 86400_000);
    showingRecent = current.length > 0;
  }
  const scores = model.usable ? current.map((c) => scoreCase(model, c, ctx)).sort((a, b) => b.risk - a.risk) : [];
  return { model, scores, showingRecent };
};

export interface PregnancyFlag {
  case: AnalysisCase;
  factors: FactorAnalysis[];
  /** AI risk, when the pregnancy model is accurate enough. */
  score?: CaseScore;
}

export interface PregnancyWatch {
  model: RiskModel;
  linked: FactorAnalysis[];
  flagged: PregnancyFlag[];
  total: number;
}

export const pregnancyWatchlist = (cases: AnalysisCase[], ctx: FactorContext): PregnancyWatch => {
  const pregnancies = cases.filter((c) => c.status === 'antenatal');
  const outcome = OUTCOME_BY_ID['neonatal-death'];
  const model = trainRiskModel(outcomePopulation(cases, 'live-births'), outcome, ctx, {
    domains: ANTENATAL_DOMAINS, excludeFactorIds: NOT_ANTENATAL,
  });
  const linked = analyseAllFactors(cases, outcome, ctx)
    .filter((f) => f.clearlyHigher && f.reliability !== 'insufficient'
      && ANTENATAL_DOMAINS.includes(f.factor.domain) && !NOT_ANTENATAL.includes(f.factor.id));
  const flagged = pregnancies
    .map((c) => ({
      case: c,
      factors: linked.filter((f) => f.factor.test(c, ctx) === true),
      score: model.usable ? scoreCase(model, c, ctx) : undefined,
    }))
    .filter((p) => p.factors.length > 0 || (p.score && p.score.band === 'high'))
    .sort((a, b) => (b.score?.risk ?? 0) - (a.score?.risk ?? 0)
      || b.factors.reduce((s, f) => s + Math.log(f.relativeRisk ?? 1), 0) - a.factors.reduce((s, f) => s + Math.log(f.relativeRisk ?? 1), 0));
  return { model, linked, flagged, total: pregnancies.length };
};
