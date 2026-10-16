/**
 * Measures that hospital (NeoLink admission) records can support. They count
 * babies whose stay has ended; babies still admitted are reported separately
 * because their outcome is not known yet.
 */
import type { AnalysisCase, Area } from './types';
import { monthKey, weightBand, WeightBand, gestationBand, GestationBand } from './derive';
import { rate, RateResult, relativeRisk, RelativeRiskResult } from './stats';
import { RISK_FACTORS, RiskFactor, FactorContext } from './riskFactors';

const finished = (c: AnalysisCase) => !!c.unitStay?.outcome;
const died = (c: AnalysisCase) => c.unitStay?.outcome === 'died';

export interface HospitalRates {
  /** Stays that have ended (discharged, died or referred out). */
  admissions: number;
  stillAdmitted: number;
  deaths: number;
  /** Deaths per 100 finished stays. */
  deathRate: RateResult;
  deathsWithin24hOfAdmission: number;
  /** Share of deaths that happened within 24 hours of admission (per 100 deaths). */
  earlyDeathShare: RateResult;
  inborn: RateResult;
  outborn: RateResult;
  /** Finished stays with inborn/outborn not recorded. */
  originUnknown: number;
  referredOut: RateResult;
  /** Share of finished stays with birth weight under 2.5 kg, among those weighed. */
  lowBirthWeight: RateResult;
  /** Share of finished stays born before 37 weeks, among those with gestation recorded. */
  preterm: RateResult;
}

export const hospitalRates = (cases: AnalysisCase[]): HospitalRates => {
  const stays = cases.filter((c) => !!c.unitStay);
  const done = stays.filter(finished);
  const deaths = done.filter(died);
  const early = deaths.filter((c) => {
    const at = Date.parse(c.unitStay!.admittedAt);
    const end = Date.parse(c.death?.diedAt ?? c.unitStay!.endedAt ?? '');
    return Number.isFinite(at) && Number.isFinite(end) && end - at < 24 * 3600_000;
  });
  const inb = done.filter((c) => c.unitStay!.inborn === true);
  const outb = done.filter((c) => c.unitStay!.inborn === false);
  const weighed = done.filter((c) => c.delivery?.birthWeightG !== undefined);
  const dated = done.filter((c) => c.delivery?.gestationalWeeks !== undefined);
  return {
    admissions: done.length,
    stillAdmitted: stays.length - done.length,
    deaths: deaths.length,
    deathRate: rate(deaths.length, done.length, 100),
    deathsWithin24hOfAdmission: early.length,
    earlyDeathShare: rate(early.length, deaths.length, 100),
    inborn: rate(inb.filter(died).length, inb.length, 100),
    outborn: rate(outb.filter(died).length, outb.length, 100),
    originUnknown: done.length - inb.length - outb.length,
    referredOut: rate(done.filter((c) => c.unitStay!.outcome === 'referred').length, done.length, 100),
    lowBirthWeight: rate(weighed.filter((c) => c.delivery!.birthWeightG! < 2500).length, weighed.length, 100),
    preterm: rate(dated.filter((c) => c.delivery!.gestationalWeeks! < 37).length, dated.length, 100),
  };
};

export interface BandRow<B extends string> {
  band: B | 'not recorded';
  admissions: number;
  deaths: number;
  deathRate: RateResult;
}

const bandRows = <B extends string>(cases: AnalysisCase[], order: B[], bandOf: (c: AnalysisCase) => B | null): BandRow<B>[] => {
  const done = cases.filter(finished);
  const groups = new Map<B | 'not recorded', AnalysisCase[]>();
  for (const c of done) {
    const b = bandOf(c) ?? 'not recorded';
    groups.set(b, [...(groups.get(b) ?? []), c]);
  }
  return [...order, 'not recorded' as const]
    .filter((b) => groups.has(b))
    .map((band) => {
      const list = groups.get(band)!;
      const d = list.filter(died).length;
      return { band, admissions: list.length, deaths: d, deathRate: rate(d, list.length, 100) };
    });
};

