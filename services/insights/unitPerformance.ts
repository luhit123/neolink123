/**
 * Unit performance: the few indicators a newborn unit needs to judge its care,
 * see where babies die, and find the gaps worth fixing first.
 *
 * Which indicators, and how they are defined, follows:
 *  - WHO prioritised quality-of-care indicators for small and/or sick newborns
 *    (Day et al., BMJ Open 2025): normothermia on admission, antenatal steroids,
 *    exclusive breast milk at discharge, survival by birth weight, cause of death,
 *    completeness of case notes.
 *  - MusQan KPIs for SNCU/NBSU (NHSRC/MoHFW 2022): mortality, LAMA and referral
 *    rates 20% below the unit's own baseline; >= 75% of low-birth-weight babies
 *    discharged successfully; >= 80% exclusively breastfed at discharge.
 *  - SUMAN bed occupancy: inpatient days x 100 / (beds x days).
 *  - MoHFW Child Death Review: every newborn death documented and reviewed (form within 48 h).
 *
 * Rates are "per 100 finished stays" (a stay ends in death, discharge, step-down,
 * referral or leaving against advice). Every rate carries its counts and a
 * small-numbers flag. Nothing here is a population rate (NMR/IMR): a unit only
 * sees the babies admitted to it.
 */
import type { Patient } from '../../types';
import { getCanonicalOutcome, getPatientAdmissionDate, getPatientDeathDate, parseAnalyticsDate } from '../../utils/analytics';
import { reliabilityOf, Reliability } from '../aiAnalysis/stats';
import { classifyDeath } from '../aiAnalysis/neolinkAdapter';
import type { CauseOfDeath } from '../aiAnalysis/types';

const DAY = 86_400_000;
const HOUR = 3_600_000;

// ------------------------------------------------------------------ one stay, normalised

export type StayOutcome = 'died' | 'home' | 'stepdown' | 'referred' | 'lama' | 'active';
export type Origin = 'inborn' | 'outborn-facility' | 'outborn-community' | 'unknown';
export type OriginFilter = 'all' | 'inborn' | 'outborn';

export interface Stay {
  patient: Patient;
  unit: string;
  admittedAt: number;
  endedAt: number | null;
  outcome: StayOutcome;
  origin: Origin;
  birthWeightG: number | null;
  gestationWeeks: number | null;
  /** First recorded temperature, if taken within 6 h of admission (°C). */
  admissionTempC: number | null;
  /** Mother got antenatal steroids (null = not recorded). */
  steroids: boolean | null;
  /** Feeding at discharge, from the saved discharge summary. */
  feeding: string | null;
  certified: boolean;
  hoursAfterAdmission: number | null;
  cause: CauseOfDeath | null;
}

const LEFT_AGAINST_ADVICE = /left against|against medical|discharge on request|\blama\b|\bdama\b|\bdor\b/i;

const outcomeOf = (p: Patient): StayOutcome => {
  switch (getCanonicalOutcome(p)) {
    case 'Deceased': return 'died';
    case 'Referred': return 'referred';
    case 'Step Down': return 'stepdown';
    case 'Discharged': {
      const type = p.savedDischargeSummary?.dischargeType ?? '';
      return LEFT_AGAINST_ADVICE.test(String(type)) || LEFT_AGAINST_ADVICE.test(String(p.outcome ?? '')) ? 'lama' : 'home';
    }
    default: return 'active';
  }
};

const originOf = (p: Patient): Origin => {
  const t = String(p.admissionType ?? '').toLowerCase();
  if (t === 'inborn') return 'inborn';
  if (t.includes('community')) return 'outborn-community';
  if (t.startsWith('outborn')) return 'outborn-facility';
  return 'unknown';
};

const ms = (v: unknown): number | null => {
  const d = parseAnalyticsDate(v);
  return d ? d.getTime() : null;
};

/** Temperature string ("36.2", "97.5 F") to °C; null if not a plausible body temperature. */
export const toCelsius = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const c = n > 45 ? ((n - 32) * 5) / 9 : n;
  return c >= 30 && c <= 43 ? Math.round(c * 10) / 10 : null;
};

