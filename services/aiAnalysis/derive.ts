/**
 * Derived facts about a case (classifications, timings) used by every analysis.
 * All thresholds are configurable through AnalysisSettings.
 */
import type { AnalysisCase, HbReading } from './types';

// ============================================================================
// Settings (adjustable cut-offs)
// ============================================================================

export interface AnalysisSettings {
  /** Hb (g/dL) cut-offs: normal ≥ mild; mild ≥ moderate; moderate ≥ severe; below severe = severe. */
  hb: { normalFrom: number; mildFrom: number; moderateFrom: number };
  /** Three-delays thresholds, in minutes. */
  delays: { decisionMin: number; reachingMin: number; careMin: number };
  /** Village-to-SNCU travel time considered long / very long (minutes). */
  travel: { longMin: number; veryLongMin: number };
}

export const DEFAULT_SETTINGS: AnalysisSettings = {
  hb: { normalFrom: 11, mildFrom: 10, moderateFrom: 7 },
  delays: { decisionMin: 60, reachingMin: 120, careMin: 30 },
  travel: { longMin: 60, veryLongMin: 120 },
};

// ============================================================================
// Time helpers
// ============================================================================

const HOUR = 60 * 60 * 1000;
export const minutesBetween = (from?: string, to?: string): number | null => {
  if (!from || !to) return null;
  const ms = Date.parse(to) - Date.parse(from);
  return Number.isFinite(ms) ? ms / 60000 : null;
};

export const monthKey = (iso: string): string => iso.slice(0, 7); // YYYY-MM

export type Season = 'winter' | 'pre-monsoon' | 'monsoon' | 'post-monsoon';
/** Assam / North-East India seasons. */
export const seasonOf = (iso: string): Season => {
  const m = new Date(iso).getUTCMonth() + 1;
  if (m === 12 || m <= 2) return 'winter';
  if (m <= 5) return 'pre-monsoon';
  if (m <= 9) return 'monsoon';
  return 'post-monsoon';
};

// ============================================================================
// Births and deaths
// ============================================================================

export const isDelivered = (c: AnalysisCase) => c.status === 'delivered' && !!c.delivery;
export const isStillbirth = (c: AnalysisCase) => isDelivered(c) && c.outcome === 'stillbirth';
export const isLiveBirth = (c: AnalysisCase) => isDelivered(c) && c.outcome !== 'stillbirth';

/** Age at death in hours, for babies born alive who died. */
export const deathAgeHours = (c: AnalysisCase): number | null =>
  isLiveBirth(c) && c.outcome === 'died' && c.death ? c.death.ageHours : null;

export type DeathAgeBand = 'first-24h' | 'first-week' | 'first-month' | 'first-year';
export const deathAgeBand = (ageHours: number): DeathAgeBand | null => {
  if (ageHours < 24) return 'first-24h';
  if (ageHours < 7 * 24) return 'first-week';
  if (ageHours < 28 * 24) return 'first-month';
  if (ageHours < 365 * 24) return 'first-year';
  return null;
};

export const diedWithinHours = (c: AnalysisCase, hours: number): boolean => {
  const age = deathAgeHours(c);
  return age !== null && age < hours;
};
export const isNeonatalDeath = (c: AnalysisCase) => diedWithinHours(c, 28 * 24);
export const isEarlyNeonatalDeath = (c: AnalysisCase) => diedWithinHours(c, 7 * 24);
export const isInfantDeath = (c: AnalysisCase) => diedWithinHours(c, 365 * 24);

// ============================================================================
// Baby at birth
// ============================================================================

export type GestationBand = 'extremely-preterm' | 'very-preterm' | 'moderate-late-preterm' | 'term';
export const gestationBand = (weeks: number): GestationBand =>
  weeks < 28 ? 'extremely-preterm' : weeks < 32 ? 'very-preterm' : weeks < 37 ? 'moderate-late-preterm' : 'term';

export type WeightBand = 'ELBW' | 'VLBW' | 'LBW' | 'normal';
export const weightBand = (grams: number): WeightBand =>
  grams < 1000 ? 'ELBW' : grams < 1500 ? 'VLBW' : grams < 2500 ? 'LBW' : 'normal';

