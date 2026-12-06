/**
 * Referral and arrival: what NeoLink admissions record about babies who came
 * from elsewhere (age on arrival, who sent them, how they travelled) and about
 * babies this unit referred on. Finished stays only.
 *
 * The three delays (deciding, reaching, receiving care) need timed journey
 * steps, which NeoLink admissions do not hold; data entry (step 9) adds them.
 */
import type { AnalysisCase } from './types';
import { rate, RateResult, relativeRisk, RelativeRiskResult } from './stats';

const finished = (c: AnalysisCase) => !!c.unitStay?.outcome;
const died = (c: AnalysisCase) => c.unitStay?.outcome === 'died';
const outborn = (c: AnalysisCase) => c.unitStay?.inborn === false;
const hoursBetween = (a?: string, b?: string) => {
  const x = Date.parse(a ?? '');
  const y = Date.parse(b ?? '');
  return Number.isFinite(x) && Number.isFinite(y) ? (y - x) / 3600_000 : null;
};
const diedWithin24hOfArrival = (c: AnalysisCase) => {
  if (!died(c)) return false;
  const h = hoursBetween(c.unitStay!.admittedAt, c.death?.diedAt ?? c.unitStay!.endedAt);
  return h !== null && h < 24;
};

export interface GroupRow {
  key: string;
  label: string;
  babies: number;
  deaths: number;
  earlyDeaths: number;
  deathRate: RateResult;
  vsRest: RelativeRiskResult;
}

const groupRows = (cases: AnalysisCase[], keyOf: (c: AnalysisCase) => { key: string; label: string } | null, order?: string[]): GroupRow[] => {
  const groups = new Map<string, { label: string; list: AnalysisCase[] }>();
  for (const c of cases) {
    const k = keyOf(c);
    if (!k) continue;
    const g = groups.get(k.key) ?? { label: k.label, list: [] };
    g.list.push(c);
    groups.set(k.key, g);
  }
  const totalN = cases.filter((c) => keyOf(c)).length;
  const totalD = cases.filter((c) => keyOf(c) && died(c)).length;
  const rows = [...groups.entries()].map(([key, g]) => {
    const d = g.list.filter(died).length;
    return {
      key,
      label: g.label,
      babies: g.list.length,
      deaths: d,
      earlyDeaths: g.list.filter(diedWithin24hOfArrival).length,
      deathRate: rate(d, g.list.length, 100),
      vsRest: relativeRisk(d, g.list.length, totalD - d, totalN - g.list.length),
    };
  });
  return order
    ? order.map((k) => rows.find((r) => r.key === k)).filter((r): r is GroupRow => !!r).concat(rows.filter((r) => !order.includes(r.key)))
    : rows.sort((a, b) => b.babies - a.babies);
};

/** Outborn babies by age on arrival: where the danger point is. */
/** Day-based bands: NeoLink often records age on arrival in whole days. */
export const ARRIVAL_BANDS = ['< 24 h', '1–3 days', '4–7 days', 'Over a week'];
export const arrivalAgeRows = (cases: AnalysisCase[]): GroupRow[] =>
  groupRows(cases.filter((c) => finished(c) && outborn(c)), (c) => {
    const h = c.unitStay?.ageAtAdmissionHours;
    if (h === undefined || h === null) return null;
    const label = h < 24 ? ARRIVAL_BANDS[0] : h < 96 ? ARRIVAL_BANDS[1] : h < 192 ? ARRIVAL_BANDS[2] : ARRIVAL_BANDS[3];
    return { key: label, label };
  }, ARRIVAL_BANDS);

/** "Nalbari  CHC" and "nalbari chc" are the same sender. */
const normFacility = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Who sends babies: referring facility as written in the record. */
export const sourceRows = (cases: AnalysisCase[]): GroupRow[] =>
  groupRows(cases.filter((c) => finished(c) && outborn(c)), (c) => {
    const name = c.journey?.fromFacilityName?.trim();
    if (!name) return { key: 'not-recorded', label: 'Not recorded' };
    return { key: normFacility(name), label: name.replace(/\s+/g, ' ') };
  });

export const transportRows = (cases: AnalysisCase[]): GroupRow[] =>
  groupRows(cases.filter((c) => finished(c) && outborn(c)), (c) => {
    const t = c.journey?.transport;
    if (!t) return { key: 'not-recorded', label: 'Not recorded' };
    if (t.startsWith('ambulance')) return { key: 'ambulance', label: 'Government ambulance' };
    if (t === 'other-ambulance') return { key: 'other-ambulance', label: 'Other ambulance' };
    return { key: 'own', label: 'Self-arranged' };
  }, ['ambulance', 'other-ambulance', 'own', 'not-recorded']);

export const referralTypeRows = (cases: AnalysisCase[]): GroupRow[] =>
  groupRows(cases.filter(finished), (c) => {
    if (c.unitStay?.inborn === true) return { key: 'inborn', label: 'Born here' };
    const t = c.journey?.referralType;
    if (t === 'facility') return { key: 'facility', label: 'Sent by a health facility' };
    if (t === 'community') return { key: 'community', label: 'Brought from home / community' };
    return c.unitStay?.inborn === false ? { key: 'outborn-other', label: 'Born elsewhere (type not recorded)' } : null;
  }, ['inborn', 'facility', 'community', 'outborn-other']);

export interface OutgoingSummary {
  referredOut: RateResult;
  destinations: Array<{ name: string; n: number }>;
  reasons: Array<{ reason: string; n: number }>;
}

const topCounts = (values: string[], limit: number) => {
  const m = new Map<string, { label: string; n: number }>();
  for (const v of values) {
    const k = v.trim().toLowerCase();
    if (!k) continue;
    const e = m.get(k) ?? { label: v.trim(), n: 0 };
    e.n++;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n).slice(0, limit);
};

/** Babies this unit referred on: how many, where to, and why. */
export const outgoingReferrals = (cases: AnalysisCase[]): OutgoingSummary => {
  const done = cases.filter(finished);
  const out = done.filter((c) => c.unitStay!.outcome === 'referred');
  return {
    referredOut: rate(out.length, done.length, 100),
    destinations: topCounts(out.map((c) => c.unitStay?.referredTo ?? ''), 6).map((d) => ({ name: d.label, n: d.n })),
    reasons: topCounts(out.map((c) => c.unitStay?.referralReason ?? ''), 6).map((d) => ({ reason: d.label, n: d.n })),
  };
};

/** Arrival-age band with the highest death rate among bands with 10+ babies. */
export const dangerBand = (rows: GroupRow[]): GroupRow | null =>
  rows.filter((r) => r.babies >= 10).sort((a, b) => (b.deathRate.value ?? 0) - (a.deathRate.value ?? 0))[0] ?? null;