const admissionTemp = (p: Patient, admittedAt: number): number | null => {
  const snap = toCelsius(p.vitalSigns?.temperature ?? p.vitalSigns?.temp);
  if (snap !== null) return snap;
  const notes = (p.progressNotes ?? [])
    .map((n) => ({ t: ms(n.date ?? n.timestamp), c: toCelsius(n.vitals?.temperature) }))
    .filter((n): n is { t: number; c: number } => n.t !== null && n.c !== null && n.t - admittedAt <= 6 * HOUR && n.t >= admittedAt - HOUR)
    .sort((a, b) => a.t - b.t);
  return notes[0]?.c ?? null;
};

const grams = (kg?: number): number | null => {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0) return null;
  const g = kg > 20 ? kg : kg * 1000; // a few records store grams
  return g >= 300 && g <= 6500 ? Math.round(g) : null;
};

export const toStay = (p: Patient): Stay | null => {
  if (p.isDraft) return null;
  const admittedAt = getPatientAdmissionDate(p)?.getTime() ?? null;
  if (admittedAt === null) return null;
  const outcome = outcomeOf(p);
  const endedAt = outcome === 'active' ? null
    : outcome === 'died' ? (getPatientDeathDate(p)?.getTime() ?? ms(p.releaseDate) ?? ms(p.dischargeDateTime))
      : outcome === 'stepdown' ? (ms(p.stepDownDate) ?? ms(p.releaseDate))
        : (ms(p.releaseDate) ?? ms(p.dischargeDateTime) ?? ms(p.finalDischargeDate));
  const ga = p.gestationalAgeWeeks ?? p.gestationalAge;
  return {
    patient: p,
    unit: String(p.unit ?? ''),
    admittedAt,
    endedAt,
    outcome,
    origin: originOf(p),
    birthWeightG: grams(p.birthWeight ?? p.weight),
    gestationWeeks: typeof ga === 'number' && ga >= 20 && ga <= 45 ? ga : null,
    admissionTempC: admissionTemp(p, admittedAt),
    steroids: typeof p.maternalHistory?.antenatalSteroidsGiven === 'boolean' ? p.maternalHistory.antenatalSteroidsGiven : null,
    feeding: p.savedDischargeSummary?.dischargeFeeding?.feedingType ?? null,
    certified: !!p.savedDeathCertificate,
    hoursAfterAdmission: outcome === 'died' && endedAt !== null ? Math.max(0, (endedAt - admittedAt) / HOUR) : null,
    cause: outcome === 'died' ? classifyDeath(p).main : null,
  };
};

export const matchesOrigin = (s: Stay, f: OriginFilter) =>
  f === 'all' || (f === 'inborn' ? s.origin === 'inborn' : s.origin === 'outborn-facility' || s.origin === 'outborn-community');

// ------------------------------------------------------------------ cohorts and rates

export interface Range { start: number; end: number }

export const admittedIn = (stays: Stay[], r: Range) => stays.filter((s) => s.admittedAt >= r.start && s.admittedAt <= r.end);
export const finishedIn = (stays: Stay[], r: Range) =>
  stays.filter((s) => s.outcome !== 'active' && s.endedAt !== null && s.endedAt >= r.start && s.endedAt <= r.end);

export interface Pct {
  n: number;
  d: number;
  /** Percentage, or null with no denominator. */
  value: number | null;
  reliability: Reliability;
}

export const pct = (n: number, d: number): Pct => ({
  n, d, value: d > 0 ? (n / d) * 100 : null, reliability: reliabilityOf(Math.min(n, d - n), d),
});

const count = <T,>(xs: T[], test: (x: T) => boolean) => xs.reduce((k, x) => k + (test(x) ? 1 : 0), 0);
const isDeath = (s: Stay) => s.outcome === 'died';
const aliveHome = (s: Stay) => s.outcome === 'home' || s.outcome === 'stepdown';

/** Inpatient days of each stay that fall inside the range (SUMAN). */
export const patientDays = (stays: Stay[], r: Range, now: number): number =>
  stays.reduce((sum, s) => {
    const from = Math.max(s.admittedAt, r.start);
    const to = Math.min(s.endedAt ?? now, r.end);
    return to > from ? sum + (to - from) / DAY : sum;
  }, 0);

// ------------------------------------------------------------------ indicators

export type Status = 'good' | 'watch' | 'act' | 'none';
export type IndicatorGroup = 'outcomes' | 'care' | 'unit';
export type IndicatorId =
  | 'mortality' | 'lbw-success' | 'lama' | 'referral'
  | 'normothermia' | 'steroids' | 'breastmilk' | 'certificates'
  | 'occupancy' | 'completeness';

