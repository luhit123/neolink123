/**
 * The aggregate numbers an AI summary may use. Built only from the statistics
 * engine's results: rates, ranges, counts and rankings. Never patient records.
 */
import type { RateResult } from './stats';
import type { CoreRates, CauseCount, MonthPoint, FacilityRate } from './metrics';
import type { AreaRate, AreaDriver } from './areas';
import type { FactorAnalysis } from './riskAnalysis';
import type { HospitalRates, BandRow, UnitMonth, FactorCompleteness } from './hospitalMetrics';
import type { WeightBand } from './derive';
import type { SummaryFacts } from './aiNarrative';
import { CAUSE_INFO } from './insights';
import { RATE_TARGETS, UNIT_DEATH_BENCHMARK } from './targets';
import { RISK_DOMAINS } from './riskFactors';
import { WEIGHT_BAND_LABEL } from './hospitalMetrics';

const r1 = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

export const rateFact = (r: RateResult, unit: string) => ({
  value: r1(r.value),
  range_95: [r1(r.low), r1(r.high)],
  events: r.events,
  out_of: r.denominator,
  unit,
  small_numbers: r.reliability !== 'ok',
});

const factorFacts = (rows: FactorAnalysis[]) => rows.map((f) => ({
  factor: f.factor.label,
  group: RISK_DOMAINS[f.factor.domain],
  times_the_risk: r1(f.relativeRisk),
  range_95: [r1(f.ciLow), r1(f.ciHigh)],
  present_in_percent: r1((f.prevalence ?? 0) * 100),
  deaths_linked_estimate: Math.round(f.preventableEvents ?? 0),
  who_acts: f.factor.actors.join(', '),
  suggested_action: f.factor.action,
}));

const causeFacts = (causes: CauseCount[]) => causes.slice(0, 5).map((c) => ({
  cause: CAUSE_INFO[c.cause].label, share_percent: r1(c.share.value), deaths: c.deaths,
}));

const halves = <T>(points: T[], deaths: (p: T) => number, base: (p: T) => number, per: number) => {
  if (points.length < 4) return null;
  const half = Math.min(6, Math.floor(points.length / 2));
  const sum = (ps: T[], f: (p: T) => number) => ps.reduce((s, p) => s + f(p), 0);
  const recent = points.slice(-half);
  const before = points.slice(-2 * half, -half);
  const rate = (ps: T[]) => (sum(ps, base) ? r1((sum(ps, deaths) / sum(ps, base)) * per) : null);
  return { months_compared: half, recent_rate: rate(recent), previous_rate: rate(before), recent_deaths: sum(recent, deaths), previous_deaths: sum(before, deaths) };
};

/** Sample or field data: population rates. */
export const populationFacts = (input: {
  label: string;
  period: string;
  place: string;
  core: CoreRates;
  trend: MonthPoint[];
  causes: CauseCount[];
  zones: AreaRate[];
  drivers: AreaDriver[];
  linked: FactorAnalysis[];
  factorsChecked: number;
}): SummaryFacts => ({
  data: input.label,
  period: input.period,
  place: input.place,
  'Newborn deaths, first 28 days (NMR)': rateFact(input.core.nmr, 'per 1,000 live births'),
  'Deaths in the first week (ENMR)': rateFact(input.core.enmr, 'per 1,000 live births'),
  'Infant deaths, first year (IMR)': rateFact(input.core.imr, 'per 1,000 live births'),
  'Stillbirths (SBR)': rateFact(input.core.sbr, 'per 1,000 births'),
  'Newborn deaths on the day of birth': rateFact(input.core.first24hShare, 'percent of newborn deaths'),
  live_births: input.core.liveBirths,
  targets: Object.fromEntries(Object.entries(RATE_TARGETS).map(([k, t]) => [k.toUpperCase(), `${t.value} (${t.source})`])),
  'Trend (newborn deaths per 1,000 live births)': halves(input.trend, (p) => p.neonatalDeaths, (p) => p.liveBirths, 1000),
  'Main causes of newborn death': causeFacts(input.causes),
  'Highest-risk areas': input.zones.slice(0, 5).map((z) => ({
    area: z.area.name, NMR: r1(z.rates.nmr.value), deaths: z.rates.neonatalDeaths, live_births: z.rates.liveBirths,
    times_the_rate_elsewhere: r1(z.vsRest.relativeRisk), clearly_higher_than_elsewhere: z.vsRest.clearlyHigher,
    small_numbers: z.rates.nmr.reliability !== 'ok',
  })),
  'Unusually common in the top area': input.drivers.map((d) => ({
    factor: d.factor.label, here_percent: r1(d.inside), elsewhere_percent: r1(d.outside),
  })),
  risk_factors_checked: input.factorsChecked,
  'Risk factors linked with the most newborn deaths': factorFacts(input.linked.slice(0, 8)),
});

/** Real NeoLink admissions: deaths among admitted babies. */
export const hospitalFacts = (input: {
  period: string;
  place: string;
  rates: HospitalRates;
  bands: BandRow<WeightBand>[];
  trend: UnitMonth[];
  causes: CauseCount[];
  hospitals: FacilityRate[];
  linked: FactorAnalysis[];
  completeness: FactorCompleteness[];
  factorsChecked: number;
}): SummaryFacts => ({
  data: 'Real NeoLink admissions (NICU/SNCU babies and PICU children under 1 year). Not all births in an area, so NMR/IMR cannot be calculated.',
  period: input.period,
  place: input.place,
  finished_stays: input.rates.admissions,
  still_admitted: input.rates.stillAdmitted,
  'Deaths in the unit': rateFact(input.rates.deathRate, 'per 100 finished stays'),
  benchmark: `green up to ${UNIT_DEATH_BENCHMARK.green}, amber up to ${UNIT_DEATH_BENCHMARK.amber} per 100 (${UNIT_DEATH_BENCHMARK.source})`,
  'Deaths within 24 hours of admission': rateFact(input.rates.earlyDeathShare, 'percent of deaths'),
  'Born in this hospital (inborn)': rateFact(input.rates.inborn, 'deaths per 100'),
  'Born elsewhere (outborn)': rateFact(input.rates.outborn, 'deaths per 100'),
  'Referred out': rateFact(input.rates.referredOut, 'per 100 finished stays'),
  'Deaths by birth weight': input.bands.map((b) => ({
    weight: WEIGHT_BAND_LABEL[b.band], deaths: b.deaths, admissions: b.admissions, per_100: r1(b.deathRate.value),
    small_numbers: b.deathRate.reliability !== 'ok',
  })),
  'Trend (deaths per 100 finished stays)': halves(input.trend, (m) => m.deaths, (m) => m.admissions, 100),
  'Main causes of death': causeFacts(input.causes),
  'Hospitals (not adjusted for how sick the babies were)': input.hospitals.slice(0, 8).map((h) => ({
    hospital: h.facility.name, deaths: h.deaths, admissions: h.admissions, per_100: r1(h.deathRate.value),
    small_numbers: h.deathRate.reliability !== 'ok',
  })),
  risk_factors_checked: input.factorsChecked,
  'Risk factors linked with death in the unit': factorFacts(input.linked.slice(0, 8)),
  'Risk factors rarely or never recorded': input.completeness
    .filter((c) => (c.recorded.value ?? 0) < 50)
    .map((c) => c.factor.label)
    .slice(0, 15),
});
