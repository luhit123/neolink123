/**
 * Core mortality measures. All rates come with case counts, a 95% range and a
 * reliability flag (see stats.ts).
 *
 *   NMR  neonatal deaths (< 28 days) per 1,000 live births
 *   ENMR early neonatal deaths (< 7 days) per 1,000 live births
 *   IMR  infant deaths (< 1 year) per 1,000 live births
 *   SBR  stillbirths per 1,000 total births
 *   PMR  stillbirths + early neonatal deaths per 1,000 total births
 */
import type { AnalysisCase, CauseOfDeath, Facility } from './types';
import {
  isDelivered, isLiveBirth, isStillbirth, isNeonatalDeath, isEarlyNeonatalDeath, isInfantDeath,
  deathAgeHours, deathAgeBand, DeathAgeBand, monthKey, seasonOf, Season,
} from './derive';
import { rate, RateResult } from './stats';

export interface CoreRates {
  totalBirths: number;
  liveBirths: number;
  stillbirths: number;
  neonatalDeaths: number;
  earlyNeonatalDeaths: number;
  infantDeaths: number;
  deathsFirst24h: number;
  nmr: RateResult;
  enmr: RateResult;
  imr: RateResult;
  sbr: RateResult;
  pmr: RateResult;
  /** Share of neonatal deaths that happened in the first 24 hours (per 100). */
  first24hShare: RateResult;
}

export const coreRates = (cases: AnalysisCase[]): CoreRates => {
  const births = cases.filter(isDelivered);
  const live = births.filter(isLiveBirth);
  const still = births.filter(isStillbirth).length;
  const nnd = live.filter(isNeonatalDeath).length;
  const ennd = live.filter(isEarlyNeonatalDeath).length;
  const ind = live.filter(isInfantDeath).length;
  const d24 = live.filter((c) => (deathAgeHours(c) ?? Infinity) < 24).length;
  return {
    totalBirths: births.length,
    liveBirths: live.length,
    stillbirths: still,
    neonatalDeaths: nnd,
    earlyNeonatalDeaths: ennd,
    infantDeaths: ind,
    deathsFirst24h: d24,
    nmr: rate(nnd, live.length),
    enmr: rate(ennd, live.length),
    imr: rate(ind, live.length),
    sbr: rate(still, births.length),
    pmr: rate(still + ennd, births.length),
    first24hShare: rate(d24, nnd, 100),
  };
};

/** Deaths by age band (first 24 h, first week, first month, first year). */
export const deathsByAgeBand = (cases: AnalysisCase[]): Record<DeathAgeBand, number> => {
  const out: Record<DeathAgeBand, number> = { 'first-24h': 0, 'first-week': 0, 'first-month': 0, 'first-year': 0 };
  for (const c of cases) {
    const age = deathAgeHours(c);
    const band = age === null ? null : deathAgeBand(age);
    if (band) out[band]++;
  }
  return out;
};

export interface MonthPoint {
  month: string; // YYYY-MM
  liveBirths: number;
  neonatalDeaths: number;
  stillbirths: number;
  nmr: RateResult;
}

/**
 * Month-by-month: births and stillbirths by month of birth; neonatal deaths by
 * month of death. NMR for a month = that month's deaths / that month's births.
 */
export const monthlyTrend = (cases: AnalysisCase[]): MonthPoint[] => {
  const months = new Map<string, { lb: number; nnd: number; sb: number }>();
  const bump = (k: string, f: 'lb' | 'nnd' | 'sb') => {
    const m = months.get(k) ?? { lb: 0, nnd: 0, sb: 0 };
    m[f]++;
    months.set(k, m);
  };
  for (const c of cases.filter(isDelivered)) {
    const born = monthKey(c.delivery!.birthAt);
    if (isStillbirth(c)) bump(born, 'sb');
    else bump(born, 'lb');
    if (isNeonatalDeath(c) && c.death) bump(monthKey(c.death.diedAt), 'nnd');
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, liveBirths: v.lb, neonatalDeaths: v.nnd, stillbirths: v.sb, nmr: rate(v.nnd, v.lb) }));
};

export interface CauseCount {
  cause: CauseOfDeath;
  deaths: number;
  share: RateResult; // per 100 deaths
}

/** Main causes of death among infant deaths (optionally only neonatal). */
export const causesOfDeath = (cases: AnalysisCase[], neonatalOnly = true): CauseCount[] => {
  const deaths = cases.filter(neonatalOnly ? isNeonatalDeath : isInfantDeath);
  const counts = new Map<CauseOfDeath, number>();
  for (const c of deaths) {
    const cause = c.death?.mainCause ?? 'unknown';
    counts.set(cause, (counts.get(cause) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([cause, n]) => ({ cause, deaths: n, share: rate(n, deaths.length, 100) }))
    .sort((a, b) => b.deaths - a.deaths);
};

export const deathsBySeason = (cases: AnalysisCase[], cause?: CauseOfDeath): Record<Season, number> => {
  const out: Record<Season, number> = { winter: 0, 'pre-monsoon': 0, monsoon: 0, 'post-monsoon': 0 };
  for (const c of cases.filter(isNeonatalDeath)) {
    if (cause && c.death?.mainCause !== cause) continue;
    out[seasonOf(c.death!.diedAt)]++;
  }
  return out;
};

export interface FacilityRate {
  facility: Facility;
  admissions: number;
  deaths: number;
  deathRate: RateResult; // per 100 admissions
  inborn: { admissions: number; deaths: number; rate: RateResult };
  outborn: { admissions: number; deaths: number; rate: RateResult };
}

/** Death rate among babies admitted to each facility's newborn unit. */
export const facilityDeathRates = (cases: AnalysisCase[], facilities: Facility[]): FacilityRate[] => {
  const byFacility = new Map<string, AnalysisCase[]>();
  for (const c of cases) {
    if (!c.unitStay?.outcome || !isLiveBirth(c)) continue;
    const list = byFacility.get(c.unitStay.facilityId) ?? [];
    list.push(c);
    byFacility.set(c.unitStay.facilityId, list);
  }
  return facilities
    .filter((f) => byFacility.has(f.id))
    .map((facility) => {
      const adm = byFacility.get(facility.id)!;
      const died = (list: AnalysisCase[]) => list.filter((c) => c.unitStay!.outcome === 'died').length;
      const inb = adm.filter((c) => c.unitStay!.inborn === true);
      const outb = adm.filter((c) => c.unitStay!.inborn === false);
      return {
        facility,
        admissions: adm.length,
        deaths: died(adm),
        deathRate: rate(died(adm), adm.length, 100),
        inborn: { admissions: inb.length, deaths: died(inb), rate: rate(died(inb), inb.length, 100) },
        outborn: { admissions: outb.length, deaths: died(outb), rate: rate(died(outb), outb.length, 100) },
      };
    })
    .sort((a, b) => (b.deathRate.value ?? 0) - (a.deathRate.value ?? 0));
};

/** Inborn vs outborn death rate across all newborn units. */
export const inbornVsOutborn = (cases: AnalysisCase[]) => {
  const adm = cases.filter((c) => isLiveBirth(c) && !!c.unitStay?.outcome);
  const died = (list: AnalysisCase[]) => list.filter((c) => c.unitStay!.outcome === 'died').length;
  const inb = adm.filter((c) => c.unitStay!.inborn === true);
  const outb = adm.filter((c) => c.unitStay!.inborn === false);
  return {
    inborn: rate(died(inb), inb.length, 100),
    outborn: rate(died(outb), outb.length, 100),
  };
};