export interface Target {
  value: number;
  /** 'max': lower is better (value must stay at or below); 'min': higher is better. */
  direction: 'max' | 'min';
  /** official = a national/WHO target; baseline = 20% better than the unit's last 12 months; working = NeoLink working target. */
  kind: 'official' | 'baseline' | 'working';
  label: string;
}

export interface Indicator {
  id: IndicatorId;
  group: IndicatorGroup;
  label: string;
  /** Plain description of numerator / denominator. */
  definition: string;
  rate: Pct;
  target: Target | null;
  status: Status;
  /** Same indicator in the previous period of equal length. */
  previous: Pct | null;
  source: string;
}

export const INDICATOR_SOURCES = {
  musqan: 'MusQan KPI (NHSRC/MoHFW 2022)',
  who: 'WHO quality indicator for small & sick newborns (2025)',
  suman: 'SUMAN bed-occupancy formula',
  cdr: 'MoHFW Child Death Review guideline',
  neolink: 'NeoLink working target',
} as const;

const statusFor = (value: number | null, t: Target | null, watchBand: number): Status => {
  if (value === null || !t) return 'none';
  if (t.direction === 'max') return value <= t.value ? 'good' : value <= t.value + watchBand ? 'watch' : 'act';
  return value >= t.value ? 'good' : value >= t.value - watchBand ? 'watch' : 'act';
};

/** MusQan: "20% reduction from the baseline". Baseline = the 12 months before the period. */
const baselineTarget = (baseline: Pct): Target | null =>
  baseline.value === null || baseline.d < 30 ? null
    : { value: baseline.value * 0.8, direction: 'max', kind: 'baseline', label: `≤ ${fmtPct(baseline.value * 0.8)} (20% below last year's ${fmtPct(baseline.value)})` };

/** Baseline targets: on target at/below 80% of baseline, watch up to the baseline itself, act above. */
const baselineStatus = (value: number | null, baseline: Pct, t: Target | null): Status => {
  if (value === null || !t || baseline.value === null) return 'none';
  return value <= t.value ? 'good' : value <= baseline.value ? 'watch' : 'act';
};

export const fmtPct = (v: number | null, digits = 0): string => (v === null ? '–' : `${v.toFixed(v > 0 && v < 1 && digits === 0 ? 1 : digits)}%`);

const LBW = (s: Stay) => s.birthWeightG !== null && s.birthWeightG < 2500;
const BREAST_MILK_ONLY = /exclusive breast|expressed breast|\bebm\b|donor/i;

interface IndicatorInputs {
  admitted: Stay[];
  finished: Stay[];
  allStays: Stay[];
  range: Range;
  beds: number | null;
  now: number;
}

const rawIndicators = (x: IndicatorInputs): Record<IndicatorId, Pct> => {
  const { admitted, finished, allStays, range, beds, now } = x;
  const lbwFinished = finished.filter(LBW);
  const withTemp = admitted.filter((s) => s.admissionTempC !== null);
  const preterm = admitted.filter((s) => s.gestationWeeks !== null && s.gestationWeeks < 34 && s.steroids !== null);
  const wentHome = finished.filter((s) => aliveHome(s) && s.feeding);
  const deaths = finished.filter(isDeath);
  const days = Math.max(1, (Math.min(range.end, now) - range.start) / DAY);
  const occupancy: Pct = beds && beds > 0
    ? { n: Math.round(patientDays(allStays, range, now)), d: Math.round(beds * days), value: (patientDays(allStays, range, now) * 100) / (beds * days), reliability: 'ok' }
    : { n: 0, d: 0, value: null, reliability: 'insufficient' };
  const complete = (s: Stay) => s.birthWeightG !== null && s.gestationWeeks !== null && s.admissionTempC !== null;
  return {
    mortality: pct(count(finished, isDeath), finished.length),
    'lbw-success': pct(count(lbwFinished, aliveHome), lbwFinished.length),
    lama: pct(count(finished, (s) => s.outcome === 'lama'), finished.length),
    referral: pct(count(finished, (s) => s.outcome === 'referred'), finished.length),
    normothermia: pct(count(withTemp, (s) => s.admissionTempC! >= 36.5 && s.admissionTempC! <= 37.5), withTemp.length),
    steroids: pct(count(preterm, (s) => s.steroids === true), preterm.length),
    breastmilk: pct(count(wentHome, (s) => BREAST_MILK_ONLY.test(s.feeding!)), wentHome.length),
    certificates: pct(count(deaths, (s) => s.certified), deaths.length),
    occupancy,
    completeness: pct(count(admitted, complete), admitted.length),
  };
};

