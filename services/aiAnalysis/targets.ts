/**
 * Red / amber / green. A rate is green at or below its target, amber up to twice
 * the target, red above that, and grey when there are too few cases to judge.
 */
import type { RateResult } from './stats';

export type Rag = 'red' | 'amber' | 'green' | 'grey';

export interface RateTarget {
  value: number;
  source: string;
}

export type RateKey = 'nmr' | 'enmr' | 'imr' | 'sbr' | 'pmr';

export const RATE_TARGETS: Record<RateKey, RateTarget> = {
  nmr: { value: 12, source: 'SDG 3.2 target for 2030' },
  enmr: { value: 9, source: 'NeoLink working target (about three-quarters of the newborn death target)' },
  imr: { value: 28, source: 'National Health Policy 2017' },
  sbr: { value: 12, source: 'Every Newborn Action Plan target for 2030' },
  pmr: { value: 21, source: 'NeoLink working target (stillbirth + first-week targets)' },
};

export const RATE_LABELS: Record<RateKey, { short: string; long: string; per: string }> = {
  nmr: { short: 'NMR', long: 'Newborn deaths (first 28 days)', per: 'per 1,000 live births' },
  enmr: { short: 'ENMR', long: 'Deaths in the first week', per: 'per 1,000 live births' },
  imr: { short: 'IMR', long: 'Infant deaths (first year)', per: 'per 1,000 live births' },
  sbr: { short: 'SBR', long: 'Stillbirths', per: 'per 1,000 births' },
  pmr: { short: 'PMR', long: 'Stillbirths + first-week deaths', per: 'per 1,000 births' },
};

export const ragForRate = (r: RateResult, target: number): Rag => {
  if (r.value === null || r.reliability === 'insufficient') return 'grey';
  if (r.value <= target) return 'green';
  if (r.value <= 2 * target) return 'amber';
  return 'red';
};

export const RAG_LABEL: Record<Rag, string> = {
  red: 'Far above target',
  amber: 'Above target',
  green: 'At or below target',
  grey: 'Too few cases to judge',
};

/**
 * Deaths per 100 babies admitted to a newborn unit. There is no official
 * target; these bands are a NeoLink working benchmark and are labelled as such.
 */
export const UNIT_DEATH_BENCHMARK = { green: 5, amber: 10, source: 'NeoLink working benchmark (not an official target)' };

export const ragForUnitDeathRate = (r: RateResult): Rag => {
  if (r.value === null || r.reliability === 'insufficient') return 'grey';
  if (r.value <= UNIT_DEATH_BENCHMARK.green) return 'green';
  if (r.value <= UNIT_DEATH_BENCHMARK.amber) return 'amber';
  return 'red';
};