/** Death rate by birth weight: the standard newborn-unit comparison. */
export const weightBandMortality = (cases: AnalysisCase[]): BandRow<WeightBand>[] =>
  bandRows(cases, ['ELBW', 'VLBW', 'LBW', 'normal'], (c) =>
    c.delivery?.birthWeightG !== undefined ? weightBand(c.delivery.birthWeightG) : null);

export const gestationBandMortality = (cases: AnalysisCase[]): BandRow<GestationBand>[] =>
  bandRows(cases, ['extremely-preterm', 'very-preterm', 'moderate-late-preterm', 'term'], (c) =>
    c.delivery?.gestationalWeeks !== undefined ? gestationBand(c.delivery.gestationalWeeks) : null);

export const WEIGHT_BAND_LABEL: Record<WeightBand | 'not recorded', string> = {
  ELBW: 'Under 1 kg', VLBW: '1–1.5 kg', LBW: '1.5–2.5 kg', normal: '2.5 kg or more', 'not recorded': 'Not recorded',
};

export interface UnitMonth {
  month: string;
  admissions: number;
  deaths: number;
  deathRate: RateResult;
}

/** Death rate by month of admission (finished stays only). */
export const monthlyUnitTrend = (cases: AnalysisCase[]): UnitMonth[] => {
  const months = new Map<string, { a: number; d: number }>();
  for (const c of cases.filter(finished)) {
    const k = monthKey(c.unitStay!.admittedAt);
    const m = months.get(k) ?? { a: 0, d: 0 };
    m.a++;
    if (died(c)) m.d++;
    months.set(k, m);
  }
  return [...months.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([month, v]) => ({ month, admissions: v.a, deaths: v.d, deathRate: rate(v.d, v.a, 100) }));
};

export interface FactorCompleteness {
  factor: RiskFactor;
  /** Babies for whom the factor could be determined, per 100 finished stays. */
  recorded: RateResult;
}

/**
 * How often each risk factor is actually recorded. Factors never recorded
 * cannot be analysed; this tells hospitals which fields to fill in.
 */
export const factorCompleteness = (cases: AnalysisCase[], ctx: FactorContext, factors: RiskFactor[] = RISK_FACTORS): FactorCompleteness[] => {
  const done = cases.filter(finished);
  return factors.map((factor) => {
    let applicable = 0;
    let known = 0;
    for (const c of done) {
      // Population-limited factors (preterm, referred) only count where they apply.
      if (factor.population === 'preterm-births' && !((c.delivery?.gestationalWeeks ?? 99) < 34)) continue;
      if (factor.population === 'referred' && !c.journey) continue;
      applicable++;
      if (factor.test(c, ctx) != null) known++;
    }
    return { factor, recorded: rate(known, applicable, 100) };
  });
};

export interface DistrictRow {
  districtId: string;
  name: string;
  rates: HospitalRates;
  /** Death in the unit for babies from this district vs babies from everywhere else. */
  vsRest: RelativeRiskResult;
  outborn: RateResult;
}

/** Results by the baby's home district (finished stays). Worst first. */
export const districtRows = (cases: AnalysisCase[], areas: Area[]): DistrictRow[] => {
  const names = new Map(areas.filter((a) => a.level === 'district').map((a) => [a.id, a.name]));
  const all = hospitalRates(cases);
  const ids = [...new Set(cases.map((c) => c.districtId))];
  return ids
    .map((id) => {
      const subset = cases.filter((c) => c.districtId === id);
      const r = hospitalRates(subset);
      const done = subset.filter(finished);
      const outb = done.filter((c) => c.unitStay!.inborn === false).length;
      const knownOrigin = done.filter((c) => c.unitStay!.inborn !== undefined).length;
      return {
        districtId: id,
        name: names.get(id) ?? 'Outside Assam or not recorded',
        rates: r,
        vsRest: relativeRisk(r.deaths, r.admissions, all.deaths - r.deaths, all.admissions - r.admissions),
        outborn: rate(outb, knownOrigin, 100),
      };
    })
    .filter((d) => d.rates.admissions > 0 || d.rates.stillAdmitted > 0)
    .sort((x, y) => (y.rates.deathRate.value ?? -1) - (x.rates.deathRate.value ?? -1));
};