const DEFS: Record<IndicatorId, { group: IndicatorGroup; label: string; definition: string; source: string }> = {
  mortality: { group: 'outcomes', label: 'Babies who died', definition: 'Deaths per 100 finished stays', source: INDICATOR_SOURCES.musqan },
  'lbw-success': { group: 'outcomes', label: 'Small babies sent home alive', definition: 'Babies under 2.5 kg discharged alive (home or step-down), per 100 finished stays under 2.5 kg', source: INDICATOR_SOURCES.musqan },
  lama: { group: 'outcomes', label: 'Left against advice', definition: 'LAMA, DAMA or discharge on request, per 100 finished stays', source: INDICATOR_SOURCES.musqan },
  referral: { group: 'outcomes', label: 'Referred to another hospital', definition: 'Referred out, per 100 finished stays', source: INDICATOR_SOURCES.musqan },
  normothermia: { group: 'care', label: 'Warm on arrival (36.5–37.5 °C)', definition: 'Admissions with a normal first temperature, of those with a temperature recorded', source: INDICATOR_SOURCES.who },
  steroids: { group: 'care', label: 'Steroids before preterm birth', definition: 'Babies under 34 weeks whose mother got antenatal steroids, of those with it recorded', source: INDICATOR_SOURCES.who },
  breastmilk: { group: 'care', label: 'Only breast milk at discharge', definition: 'Discharged alive on breast milk only (breastfeeding or expressed milk), of those with feeding recorded', source: `${INDICATOR_SOURCES.musqan}; ${INDICATOR_SOURCES.who}` },
  certificates: { group: 'care', label: 'Deaths documented', definition: 'Deaths with a death certificate saved in NeoLink', source: INDICATOR_SOURCES.cdr },
  occupancy: { group: 'unit', label: 'Bed occupancy', definition: 'Inpatient days × 100 ÷ (beds × days)', source: INDICATOR_SOURCES.suman },
  completeness: { group: 'unit', label: 'Key details recorded', definition: 'Admissions with birth weight, gestation and admission temperature all recorded', source: INDICATOR_SOURCES.who },
};

const FIXED_TARGETS: Partial<Record<IndicatorId, { target: Target; watch: number }>> = {
  'lbw-success': { target: { value: 75, direction: 'min', kind: 'official', label: '≥ 75%' }, watch: 10 },
  breastmilk: { target: { value: 80, direction: 'min', kind: 'official', label: '≥ 80%' }, watch: 10 },
  normothermia: { target: { value: 80, direction: 'min', kind: 'working', label: '≥ 80% (no national target)' }, watch: 20 },
  steroids: { target: { value: 80, direction: 'min', kind: 'working', label: '≥ 80% (no national target)' }, watch: 20 },
  certificates: { target: { value: 100, direction: 'min', kind: 'official', label: '100% (every death)' }, watch: 20 },
  occupancy: { target: { value: 100, direction: 'max', kind: 'official', label: '≤ 100% (above means shared cots)' }, watch: 20 },
  completeness: { target: { value: 95, direction: 'min', kind: 'working', label: '≥ 95%' }, watch: 15 },
};

export const buildIndicators = (
  stays: Stay[], range: Range, beds: number | null, now: number,
): Indicator[] => {
  const len = range.end - range.start;
  const prevRange = { start: range.start - len - 1, end: range.start - 1 };
  const baseRange = { start: range.start - 365 * DAY, end: range.start - 1 };
  const inputs = (r: Range): IndicatorInputs => ({ admitted: admittedIn(stays, r), finished: finishedIn(stays, r), allStays: stays, range: r, beds, now });
  const cur = rawIndicators(inputs(range));
  const prev = rawIndicators(inputs(prevRange));
  const base = rawIndicators(inputs(baseRange));

  return (Object.keys(DEFS) as IndicatorId[]).map((id) => {
    const def = DEFS[id];
    let target: Target | null = null;
    let status: Status = 'none';
    if (id === 'mortality' || id === 'lama' || id === 'referral') {
      target = baselineTarget(base[id]);
      status = baselineStatus(cur[id].value, base[id], target);
    } else if (FIXED_TARGETS[id]) {
      target = FIXED_TARGETS[id]!.target;
      status = statusFor(cur[id].value, target, FIXED_TARGETS[id]!.watch);
    }
    // Too few babies to judge: show the number, but do not colour it.
    if (cur[id].d < 10 && id !== 'occupancy') status = 'none';
    return {
      id, group: def.group, label: def.label, definition: def.definition, source: def.source,
      rate: cur[id], target, status, previous: prev[id].d > 0 ? prev[id] : null,
    };
  });
};

