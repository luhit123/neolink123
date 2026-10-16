/**
 * Facility performance, fairly compared.
 *
 * Raw death rates mislead: a referral centre receives sicker babies. Each
 * baby's expected chance of dying is estimated from its case mix (birth
 * weight, gestation, born here or elsewhere, age on arrival, newborn or older
 * infant), learned from all finished stays in the selection. Each hospital
 * (or unit) is then compared on observed vs expected deaths (O/E ratio):
 * above 1 = more deaths than its babies' case mix predicts.
 *
 * Crowding: babies in the unit each day vs its newborn beds, and whether
 * babies admitted on crowded days died more often.
 */
import type { AnalysisCase, Facility } from './types';
import { fitLogistic } from './riskModel';
import { relativeRisk, RelativeRiskResult } from './stats';

const finished = (c: AnalysisCase) => !!c.unitStay?.outcome;
const died = (c: AnalysisCase) => c.unitStay?.outcome === 'died';

/** Case-mix features (all 0/1). Unknown values get their own column so they do not bias the rest. */
const CASE_MIX: Array<{ id: string; test: (c: AnalysisCase) => boolean }> = [
  { id: 'elbw', test: (c) => (c.delivery?.birthWeightG ?? 9999) < 1000 },
  { id: 'vlbw', test: (c) => { const g = c.delivery?.birthWeightG ?? 9999; return g >= 1000 && g < 1500; } },
  { id: 'lbw', test: (c) => { const g = c.delivery?.birthWeightG ?? 9999; return g >= 1500 && g < 2500; } },
  { id: 'weight-unknown', test: (c) => c.delivery?.birthWeightG === undefined },
  { id: 'very-preterm', test: (c) => (c.delivery?.gestationalWeeks ?? 99) < 32 },
  { id: 'outborn', test: (c) => c.unitStay?.inborn === false },
  { id: 'late-arrival', test: (c) => (c.unitStay?.ageAtAdmissionHours ?? 0) >= 24 },
  { id: 'older-infant', test: (c) => (c.unitStay?.ageAtAdmissionHours ?? 0) >= 28 * 24 },
];

const row = (c: AnalysisCase) => [1, ...CASE_MIX.map((f) => (f.test(c) ? 1 : 0))];
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

export interface ExpectedModel {
  beta: number[];
  trainedOn: number;
  deaths: number;
}

/** Expected-death model from all finished stays. Null when there are too few deaths. */
export const caseMixModel = (cases: AnalysisCase[]): ExpectedModel | null => {
  const pop = cases.filter(finished);
  const deaths = pop.filter(died).length;
  if (deaths < 10 || pop.length - deaths < 10) return null;
  return { beta: fitLogistic(pop.map(row), pop.map((c) => (died(c) ? 1 : 0)), 1), trainedOn: pop.length, deaths };
};

export const expectedRisk = (m: ExpectedModel, c: AnalysisCase) =>
  sigmoid(row(c).reduce((s, x, j) => s + x * m.beta[j], 0));

export interface PerformanceRow {
  key: string;
  label: string;
  babies: number;
  observed: number;
  expected: number;
  /** Observed / expected deaths, with a 95% range (Byar). */
  ratio: number | null;
  low: number | null;
  high: number | null;
  /** The whole range is above 1 (more deaths than expected) or below 1. */
  verdict: 'higher' | 'lower' | 'as-expected';
  crudeRate: number;
  smallBabies: number;
  outborn: number;
  lateArrival: number;
}

const byar = (o: number, e: number): [number, number] => {
  if (e <= 0) return [0, 0];
  const lo = o === 0 ? 0 : (o * (1 - 1 / (9 * o) - 1.96 / (3 * Math.sqrt(o))) ** 3) / e;
  const o1 = o + 1;
  const hi = (o1 * (1 - 1 / (9 * o1) + 1.96 / (3 * Math.sqrt(o1))) ** 3) / e;
  return [lo, hi];
};

