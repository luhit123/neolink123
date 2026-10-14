/**
 * Small, dependency-free statistics. Every result carries the case counts it is
 * based on and a reliability flag, so the UI can warn when numbers are too small
 * to trust. Findings are associations ("linked with"), never proof of cause.
 */

export type Reliability = 'ok' | 'low' | 'insufficient';

/** Too few events or too small a denominator to rely on. */
export const reliabilityOf = (events: number, denominator: number): Reliability => {
  if (denominator < 30 || (events < 3 && denominator < 300)) return 'insufficient';
  if (events < 10 || denominator < 200) return 'low';
  return 'ok';
};

/** Wilson 95% interval for a proportion events/n. */
export const wilsonInterval = (events: number, n: number, z = 1.96): [number, number] => {
  if (n <= 0) return [0, 0];
  const p = events / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
};

export interface RateResult {
  /** Rate per `per` (e.g. per 1000 live births); null when the denominator is 0. */
  value: number | null;
  low: number | null;
  high: number | null;
  events: number;
  denominator: number;
  per: number;
  reliability: Reliability;
}

export const rate = (events: number, denominator: number, per = 1000): RateResult => {
  if (denominator <= 0) {
    return { value: null, low: null, high: null, events, denominator, per, reliability: 'insufficient' };
  }
  const [lo, hi] = wilsonInterval(events, denominator);
  return {
    value: (events / denominator) * per,
    low: lo * per,
    high: hi * per,
    events,
    denominator,
    per,
    reliability: reliabilityOf(events, denominator),
  };
};

export interface RelativeRiskResult {
  exposed: { n: number; events: number; risk: number | null };
  unexposed: { n: number; events: number; risk: number | null };
  /** How many times more likely the outcome is when the factor is present. */
  relativeRisk: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  /** The whole 95% interval is above 1. */
  clearlyHigher: boolean;
  /** Share of all outcome events linked to the factor (population attributable fraction). */
  attributableFraction: number | null;
  /** Events that might not occur if the factor were removed (PAF × total events). */
  preventableEvents: number | null;
  /** Share of the population that has the factor. */
  prevalence: number | null;
  reliability: Reliability;
}

/**
 * Relative risk with a 95% interval (log method; 0.5 added to each cell when any
 * cell is zero) and Levin's population attributable fraction.
 */
export const relativeRisk = (
  exposedEvents: number,
  exposedN: number,
  unexposedEvents: number,
  unexposedN: number
): RelativeRiskResult => {
  const totalN = exposedN + unexposedN;
  const totalEvents = exposedEvents + unexposedEvents;
  const result: RelativeRiskResult = {
    exposed: { n: exposedN, events: exposedEvents, risk: exposedN ? exposedEvents / exposedN : null },
    unexposed: { n: unexposedN, events: unexposedEvents, risk: unexposedN ? unexposedEvents / unexposedN : null },
    relativeRisk: null,
    ciLow: null,
    ciHigh: null,
    clearlyHigher: false,
    attributableFraction: null,
    preventableEvents: null,
    prevalence: totalN ? exposedN / totalN : null,
    reliability: reliabilityOf(exposedEvents, Math.min(exposedN, unexposedN)),
  };
  if (!exposedN || !unexposedN) return result;

  const zeroCell = [exposedEvents, exposedN - exposedEvents, unexposedEvents, unexposedN - unexposedEvents].some((c) => c === 0);
  const k = zeroCell ? 0.5 : 0;
  const a = exposedEvents + k;
  const n1 = exposedN + 2 * k;
  const c = unexposedEvents + k;
  const n0 = unexposedN + 2 * k;
  const rr = (a / n1) / (c / n0);
  const se = Math.sqrt(1 / a - 1 / n1 + 1 / c - 1 / n0);
  const ciLow = Math.exp(Math.log(rr) - 1.96 * se);
  const ciHigh = Math.exp(Math.log(rr) + 1.96 * se);
  const p = exposedN / totalN;
  const paf = rr > 1 ? (p * (rr - 1)) / (1 + p * (rr - 1)) : 0;

  return {
    ...result,
    relativeRisk: rr,
    ciLow,
    ciHigh,
    clearlyHigher: ciLow > 1,
    attributableFraction: paf,
    preventableEvents: paf * totalEvents,
  };
};

export const meanSd = (values: number[]): { mean: number | null; sd: number | null; n: number } => {
  const n = values.length;
  if (!n) return { mean: null, sd: null, n };
  const mean = values.reduce((s, v) => s + v, 0) / n;
  if (n < 2) return { mean, sd: null, n };
  return { mean, sd: Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)), n };
};