// ------------------------------------------------------------------ who, why and when

export type WeightBandId = 'lt1000' | '1000-1499' | '1500-1999' | '2000-2499' | 'ge2500' | 'unknown';
export const WEIGHT_BANDS: Array<{ id: WeightBandId; label: string; test: (g: number | null) => boolean }> = [
  { id: 'lt1000', label: 'Under 1 kg', test: (g) => g !== null && g < 1000 },
  { id: '1000-1499', label: '1–1.5 kg', test: (g) => g !== null && g >= 1000 && g < 1500 },
  { id: '1500-1999', label: '1.5–2 kg', test: (g) => g !== null && g >= 1500 && g < 2000 },
  { id: '2000-2499', label: '2–2.5 kg', test: (g) => g !== null && g >= 2000 && g < 2500 },
  { id: 'ge2500', label: '2.5 kg +', test: (g) => g !== null && g >= 2500 },
  { id: 'unknown', label: 'Not weighed', test: (g) => g === null },
];

export interface GroupRate { id: string; label: string; rate: Pct }

export const mortalityByWeight = (finished: Stay[]): GroupRate[] =>
  WEIGHT_BANDS.map((b) => {
    const xs = finished.filter((s) => b.test(s.birthWeightG));
    return { id: b.id, label: b.label, rate: pct(count(xs, isDeath), xs.length) };
  }).filter((r) => r.rate.d > 0);

export const ORIGIN_LABEL: Record<Origin, string> = {
  inborn: 'Born here',
  'outborn-facility': 'Referred from a facility',
  'outborn-community': 'Born at home / on the way',
  unknown: 'Not recorded',
};

export const mortalityByOrigin = (finished: Stay[]): GroupRate[] =>
  (['inborn', 'outborn-facility', 'outborn-community', 'unknown'] as Origin[]).map((o) => {
    const xs = finished.filter((s) => s.origin === o);
    return { id: o, label: ORIGIN_LABEL[o], rate: pct(count(xs, isDeath), xs.length) };
  }).filter((r) => r.rate.d > 0);

export interface CauseRow { cause: CauseOfDeath; deaths: number; share: number }

export const causesOfDeath = (deaths: Stay[]): CauseRow[] => {
  const by = new Map<CauseOfDeath, number>();
  deaths.forEach((s) => { if (s.cause) by.set(s.cause, (by.get(s.cause) ?? 0) + 1); });
  return [...by.entries()]
    .map(([cause, n]) => ({ cause, deaths: n, share: deaths.length ? (n / deaths.length) * 100 : 0 }))
    .sort((a, b) => b.deaths - a.deaths);
};

export const TIMING_BANDS = [
  { id: 'lt24h', label: 'First 24 h', test: (h: number) => h < 24 },
  { id: '1-3d', label: 'Day 2–3', test: (h: number) => h >= 24 && h < 72 },
  { id: '4-7d', label: 'Day 4–7', test: (h: number) => h >= 72 && h < 168 },
  { id: 'gt7d', label: 'After a week', test: (h: number) => h >= 168 },
] as const;

export const deathTiming = (deaths: Stay[]) => {
  const known = deaths.filter((s) => s.hoursAfterAdmission !== null);
  return TIMING_BANDS.map((b) => ({ id: b.id, label: b.label, rate: pct(count(known, (s) => b.test(s.hoursAfterAdmission!)), known.length) }));
};

// ------------------------------------------------------------------ month by month

export interface MonthRow { month: string; admissions: number; finished: number; deaths: number; mortality: number | null }

