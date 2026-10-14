/**
 * Area-wise view: rates for every district / block, how each compares with the
 * rest, and which risk factors are unusually common there (the likely reasons).
 */
import type { AnalysisCase, Area } from './types';
import { coreRates, CoreRates } from './metrics';
import { isLiveBirth, isNeonatalDeath } from './derive';
import { relativeRisk, RelativeRiskResult } from './stats';
import { RiskFactor, FactorContext } from './riskFactors';
import { RATE_TARGETS, Rag, ragForRate } from './targets';

export type AreaGrouping = 'district' | 'block';

export interface AreaRate {
  area: Area;
  rates: CoreRates;
  /** Newborn death risk here compared with all other areas. */
  vsRest: RelativeRiskResult;
  status: Rag;
}

const areaKey = (c: AnalysisCase, level: AreaGrouping) => (level === 'district' ? c.districtId : c.blockId);

/** Rates for every area at a level, worst first. */
export const areaRates = (cases: AnalysisCase[], areas: Area[], level: AreaGrouping): AreaRate[] => {
  const live = cases.filter(isLiveBirth);
  const totalDeaths = live.filter(isNeonatalDeath).length;
  return areas
    .filter((a) => a.level === level)
    .map((area) => {
      const inArea = cases.filter((c) => areaKey(c, level) === area.id);
      const rates = coreRates(inArea);
      const restBirths = live.length - rates.liveBirths;
      const restDeaths = totalDeaths - rates.neonatalDeaths;
      return {
        area,
        rates,
        vsRest: relativeRisk(rates.neonatalDeaths, rates.liveBirths, restDeaths, restBirths),
        status: ragForRate(rates.nmr, RATE_TARGETS.nmr.value),
      };
    })
    .filter((r) => r.rates.totalBirths > 0)
    .sort((a, b) => (b.rates.nmr.value ?? -1) - (a.rates.nmr.value ?? -1));
};

export interface AreaDriver {
  factor: RiskFactor;
  /** Share of babies with the factor, per 100 assessed. */
  inside: number;
  outside: number;
  insideAssessed: number;
}

/**
 * Factors that are much more common in an area than elsewhere. Only factors
 * already shown to raise the outcome (`linkedFactors`) are considered, so every
 * "reason" listed is both common here and dangerous. Ranked by how much extra
 * risk the excess brings, with at most one factor per group so the reasons
 * cover different things (distance, anemia, care in the unit...).
 */
export const areaDrivers = (
  cases: AnalysisCase[],
  areaId: string,
  level: AreaGrouping,
  linkedFactors: Array<{ factor: RiskFactor; relativeRisk: number | null }>,
  ctx: FactorContext,
  limit = 3
): AreaDriver[] => {
  const births = cases.filter((c) => c.status === 'delivered');
  const drivers: Array<AreaDriver & { score: number }> = [];
  for (const { factor, relativeRisk } of linkedFactors) {
    let inYes = 0, inN = 0, outYes = 0, outN = 0;
    for (const c of births) {
      const has = factor.test(c, ctx);
      if (has === null) continue;
      if (areaKey(c, level) === areaId) { inN++; if (has) inYes++; } else { outN++; if (has) outYes++; }
    }
    if (inN < 20 || outN < 20) continue;
    const inside = (inYes / inN) * 100;
    const outside = (outYes / outN) * 100;
    if (inside - outside < 10 || inside < 1.5 * outside) continue;
    drivers.push({ factor, inside, outside, insideAssessed: inN, score: (inside - outside) * Math.log(relativeRisk ?? 1) });
  }
  const seenDomains = new Set<string>();
  return drivers
    .sort((a, b) => b.score - a.score)
    .filter((d) => !seenDomains.has(d.factor.domain) && !!seenDomains.add(d.factor.domain))
    .slice(0, limit)
    .map(({ score: _score, ...d }) => d);
};
