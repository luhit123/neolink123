/**
 * Causes of death cross-tabulated by age at death, time after arrival, birth
 * weight, where the baby was born, and season. Deaths in the unit only.
 */
import type { AnalysisCase, CauseOfDeath } from './types';
import { seasonOf, weightBand } from './derive';
import { WEIGHT_BAND_LABEL } from './hospitalMetrics';

export type CauseDimension = 'age' | 'afterArrival' | 'weight' | 'origin' | 'season';

export const DIMENSION_LABEL: Record<CauseDimension, string> = {
  age: 'Age at death',
  afterArrival: 'Time after arrival',
  weight: 'Birth weight',
  origin: 'Where born',
  season: 'Season',
};

const COLUMNS: Record<CauseDimension, string[]> = {
  age: ['First day', '1–7 days', '1–4 weeks', '1–12 months'],
  afterArrival: ['Within 24 h', '1–3 days', '4–7 days', 'After a week'],
  weight: ['ELBW', 'VLBW', 'LBW', 'normal'].map((b) => WEIGHT_BAND_LABEL[b as keyof typeof WEIGHT_BAND_LABEL]),
  origin: ['Born here', 'Born elsewhere'],
  season: ['Winter (Dec–Feb)', 'Pre-monsoon (Mar–May)', 'Monsoon (Jun–Sep)', 'Post-monsoon (Oct–Nov)'],
};
const NOT_RECORDED = 'Not recorded';

const hours = (from?: string, to?: string) => {
  const a = Date.parse(from ?? '');
  const b = Date.parse(to ?? '');
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / 3600_000 : null;
};

const columnOf = (c: AnalysisCase, dim: CauseDimension): string => {
  const cols = COLUMNS[dim];
  switch (dim) {
    case 'age': {
      const h = c.death?.ageHours;
      if (h === undefined || h === null) return NOT_RECORDED;
      return h < 24 ? cols[0] : h < 7 * 24 ? cols[1] : h < 28 * 24 ? cols[2] : cols[3];
    }
    case 'afterArrival': {
      const h = hours(c.unitStay?.admittedAt, c.death?.diedAt);
      if (h === null || h < 0) return NOT_RECORDED;
      return h < 24 ? cols[0] : h < 72 ? cols[1] : h < 168 ? cols[2] : cols[3];
    }
    case 'weight': {
      const g = c.delivery?.birthWeightG;
      return g === undefined ? NOT_RECORDED : WEIGHT_BAND_LABEL[weightBand(g)];
    }
    case 'origin':
      return c.unitStay?.inborn === true ? cols[0] : c.unitStay?.inborn === false ? cols[1] : NOT_RECORDED;
    case 'season': {
      if (!c.death?.diedAt) return NOT_RECORDED;
      const s = seasonOf(c.death.diedAt);
      return cols[['winter', 'pre-monsoon', 'monsoon', 'post-monsoon'].indexOf(s)];
    }
  }
};

export interface CauseMatrix {
  columns: string[];
  rows: Array<{ cause: CauseOfDeath; counts: number[]; total: number }>;
  columnTotals: number[];
  total: number;
}

/** Deaths in the unit by main cause (rows) and the chosen dimension (columns). */
export const causeMatrix = (cases: AnalysisCase[], dim: CauseDimension): CauseMatrix => {
  const deaths = cases.filter((c) => c.unitStay?.outcome === 'died' || (c.outcome === 'died' && !c.unitStay));
  const used = new Set(deaths.map((c) => columnOf(c, dim)));
  const columns = [...COLUMNS[dim], ...(used.has(NOT_RECORDED) ? [NOT_RECORDED] : [])];
  const byCause = new Map<CauseOfDeath, number[]>();
  for (const c of deaths) {
    const cause = c.death?.mainCause ?? 'unknown';
    const counts = byCause.get(cause) ?? new Array(columns.length).fill(0);
    const i = columns.indexOf(columnOf(c, dim));
    if (i >= 0) counts[i]++;
    byCause.set(cause, counts);
  }
  const rows = [...byCause.entries()]
    .map(([cause, counts]) => ({ cause, counts, total: counts.reduce((s, v) => s + v, 0) }))
    .sort((a, b) => b.total - a.total);
  const columnTotals = columns.map((_, i) => rows.reduce((s, r) => s + r.counts[i], 0));
  return { columns, rows, columnTotals, total: deaths.length };
};