export const monthlyTrend = (stays: Stay[], months: number, now: number): MonthRow[] => {
  const end = new Date(now);
  const rows: MonthRow[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const from = new Date(end.getFullYear(), end.getMonth() - i, 1).getTime();
    const to = new Date(end.getFullYear(), end.getMonth() - i + 1, 1).getTime() - 1;
    const r = { start: from, end: to };
    const fin = finishedIn(stays, r);
    const deaths = count(fin, isDeath);
    const d = new Date(from);
    rows.push({
      month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      admissions: admittedIn(stays, r).length,
      finished: fin.length,
      deaths,
      mortality: fin.length ? (deaths / fin.length) * 100 : null,
    });
  }
  return rows;
};

// ------------------------------------------------------------------ gaps to act on

export interface Gap {
  id: string;
  title: string;
  action: string;
  evidence: string;
  status: Exclude<Status, 'good' | 'none'>;
  /** Rough number of babies affected in the period, used to rank gaps. */
  weight: number;
}

const GAP_TEXT: Record<IndicatorId, { action: string; evidence: string; title: (i: Indicator) => string; weight: (i: Indicator) => number }> = {
  mortality: {
    title: (i) => `${fmtPct(i.rate.value, 1)} of babies died (target ${i.target?.label.split(' (')[0]})`,
    action: 'Review every death within 48 hours and act on the weight group and cause with the most deaths.',
    evidence: 'MusQan asks every SNCU to cut deaths 20% below its own baseline.',
    weight: (i) => Math.max(0, i.rate.n - ((i.target?.value ?? 0) / 100) * i.rate.d) * 3,
  },
  'lbw-success': {
    title: (i) => `Only ${fmtPct(i.rate.value)} of babies under 2.5 kg went home alive (target 75%)`,
    action: 'Kangaroo care from birth, breast milk from day 1, CPAP and strict infection control for every baby under 2.5 kg.',
    evidence: 'WHO (2025): kangaroo care immediately after birth for every small or preterm baby who is not on life support.',
    weight: (i) => Math.max(0, ((75 - (i.rate.value ?? 75)) / 100) * i.rate.d) * 2,
  },
  lama: {
    title: (i) => `${fmtPct(i.rate.value, 1)} of families took the baby home against advice`,
    action: 'Counsel families on day 1 and daily; explain free care under JSSK; record the reason every time.',
    evidence: 'MusQan target: LAMA 20% below baseline. Babies taken home early often die at home.',
    weight: (i) => Math.max(0, i.rate.n - ((i.target?.value ?? 0) / 100) * i.rate.d) * 1.5,
  },
  referral: {
    title: (i) => `${fmtPct(i.rate.value, 1)} of babies were referred out`,
    action: 'Check each referral reason monthly: could CPAP, antibiotics or phototherapy here have kept the baby?',
    evidence: 'MusQan target: referrals 20% below baseline; transfers carry their own risk.',
    weight: (i) => Math.max(0, i.rate.n - ((i.target?.value ?? 0) / 100) * i.rate.d),
  },
  normothermia: {
    title: (i) => `Only ${fmtPct(i.rate.value)} of babies arrived warm (36.5–37.5 °C)`,
    action: 'Warm chain: skin-to-skin or a pre-warmed carrier in transport, warmer ready at triage, recheck within 1 hour.',
    evidence: 'Cold arrival raised the odds of death by 35% in 21 Kenyan units and about 2× in Ethiopia.',
    weight: (i) => Math.max(0, (((i.target?.value ?? 80) - (i.rate.value ?? 80)) / 100) * i.rate.d) * 0.8,
  },
  steroids: {
    title: (i) => `Only ${fmtPct(i.rate.value)} of mothers of babies under 34 weeks got steroids`,
    action: 'Give antenatal steroids to every woman likely to deliver before 34 weeks, and start them before referral.',
    evidence: 'One of the four WHO Every Newborn priority interventions for small and sick newborns.',
    weight: (i) => Math.max(0, (((i.target?.value ?? 80) - (i.rate.value ?? 80)) / 100) * i.rate.d) * 1.2,
  },
  breastmilk: {
    title: (i) => `${fmtPct(i.rate.value)} went home on breast milk only (target 80%)`,
    action: 'Help mothers express from day 1, feed by cup or paladai, and train families in participatory care.',
    evidence: 'MusQan target: at least 80% exclusively breastfed at discharge.',
    weight: (i) => Math.max(0, ((80 - (i.rate.value ?? 80)) / 100) * i.rate.d) * 0.5,
  },
  certificates: {
    title: (i) => `${i.rate.d - i.rate.n} of ${i.rate.d} deaths have no death certificate in NeoLink`,
    action: 'Complete the certificate and the facility death review form within 48 hours of every death.',
    evidence: 'MoHFW Child Death Review: every newborn death is reviewed; the form is due within 48 hours.',
    weight: (i) => (i.rate.d - i.rate.n) * 0.4,
  },
  occupancy: {
    title: (i) => `Beds were ${fmtPct(i.rate.value)} full`,
    action: 'Step stable babies down to the mother–newborn or KMC area; plan staff for the busiest months.',
    evidence: 'Above 100% babies share cots, which spreads infection (SNCU assessments, India).',
    weight: (i) => Math.max(0, (i.rate.value ?? 0) - 100) * 0.2,
  },
  completeness: {
    title: (i) => `Birth weight, gestation or temperature missing for ${fmtPct(100 - (i.rate.value ?? 100))} of admissions`,
    action: 'Record all three on admission for every baby; without them these gaps stay hidden.',
    evidence: 'WHO lists complete admission notes (temperature, weight, gestation) as a quality indicator.',
    weight: (i) => (i.rate.d - i.rate.n) * 0.1,
  },
};