/** Observed vs expected deaths for each group (hospital or unit). */
export const performanceRows = (
  cases: AnalysisCase[],
  m: ExpectedModel,
  groupOf: (c: AnalysisCase) => { key: string; label: string } | null,
): PerformanceRow[] => {
  const groups = new Map<string, { label: string; list: AnalysisCase[] }>();
  for (const c of cases.filter(finished)) {
    const g = groupOf(c);
    if (!g) continue;
    const e = groups.get(g.key) ?? { label: g.label, list: [] };
    e.list.push(c);
    groups.set(g.key, e);
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const observed = g.list.filter(died).length;
      const expected = g.list.reduce((s, c) => s + expectedRisk(m, c), 0);
      const [low, high] = byar(observed, expected);
      const ratio = expected > 0 ? observed / expected : null;
      const share = (f: (c: AnalysisCase) => boolean) => (g.list.filter(f).length / g.list.length) * 100;
      return {
        key, label: g.label, babies: g.list.length, observed, expected, ratio, low, high,
        verdict: (low > 1 ? 'higher' : high < 1 ? 'lower' : 'as-expected') as PerformanceRow['verdict'],
        crudeRate: (observed / g.list.length) * 100,
        smallBabies: share((c) => (c.delivery?.birthWeightG ?? 9999) < 2500),
        outborn: share((c) => c.unitStay?.inborn === false),
        lateArrival: share((c) => (c.unitStay?.ageAtAdmissionHours ?? 0) >= 24),
      };
    })
    .filter((r) => r.babies >= 5)
    .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0));
};

export const byFacility = (facilities: Facility[]) => {
  const names = new Map(facilities.map((f) => [f.id, f.name]));
  return (c: AnalysisCase) => (c.unitStay ? { key: c.unitStay.facilityId, label: names.get(c.unitStay.facilityId) ?? 'Unknown hospital' } : null);
};

export const byUnit = (c: AnalysisCase) => (c.unitStay?.unitName ? { key: c.unitStay.unitName, label: c.unitStay.unitName } : null);

// ------------------------------------------------------------------ crowding

export interface CrowdingResult {
  facilityId: string;
  beds: number;
  days: Array<{ day: string; inUnit: number; occupancy: number }>;
  daysOver: number;
  /** Death of babies admitted on a day over 100% vs other days. */
  vsCrowded: RelativeRiskResult | null;
  peak: number;
}

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Daily census vs newborn beds for one facility (needs beds set up in NeoLink). */
export const crowding = (cases: AnalysisCase[], facility: Facility, now = Date.now()): CrowdingResult | null => {
  const beds = facility.newbornBeds;
  const stays = cases.filter((c) => c.unitStay?.facilityId === facility.id && (c.unitStay.unitName ?? '') !== 'PICU');
  if (!beds || stays.length < 20) return null;
  const spans = stays
    .map((c) => ({ c, from: Date.parse(c.unitStay!.admittedAt), to: c.unitStay!.endedAt ? Date.parse(c.unitStay!.endedAt) : now }))
    .filter((s) => Number.isFinite(s.from) && Number.isFinite(s.to) && s.to >= s.from);
  if (!spans.length) return null;
  const start = Math.min(...spans.map((s) => s.from));
  const end = Math.min(now, Math.max(...spans.map((s) => s.to)));
  const census = new Map<string, number>();
  for (let t = start; t <= end; t += 86400_000) census.set(dayKey(t), 0);
  for (const s of spans) {
    for (let t = s.from; t <= s.to; t += 86400_000) {
      const k = dayKey(t);
      if (census.has(k)) census.set(k, census.get(k)! + 1);
    }
  }
  const days = [...census.entries()].map(([day, inUnit]) => ({ day, inUnit, occupancy: (inUnit / beds) * 100 }));
  const crowdedDays = new Set(days.filter((d) => d.occupancy > 100).map((d) => d.day));
  const fin = spans.filter((s) => finished(s.c));
  const onCrowded = fin.filter((s) => crowdedDays.has(dayKey(s.from)));
  const notCrowded = fin.filter((s) => !crowdedDays.has(dayKey(s.from)));
  return {
    facilityId: facility.id,
    beds,
    days,
    daysOver: crowdedDays.size,
    vsCrowded: onCrowded.length && notCrowded.length
      ? relativeRisk(onCrowded.filter((s) => died(s.c)).length, onCrowded.length, notCrowded.filter((s) => died(s.c)).length, notCrowded.length)
      : null,
    peak: Math.max(...days.map((d) => d.inUnit)),
  };
};