/** Birth asphyxia proxy: 5-minute APGAR below 7, or the cause of death. */
export const hadAsphyxia = (c: AnalysisCase): boolean =>
  (c.delivery?.apgar5 !== undefined && c.delivery.apgar5 < 7) || c.death?.mainCause === 'birth-asphyxia';

const INFECTION_WORDS = /sepsis|pneumonia|meningitis|infection/i;
export const hadInfection = (c: AnalysisCase): boolean =>
  (c.unitStay?.diagnoses ?? []).some((d) => INFECTION_WORDS.test(d)) ||
  c.death?.mainCause === 'sepsis' || c.death?.mainCause === 'pneumonia';

// ============================================================================
// Anemia
// ============================================================================

export type AnemiaClass = 'normal' | 'mild' | 'moderate' | 'severe';
export const anemiaClass = (hb: number, s: AnalysisSettings = DEFAULT_SETTINGS): AnemiaClass =>
  hb >= s.hb.normalFrom ? 'normal' : hb >= s.hb.mildFrom ? 'mild' : hb >= s.hb.moderateFrom ? 'moderate' : 'severe';

export const lowestHb = (readings: HbReading[]): number | null =>
  readings.length ? Math.min(...readings.map((r) => r.value)) : null;

const ORDER = { T1: 0, T2: 1, T3: 2, delivery: 3 } as const;
/** Change from the first to the last Hb reading in pregnancy. */
export const hbChange = (readings: HbReading[]): number | null => {
  if (readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => ORDER[a.at] - ORDER[b.at]);
  return sorted[sorted.length - 1].value - sorted[0].value;
};

// ============================================================================
// Referral: the three delays
// ============================================================================

export interface ThreeDelays {
  /** Delay 1: deciding to seek care (problem recognised → decision). */
  deciding: boolean | null;
  /** Delay 2: reaching the facility that could treat (decision → arrival at last facility). */
  reaching: boolean | null;
  /** Delay 3: receiving proper care (arrival → first treatment). */
  receivingCare: boolean | null;
  minutes: { deciding: number | null; reaching: number | null; receivingCare: number | null };
}

export const threeDelays = (c: AnalysisCase, s: AnalysisSettings = DEFAULT_SETTINGS): ThreeDelays | null => {
  const j = c.journey;
  if (!j) return null;
  const lastVisit = j.visits[j.visits.length - 1];
  const reported = (v?: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const deciding = minutesBetween(j.recognisedAt ?? j.problemStartedAt, j.decisionAt) ?? reported(j.delayMinutes?.deciding);
  const reaching = minutesBetween(j.decisionAt, lastVisit?.arrivedAt) ?? reported(j.delayMinutes?.reaching);
  const receivingCare = minutesBetween(lastVisit?.arrivedAt, j.firstTreatmentAt) ?? reported(j.delayMinutes?.receivingCare);
  return {
    deciding: deciding === null ? null : deciding > s.delays.decisionMin,
    reaching: reaching === null ? null : reaching > s.delays.reachingMin,
    receivingCare: receivingCare === null ? null : receivingCare > s.delays.careMin,
    minutes: { deciding, reaching, receivingCare },
  };
};

/** The delay that took longest beyond its threshold (the "main" delay for this case). */
export const mainDelay = (c: AnalysisCase, s: AnalysisSettings = DEFAULT_SETTINGS): keyof ThreeDelays['minutes'] | null => {
  const d = threeDelays(c, s);
  if (!d) return null;
  const excess = {
    deciding: d.minutes.deciding !== null ? d.minutes.deciding - s.delays.decisionMin : -Infinity,
    reaching: d.minutes.reaching !== null ? d.minutes.reaching - s.delays.reachingMin : -Infinity,
    receivingCare: d.minutes.receivingCare !== null ? d.minutes.receivingCare - s.delays.careMin : -Infinity,
  };
  const [key, value] = Object.entries(excess).sort(([, a], [, b]) => b - a)[0] as [keyof ThreeDelays['minutes'], number];
  return value > 0 ? key : null;
};