export const findGaps = (indicators: Indicator[], byOrigin: GroupRate[], max = 3): Gap[] => {
  const gaps: Gap[] = indicators
    .filter((i) => i.status === 'act' || i.status === 'watch')
    .map((i) => ({
      id: i.id,
      title: GAP_TEXT[i.id].title(i),
      action: GAP_TEXT[i.id].action,
      evidence: GAP_TEXT[i.id].evidence,
      status: i.status as Gap['status'],
      weight: GAP_TEXT[i.id].weight(i) * (i.status === 'act' ? 1.5 : 1),
    }));

  // Babies born elsewhere dying far more often points at referral and transport.
  const inborn = byOrigin.find((r) => r.id === 'inborn')?.rate;
  const out = byOrigin.filter((r) => r.id === 'outborn-facility' || r.id === 'outborn-community');
  const outN = out.reduce((s, r) => s + r.rate.n, 0);
  const outD = out.reduce((s, r) => s + r.rate.d, 0);
  if (inborn && inborn.value && inborn.d >= 30 && outD >= 30) {
    const outRate = (outN / outD) * 100;
    const ratio = outRate / inborn.value;
    if (ratio >= 1.3) {
      gaps.push({
        id: 'outborn',
        title: `Babies born elsewhere died ${ratio.toFixed(1)}× as often as babies born here (${fmtPct(outRate, 1)} vs ${fmtPct(inborn.value, 1)})`,
        action: 'Work with referring units: stabilise before transfer (warmth, sugar, oxygen), call ahead, and use 102/108 ambulances.',
        evidence: 'Outborn babies have about 1.5–2× the mortality of inborn babies in Indian SNCU data.',
        status: ratio >= 1.6 ? 'act' : 'watch',
        weight: Math.max(0, outN - (inborn.value / 100) * outD) * (ratio >= 1.6 ? 1.5 : 1),
      });
    }
  }
  return gaps.sort((a, b) => b.weight - a.weight).slice(0, max);
};

// ------------------------------------------------------------------ everything for one view

export interface PerformanceReport {
  range: Range;
  admitted: Stay[];
  finished: Stay[];
  deaths: Stay[];
  indicators: Indicator[];
  byWeight: GroupRate[];
  byOrigin: GroupRate[];
  causes: CauseRow[];
  timing: ReturnType<typeof deathTiming>;
  months: MonthRow[];
  gaps: Gap[];
  /** Records that are not in any finished or admitted cohort but still in care. */
  inCareNow: number;
}

export const buildReport = (stays: Stay[], range: Range, beds: number | null, now = Date.now()): PerformanceReport => {
  const admitted = admittedIn(stays, range);
  const finished = finishedIn(stays, range);
  const deaths = finished.filter(isDeath);
  const indicators = buildIndicators(stays, range, beds, now);
  const byOrigin = mortalityByOrigin(finished);
  return {
    range, admitted, finished, deaths, indicators,
    byWeight: mortalityByWeight(finished),
    byOrigin,
    causes: causesOfDeath(deaths),
    timing: deathTiming(deaths),
    months: monthlyTrend(stays, 12, now),
    gaps: findGaps(indicators, byOrigin),
    inCareNow: stays.filter((s) => s.outcome === 'active').length,
  };
};
