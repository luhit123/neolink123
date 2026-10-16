/**
 * The plain-language note under every chart: what it shows, why it matters,
 * what to do, who should act, and how many cases it is based on.
 *
 * Notes are written from the numbers by fixed rules, so the same data always
 * gives the same note and every sentence can be traced to a figure. Findings are
 * described as links ("linked with", "more common among"), never as proven causes.
 */
import type { CauseOfDeath } from './types';
import type { CoreRates, MonthPoint, CauseCount, FacilityRate } from './metrics';
import type { HospitalRates, BandRow, UnitMonth, FactorCompleteness, DistrictRow } from './hospitalMetrics';
import { WEIGHT_BAND_LABEL } from './hospitalMetrics';
import type { WeightBand } from './derive';
import type { FactorAnalysis, CombinationResult } from './riskAnalysis';
import type { AreaRate, AreaDriver } from './areas';
import type { CauseMatrix, CauseDimension } from './causeAnalysis';
import type { GroupRow, OutgoingSummary } from './referralAnalysis';
import type { PerformanceRow, CrowdingResult } from './facilityAnalysis';
import type { Actor } from './riskFactors';
import { relativeRisk, Reliability } from './stats';
import { RATE_TARGETS } from './targets';

export interface Insight {
  /** One-line takeaway shown first; the rest is in "More detail". */
  headline?: string;
  what: string;
  why: string;
  action: string;
  who: string;
  /** "Based on …" — the case counts behind the chart. */
  basis: string;
  /** Shown when the numbers are small or the finding needs care. */
  caution?: string;
}

// ------------------------------------------------------------------ formatting
export const fmt = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(digits);

export const fmtInt = (v: number): string => v.toLocaleString('en-IN');

export const times = (v: number | null): string => (v === null ? '–' : `${fmt(v, 1)}×`);

/** Lower-case the first letter for use mid-sentence, leaving acronyms (SNCU, KMC) alone. */
const lowerFirst = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const joinActors = (actors: Actor[]): string => {
  const plural: Record<Actor, string> = {
    ASHA: 'ASHAs', ANM: 'ANMs', 'Medical officer': 'medical officers',
    'Facility in-charge': 'facility in-charges', 'District officer': 'district officers',
  };
  const names = [...new Set(actors)].map((a) => plural[a]);
  const text = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const smallNumbers = (...flags: Reliability[]): string | undefined =>
  flags.includes('insufficient')
    ? 'Too few cases to draw conclusions. Treat these numbers as a prompt to look closer, not as a finding.'
    : flags.includes('low')
      ? 'Small numbers: one or two cases more or less would change these figures noticeably.'
      : undefined;

// ------------------------------------------------------------------ causes
export const CAUSE_INFO: Record<CauseOfDeath, { label: string; action: string; actors: Actor[] }> = {
  prematurity: {
    label: 'Prematurity / low birth weight',
    action: 'Steroids for mothers in preterm labour, kangaroo mother care, warmth and breast milk for every small baby, and CPAP where needed.',
    actors: ['Facility in-charge', 'Medical officer', 'ASHA'],
  },
  'birth-asphyxia': {
    label: 'Birth asphyxia',
    action: 'Partograph in every labour, a trained resuscitator and a working bag-and-mask at every birth.',
    actors: ['Medical officer', 'Facility in-charge', 'ANM'],
  },
  sepsis: {
    label: 'Sepsis (infection)',
    action: 'Clean birth and cord care, hand hygiene in the unit, and the first antibiotic dose within an hour of suspicion.',
    actors: ['Facility in-charge', 'ANM', 'ASHA'],
  },
  pneumonia: {
    label: 'Pneumonia',
    action: 'Teach families the danger signs (fast breathing, chest indrawing); early referral and oxygen.',
    actors: ['ASHA', 'Medical officer'],
  },
  hypothermia: {
    label: 'Hypothermia (cold)',
    action: 'Warm chain from birth to arrival: skin-to-skin, delayed bathing, caps, warm rooms and warm transport.',
    actors: ['ASHA', 'ANM', 'District officer'],
  },
  'congenital-anomaly': {
    label: 'Birth defect',
    action: 'Screening in pregnancy, folic acid before and during early pregnancy, and timely referral for surgery.',
    actors: ['Medical officer', 'District officer'],
  },
  'neonatal-jaundice': {
    label: 'Jaundice',
    action: 'Check every baby for jaundice before discharge and at home visits; phototherapy without delay.',
    actors: ['ASHA', 'Facility in-charge'],
  },
  diarrhoea: {
    label: 'Diarrhoea',
    action: 'Exclusive breastfeeding, ORS and zinc, safe water.',
    actors: ['ASHA', 'ANM'],
  },
  malnutrition: {
    label: 'Malnutrition',
    action: 'Growth monitoring, feeding support and nutrition referral.',
    actors: ['ASHA', 'ANM'],
  },
  aspiration: {
    label: 'Aspiration',
    action: 'Correct feeding position and burping; watch small babies during feeds.',
    actors: ['ANM', 'ASHA'],
  },
  other: { label: 'Other', action: 'Review each case at the death review meeting.', actors: ['Medical officer'] },
  unknown: {
    label: 'Not known',
    action: 'Complete a death review or verbal autopsy for every death so the cause is known.',
    actors: ['Medical officer', 'District officer'],
  },
};

// ------------------------------------------------------------------ the notes
export const ratesInsight = (r: CoreRates, period: string): Insight => {
  const nmr = r.nmr.value ?? 0;
  const target = RATE_TARGETS.nmr.value;
  const share = r.first24hShare.value ?? 0;
  const ratio = target ? nmr / target : null;
  return {
    what: `Of ${fmtInt(r.liveBirths)} babies born alive, ${fmtInt(r.neonatalDeaths)} died in their first 28 days `
      + `(${fmt(nmr)} per 1,000). ${fmtInt(r.stillbirths)} were stillborn. `
      + `${fmt(share, 0)}% of newborn deaths happened within 24 hours of birth.`,
    why: nmr <= target
      ? `The newborn death rate is at or below the target of ${target}.`
      : `The newborn death rate is ${times(ratio)} the target of ${target} per 1,000. `
        + `About ${fmtInt(Math.max(0, Math.round(r.neonatalDeaths - (target * r.liveBirths) / 1000)))} fewer babies would have died at the target rate.`,
    action: share >= 30
      ? `Focus on the day of birth, where ${fmt(share, 0)}% of deaths happen: a skilled attendant, newborn resuscitation, warmth and breastfeeding within the first hour.`
      : 'Most deaths happen after the first day: focus on infection prevention, feeding, warmth at home and home visits on days 1, 3 and 7.',
    who: 'Medical officers and facility in-charges for care at birth; ASHAs for home visits.',
    basis: `Based on ${fmtInt(r.totalBirths)} births, ${fmtInt(r.neonatalDeaths)} newborn deaths and ${fmtInt(r.stillbirths)} stillbirths, ${period}.`,
    caution: smallNumbers(r.nmr.reliability, r.sbr.reliability),
  };
};

export const trendInsight = (points: MonthPoint[]): Insight | null => {
  if (points.length < 4) return null;
  const half = Math.min(6, Math.floor(points.length / 2));
  const recent = points.slice(-half);
  const before = points.slice(-2 * half, -half);
  const sum = (ps: MonthPoint[], f: 'liveBirths' | 'neonatalDeaths') => ps.reduce((s, p) => s + p[f], 0);
  const rr = relativeRisk(sum(recent, 'neonatalDeaths'), sum(recent, 'liveBirths'), sum(before, 'neonatalDeaths'), sum(before, 'liveBirths'));
  const nmr = (ps: MonthPoint[]) => (sum(ps, 'liveBirths') ? (sum(ps, 'neonatalDeaths') / sum(ps, 'liveBirths')) * 1000 : 0);

  // Which calendar months carry the most deaths, across years.
  const byMonth = new Map<string, { d: number; b: number }>();
  for (const p of points) {
    const m = p.month.slice(5);
    const v = byMonth.get(m) ?? { d: 0, b: 0 };
    v.d += p.neonatalDeaths;
    v.b += p.liveBirths;
    byMonth.set(m, v);
  }
  const winter = ['12', '01', '02'].map((m) => byMonth.get(m)).filter(Boolean) as { d: number; b: number }[];
  const rest = [...byMonth.entries()].filter(([m]) => !['12', '01', '02'].includes(m)).map(([, v]) => v);
  const rate = (vs: { d: number; b: number }[]) => {
    const b = vs.reduce((s, v) => s + v.b, 0);
    return b ? (vs.reduce((s, v) => s + v.d, 0) / b) * 1000 : 0;
  };
  const winterRate = rate(winter);
  const otherRate = rate(rest);
  const winterPeak = winter.length > 0 && otherRate > 0 && winterRate > 1.25 * otherRate;

  const direction = rr.clearlyHigher ? 'rose' : rr.ciHigh !== null && rr.ciHigh < 1 ? 'fell' : 'did not change clearly';
  return {
    what: `Newborn deaths per 1,000 live births, month by month. In the last ${half} months the rate was ${fmt(nmr(recent))}, `
      + `against ${fmt(nmr(before))} in the ${half} months before: it ${direction}.`
      + (winterPeak ? ` Winter months (Dec–Feb) average ${fmt(winterRate)}, against ${fmt(otherRate)} in other months.` : ''),
    why: direction === 'rose'
      ? 'A real rise means something has changed: a staff gap, a broken warmer, an outbreak, or a new route for referrals.'
      : winterPeak
        ? 'A regular winter peak is predictable, so it is preventable: deaths from cold rise when homes, rooms and transport are cold.'
        : 'Month-to-month ups and downs are expected with small numbers; look at the longer direction.',
    action: direction === 'rose'
      ? 'Review every death of the recent months at the death review meeting and look for a shared reason.'
      : winterPeak
        ? 'Make a winter plan before December: warm chain campaigns, KMC, room warmers and heated ambulances.'
        : 'Keep watching; review any month that rises well above the usual range.',
    who: winterPeak ? 'District officers (plan and supplies); ASHAs (home warmth).' : 'District officers and facility in-charges.',
    basis: `Based on ${points.length} months, ${fmtInt(sum(points, 'liveBirths'))} live births and ${fmtInt(sum(points, 'neonatalDeaths'))} newborn deaths.`,
    caution: smallNumbers(rr.reliability),
  };
};

export const causesInsight = (causes: CauseCount[]): Insight | null => {
  const total = causes.reduce((s, c) => s + c.deaths, 0);
  if (!total) return null;
  const [top, second, third] = causes;
  const info = CAUSE_INFO[top.cause];
  const unknown = causes.find((c) => c.cause === 'unknown');
  const next = [second, third].filter(Boolean).map((c) => `${lowerFirst(CAUSE_INFO[c.cause].label)} (${fmt(c.share.value, 0)}%)`);
  return {
    headline: `Top cause: ${info.label} (${fmt(top.share.value, 0)}% of deaths)`,
    what: `The main cause recorded for each newborn death. ${info.label} is the most common (${fmt(top.share.value, 0)}% of deaths)`
      + (next.length ? `, followed by ${next.join(' and ')}.` : '.'),
    why: 'Most of these causes are preventable with known, low-cost care. Knowing which leads tells you where to start.',
    action: info.action,
    who: joinActors(info.actors) + '.',
    basis: `Based on ${fmtInt(total)} newborn deaths with a recorded main cause.`,
    caution: unknown && (unknown.share.value ?? 0) > 15
      ? `${fmt(unknown.share.value, 0)}% of deaths have no known cause. Complete death reviews so the picture is accurate.`
      : smallNumbers(top.share.reliability),
  };
};

export const zonesInsight = (rows: AreaRate[], drivers: AreaDriver[], levelLabel: string): Insight | null => {
  const top = rows[0];
  if (!top) return null;
  const reasons = drivers.map((d) => `${lowerFirst(d.factor.label)} (${fmt(d.inside, 0)}% here vs ${fmt(d.outside, 0)}% elsewhere)`);
  const lead = drivers[0]?.factor;
  return {
    what: `${levelLabel}s ranked by newborn death rate. ${top.area.name} is highest: ${fmt(top.rates.nmr.value)} per 1,000 `
      + `(${top.rates.neonatalDeaths} deaths among ${fmtInt(top.rates.liveBirths)} live births), `
      + `${times(top.vsRest.relativeRisk)} the rate everywhere else.`
      + (reasons.length ? ` Babies here more often had: ${reasons.join('; ')}.` : ''),
    why: top.vsRest.clearlyHigher
      ? 'The difference is larger than chance alone would explain, so the area needs a closer look.'
      : 'The difference could still be chance; watch whether it persists.',
    action: lead ? `${lead.action} Start in ${top.area.name}.` : `Review recent deaths in ${top.area.name} to find the shared reason.`,
    who: lead ? `${joinActors(lead.actors)}.` : 'District officers.',
    basis: `Based on ${rows.length} ${levelLabel.toLowerCase()}s and ${fmtInt(rows.reduce((s, r) => s + r.rates.liveBirths, 0))} live births.`,
    caution: smallNumbers(top.rates.nmr.reliability),
  };
};

export const gapsInsight = (rows: FactorAnalysis[], factorsChecked: number, outcomeLabel: string): Insight | null => {
  const top = rows[0];
  if (!top) return null;
  const totalEvents = top.exposed.events + top.unexposed.events;
  return {
    headline: `Most deaths linked: ${top.factor.label} (${times(top.relativeRisk)} the risk)`,
    what: `All ${factorsChecked} risk factors were checked against ${lowerFirst(outcomeLabel)}; these are linked with the most cases. `
      + `${top.factor.label}: ${times(top.relativeRisk)} the risk (${fmt((top.exposed.risk ?? 0) * 1000)} vs ${fmt((top.unexposed.risk ?? 0) * 1000)} per 1,000), `
      + `present in ${fmt((top.prevalence ?? 0) * 100, 0)}% of the babies assessed.`,
    why: `If the link were fully causal, removing this factor could prevent about ${fmt(top.preventableEvents, 0)} of the ${fmtInt(totalEvents)} cases `
      + `among the ${fmtInt(top.exposed.n + top.unexposed.n)} babies assessed. `
      + 'The list shows where the most lives could be saved, not only which factors are most dangerous.',
    action: top.factor.action,
    who: `${joinActors(top.factor.actors)}.`,
    basis: `Based on ${fmtInt(top.exposed.n + top.unexposed.n)} babies with this factor recorded.`,
    caution: 'These are links, not proven causes. Factors often come together (small babies are also often preterm), '
      + 'so the estimates overlap and should not be added up.',
  };
};

// ------------------------------------------------------------------ hospital (NeoLink admission) notes

export const hospitalRatesInsight = (r: HospitalRates, period: string, hospitals: number): Insight => {
  const rateText = `${fmt(r.deathRate.value)}%`;
  const early = r.earlyDeathShare.value ?? 0;
  const outbornHigher = r.outborn.value !== null && r.inborn.value !== null && r.outborn.value > 1.5 * r.inborn.value;
  return {
    headline: `${fmt(r.deathRate.value)}% of admitted babies died in the unit` + (early >= 30 ? `; ${fmt(early, 0)}% of these deaths came within a day of admission` : ''),
    what: `Of ${fmtInt(r.admissions)} babies whose stay has ended, ${fmtInt(r.deaths)} died in the unit (${rateText}). `
      + `${fmt(early, 0)}% of these deaths happened within 24 hours of admission.`
      + (r.inborn.denominator && r.outborn.denominator
        ? ` Babies born elsewhere died ${fmt(r.outborn.value)}% of the time, against ${fmt(r.inborn.value)}% for babies born here.`
        : '')
      + (r.stillAdmitted ? ` ${fmtInt(r.stillAdmitted)} babies are still admitted and are not counted yet.` : ''),
    why: early >= 30
      ? 'Many deaths within a day of admission usually mean babies arrive too late or too sick: the problem often starts before the unit.'
      : outbornHigher
        ? 'The gap between babies born elsewhere and babies born here points to problems before arrival: delivery, warmth and transport.'
        : 'This is the unit\'s overall death rate; the tables below show where the deaths concentrate.',
    action: early >= 30 || outbornHigher
      ? 'Work with referring facilities: stabilise before transfer (warmth, sugar, oxygen), phone ahead, use 102/108 ambulances.'
      : 'Review every death at the monthly death review and act on the most common cause below.',
    who: early >= 30 || outbornHigher ? 'Facility in-charges and district officers.' : 'Facility in-charges and medical officers.',
    basis: `Based on ${fmtInt(r.admissions)} finished stays${hospitals > 1 ? ` in ${hospitals} hospitals` : ''}, ${period}.`,
    caution: smallNumbers(r.deathRate.reliability),
  };
};

export const weightBandInsight = (rows: BandRow<WeightBand>[]): Insight | null => {
  const known = rows.filter((r) => r.band !== 'not recorded');
  if (!known.length) return null;
  const worst = [...known].filter((r) => r.deathRate.reliability !== 'insufficient')
    .sort((a, b) => (b.deathRate.value ?? 0) - (a.deathRate.value ?? 0))[0] ?? known[0];
  const missing = rows.find((r) => r.band === 'not recorded');
  const total = rows.reduce((s, r) => s + r.admissions, 0);
  return {
    headline: `Highest death rate: babies ${WEIGHT_BAND_LABEL[worst.band].toLowerCase()} (${fmt(worst.deathRate.value)}%)`,
    what: `Deaths in each birth-weight group. The highest death rate is in babies ${WEIGHT_BAND_LABEL[worst.band].toLowerCase()} `
      + `(${fmt(worst.deathRate.value)}%, ${worst.deaths} of ${worst.admissions}).`,
    why: 'Smaller babies are expected to die more often; comparing each group over time (and with other units) shows whether care for small babies is improving.',
    action: 'For small babies: kangaroo mother care, warmth, early breast milk, CPAP and infection control. For heavier babies who die, look for asphyxia and infection.',
    who: 'Facility in-charges and medical officers.',
    basis: `Based on ${fmtInt(total)} finished stays.`,
    caution: missing && missing.admissions / total > 0.15
      ? `Birth weight is missing for ${fmt((missing.admissions / total) * 100, 0)}% of babies. Record it for every admission.`
      : smallNumbers(worst.deathRate.reliability),
  };
};

export const unitTrendInsight = (months: UnitMonth[]): Insight | null => {
  if (months.length < 2) return null;
  const half = Math.min(6, Math.floor(months.length / 2));
  const recent = months.slice(-half);
  const before = months.slice(-2 * half, -half);
  const sum = (ms: UnitMonth[], k: 'admissions' | 'deaths') => ms.reduce((s, m) => s + m[k], 0);
  const rr = relativeRisk(sum(recent, 'deaths'), sum(recent, 'admissions'), sum(before, 'deaths'), sum(before, 'admissions'));
  const pct = (ms: UnitMonth[]) => (sum(ms, 'admissions') ? (sum(ms, 'deaths') / sum(ms, 'admissions')) * 100 : 0);
  const direction = rr.clearlyHigher ? 'rose' : rr.ciHigh !== null && rr.ciHigh < 1 ? 'fell' : 'did not change clearly';
  return {
    headline: `Last ${half} months: ${fmt(pct(recent))}% vs ${fmt(pct(before))}% before (${direction === 'did not change clearly' ? 'no clear change' : direction})`,
    what: `Deaths per 100 finished stays by month of admission. Last ${half} months: ${fmt(pct(recent))}%, `
      + `against ${fmt(pct(before))}% in the ${half} months before: it ${direction}.`,
    why: direction === 'rose'
      ? 'A real rise means something changed: staffing, equipment, an infection outbreak, or sicker referrals.'
      : 'Month-to-month changes are expected with small numbers; watch the direction over several months.',
    action: direction === 'rose'
      ? 'Review the recent deaths together and check infection control and equipment.'
      : 'Keep reviewing every death; look closer at any month well above the usual level.',
    who: 'Facility in-charges.',
    basis: `Based on ${months.length} months and ${fmtInt(sum(months, 'admissions'))} finished stays.`,
    caution: smallNumbers(rr.reliability),
  };
};

export const hospitalsInsight = (rows: FacilityRate[]): Insight | null => {
  const usable = rows.filter((r) => r.deathRate.reliability !== 'insufficient');
  if (rows.length < 2 || !usable.length) return null;
  const top = usable[0];
  return {
    headline: `Highest: ${top.facility.name} at ${fmt(top.deathRate.value)}%`,
    what: `Death rate in each hospital's newborn unit. ${top.facility.name} is highest at ${fmt(top.deathRate.value)}% `
      + `(${top.deaths} of ${top.admissions}).`,
    why: 'Differences can come from the quality of care, but also from which babies a hospital receives: referral centres take sicker babies.',
    action: 'Before judging, compare babies of the same weight and inborn/outborn status. Visit the highest unit and review its deaths with its staff.',
    who: 'District officers and facility in-charges.',
    basis: `Based on ${rows.length} hospitals and ${fmtInt(rows.reduce((s, r) => s + r.admissions, 0))} finished stays.`,
    caution: 'Not yet adjusted for how sick each hospital\'s babies were (case mix). That comes with the facility section.',
  };
};

export const completenessInsight = (rows: FactorCompleteness[]): Insight | null => {
  if (!rows.length) return null;
  const usable = rows.filter((r) => (r.recorded.value ?? 0) >= 50);
  const sparse = rows.filter((r) => (r.recorded.value ?? 0) > 0 && (r.recorded.value ?? 0) < 50);
  const never = rows.filter((r) => !r.recorded.value);
  return {
    headline: `${usable.length} of ${rows.length} risk factors are recorded well enough to analyse`,
    what: `Of ${rows.length} risk factors, ${usable.length} are recorded for at least half of the babies, `
      + `${sparse.length} only for some, and ${never.length} are not recorded in NeoLink admissions at all.`,
    why: 'A factor can only be analysed when it is recorded. Missing maternal history hides the causes that start before birth.',
    action: 'Fill the maternal history section (age, ANC visits, steroids, illnesses) and birth weight and gestation for every admission.',
    who: 'Medical officers and data operators in each unit.',
    basis: `Based on all finished stays in the selection.`,
    caution: never.length
      ? 'Factors about villages, travel and the three delays need field data entry (step 9); hospital records do not hold them.'
      : undefined,
  };
};

// ------------------------------------------------------------------ map and area profiles

export const districtMapInsight = (rows: DistrictRow[]): Insight | null => {
  const known = rows.filter((r) => r.districtId !== 'district:other' && r.rates.deathRate.reliability !== 'insufficient');
  const total = rows.reduce((s, r) => s + r.rates.admissions, 0);
  if (!known.length) return null;
  const top = known[0];
  const clear = known.filter((r) => r.vsRest.clearlyHigher);
  return {
    headline: clear.length
      ? `${clear.map((r) => r.name).slice(0, 3).join(', ')}: clearly more deaths than elsewhere`
      : `Highest: ${top.name} at ${fmt(top.rates.deathRate.value)}% (not clearly above the rest)`,
    what: `Babies' home districts, coloured by deaths per 100 finished stays. ${top.name} is highest at ${fmt(top.rates.deathRate.value)}% `
      + `(${top.rates.deaths} of ${top.rates.admissions}), ${times(top.vsRest.relativeRisk)} the rate for babies from elsewhere.`,
    why: 'Where babies come from shapes their risk: distance, transport and care before arrival differ by district.',
    action: clear.length
      ? `Look at how babies from ${clear[0].name} reach the unit: referral delays, transport and warmth on the way. Open its profile below.`
      : 'Keep watching; a district needs about 30 finished stays before its rate means much.',
    who: 'District officers and facility in-charges.',
    basis: `Based on ${fmtInt(total)} finished stays from ${rows.length} home districts.`,
    caution: known.length < rows.length ? 'Districts with too few babies are shown grey.' : undefined,
  };
};

export const districtProfileInsight = (row: DistrictRow, drivers: AreaDriver[]): Insight => {
  const reasons = drivers.map((d) => `${lowerFirst(d.factor.label)} (${fmt(d.inside, 0)}% vs ${fmt(d.outside, 0)}% elsewhere)`);
  const lead = drivers[0]?.factor;
  return {
    headline: row.vsRest.clearlyHigher
      ? `Babies from ${row.name} die more often: ${times(row.vsRest.relativeRisk)} the rate elsewhere`
      : `${row.name}: ${fmt(row.rates.deathRate.value)}% died, not clearly different from elsewhere`,
    what: `${row.rates.deaths} of ${row.rates.admissions} babies from ${row.name} died in the unit (${fmt(row.rates.deathRate.value)}%).`
      + (reasons.length ? ` More common here than elsewhere: ${reasons.join('; ')}.` : ''),
    why: 'Factors that are more common in one district point to what to fix there first.',
    action: lead ? lead.action : 'Review deaths of babies from this district together to find a shared reason.',
    who: lead ? `${joinActors(lead.actors)}.` : 'District officers.',
    basis: `Based on ${row.rates.admissions} finished stays of babies from ${row.name}.`,
    caution: smallNumbers(row.rates.deathRate.reliability),
  };
};

// ------------------------------------------------------------------ causes and risk factors (step 3)

const DIMENSION_ACTION: Record<CauseDimension, (col: string) => { action: string; actors: Actor[] }> = {
  age: (col) => col === 'First day'
    ? { action: 'Strengthen care around birth: resuscitation, warmth and early breastfeeding, and early transfer of sick babies.', actors: ['Medical officer', 'Facility in-charge'] }
    : { action: 'Prevent later deaths: infection control, feeding support, KMC and follow-up after discharge.', actors: ['Facility in-charge', 'ASHA'] },
  afterArrival: (col) => col === 'Within 24 h'
    ? { action: 'Babies arrive very sick: stabilise before transfer (warmth, sugar, oxygen), phone ahead, and triage at the door.', actors: ['Facility in-charge', 'District officer'] }
    : { action: 'Deaths later in the stay point to care inside the unit: infection control, nursing ratios and equipment.', actors: ['Facility in-charge'] },
  weight: () => ({ action: 'Care for small babies: kangaroo mother care, warmth, breast milk, CPAP and infection control.', actors: ['Facility in-charge', 'Medical officer'] }),
  origin: (col) => col === 'Born elsewhere'
    ? { action: 'Improve care before and during referral: delivery at facilities with a newborn unit, warm transport, early referral.', actors: ['District officer', 'Facility in-charge'] }
    : { action: 'Review labour-room and newborn care for babies born here.', actors: ['Medical officer', 'Facility in-charge'] },
  season: (col) => col.startsWith('Winter')
    ? { action: 'Winter plan: room warmers, KMC, warm transport and warmth advice for families.', actors: ['District officer', 'ASHA'] }
    : { action: 'Plan staffing and supplies for the busiest season.', actors: ['District officer', 'Facility in-charge'] },
};

export const causeMatrixInsight = (m: CauseMatrix, dim: CauseDimension): Insight | null => {
  if (!m.total) return null;
  const cols = m.columns.filter((c) => c !== 'Not recorded');
  const idx = cols.map((c) => m.columns.indexOf(c));
  const best = idx.reduce((b, i) => (m.columnTotals[i] > m.columnTotals[b] ? i : b), idx[0]);
  const col = m.columns[best];
  const topRow = [...m.rows].sort((a, b) => b.counts[best] - a.counts[best])[0];
  const share = (m.columnTotals[best] / m.total) * 100;
  const { action, actors } = DIMENSION_ACTION[dim](col);
  const notRecorded = m.columns.includes('Not recorded') ? m.columnTotals[m.columns.indexOf('Not recorded')] : 0;
  return {
    headline: `Most deaths: ${lowerFirst(col)} (${fmt(share, 0)}%), mostly ${CAUSE_INFO[topRow.cause].label.toLowerCase()}`,
    what: `${m.columnTotals[best]} of ${m.total} deaths fall in "${col}"; the commonest cause there is ${CAUSE_INFO[topRow.cause].label.toLowerCase()} (${topRow.counts[best]}).`,
    why: 'Where deaths bunch together shows which stage of care to strengthen first.',
    action,
    who: `${joinActors(actors)}.`,
    basis: `Based on ${m.total} deaths in the unit.`,
    caution: notRecorded / m.total > 0.15
      ? `${notRecorded} deaths are missing this detail; filling it in sharpens the picture.`
      : m.total < 30 ? 'Small numbers: one or two deaths more or less would change these figures noticeably.' : undefined,
  };
};

export const behindCauseInsight = (cause: CauseOfDeath, rows: FactorAnalysis[], deaths: number): Insight => {
  const top = rows[0];
  const info = CAUSE_INFO[cause];
  return {
    headline: top
      ? `${info.label}: most linked with ${lowerFirst(top.factor.label)} (${times(top.relativeRisk)} the risk)`
      : `${info.label}: no factor stands out yet`,
    what: top
      ? `Among babies whose death was from ${info.label.toLowerCase()}, these factors were much more common than among other babies. Strongest: ${top.factor.label} (${times(top.relativeRisk)}).`
      : `With ${deaths} deaths from this cause, no recorded factor is clearly more common yet.`,
    why: 'Knowing what lies behind a cause shows which prevention will cut that cause.',
    action: top ? `${info.action} ${top.factor.action}` : info.action,
    who: `${joinActors(top ? [...info.actors, ...top.factor.actors] : info.actors)}.`,
    basis: `Based on ${deaths} deaths from this cause.`,
    caution: deaths < 20 ? 'Small numbers: one or two deaths more or less would change these figures noticeably.' : undefined,
  };
};

export const riskExplorerInsight = (rows: FactorAnalysis[], outcomeLabel: string, analysable: number): Insight | null => {
  const linked = rows.filter((r) => r.clearlyHigher);
  const top = [...linked].sort((a, b) => (b.relativeRisk ?? 0) - (a.relativeRisk ?? 0))[0];
  if (!analysable) return null;
  return {
    headline: top
      ? `${linked.length} of ${analysable} factors clearly raise the risk; strongest: ${lowerFirst(top.factor.label)} (${times(top.relativeRisk)})`
      : `None of ${analysable} recorded factors clearly raises the risk yet`,
    what: `Each factor compared: ${lowerFirst(outcomeLabel)} among babies with it vs without it. Red dots: the whole 95% range is above 1 (clearly higher).`,
    why: 'Factors that clearly raise the risk, and are common, are where prevention saves the most babies.',
    action: top ? top.factor.action : 'Record more details (maternal history, birth weight, gestation) so links can be found.',
    who: top ? `${joinActors(top.factor.actors)}.` : 'Medical officers and data operators.',
    basis: `Based on ${analysable} factors with enough records.`,
    caution: 'Links, not proven causes. Factors often come together, so one can look risky because of another.',
  };
};

export const combinationsInsight = (combos: CombinationResult[]): Insight | null => {
  const top = combos[0];
  if (!top) return null;
  return {
    headline: `${top.a.label} + ${lowerFirst(top.b.label)}: ${times(top.relativeRiskBoth)} the risk together`,
    what: `Babies with both ${lowerFirst(top.a.label)} and ${lowerFirst(top.b.label)} had ${times(top.relativeRiskBoth)} the risk of babies with neither, more than the two risks added up `
      + `(${times(top.relativeRiskAOnly)} and ${times(top.relativeRiskBOnly)} alone).`,
    why: 'Some risks multiply. Babies with both need the most attention.',
    action: `Flag babies with both at admission for senior review. ${top.a.action}`,
    who: `${joinActors([...top.a.actors, ...top.b.actors])}.`,
    basis: `Based on ${top.both.n} babies with both factors and ${top.neither.n} with neither.`,
    caution: top.reliability !== 'ok' ? 'Small numbers: one or two deaths more or less would change these figures noticeably.' : undefined,
  };
};

// ------------------------------------------------------------------ any-factor explorer and anemia (step 4)

export const factorExplorerInsight = (
  factor: { label: string; action: string; actors: Actor[] },
  prevalence: number | null,
  links: FactorAnalysis[],
  assessed: number,
): Insight | null => {
  if (!assessed) return null;
  const clear = links.filter((l) => l.clearlyHigher);
  const strongest = [...clear].sort((a, b) => (b.relativeRisk ?? 0) - (a.relativeRisk ?? 0))[0];
  return {
    headline: strongest
      ? `${factor.label}: ${fmt(prevalence, 0)}% of babies; linked with ${lowerFirst(strongest.outcome.label)} (${times(strongest.relativeRisk)})`
      : `${factor.label}: ${fmt(prevalence, 0)}% of babies; no clear link yet`,
    what: `Recorded for ${fmtInt(assessed)} babies. ${clear.length
      ? clear.map((l) => `${l.outcome.label}: ${times(l.relativeRisk)} the risk`).join('; ') + '.'
      : 'None of the outcomes is clearly more common with this factor so far.'}`,
    why: 'A factor that is common and linked with bad outcomes is where prevention helps most.',
    action: factor.action,
    who: `${joinActors(factor.actors)}.`,
    basis: `Based on ${fmtInt(assessed)} babies with this factor recorded.`,
    caution: assessed < 100 ? 'Small numbers: one or two babies more or less would change these figures noticeably.' : undefined,
  };
};

// ------------------------------------------------------------------ referral and arrival (step 5)

const totalOf = (rows: GroupRow[]) => rows.reduce((s, r) => s + r.babies, 0);

export const arrivalInsight = (rows: GroupRow[], danger: GroupRow | null): Insight | null => {
  const n = totalOf(rows);
  if (!n || !danger) return null;
  const early = rows.filter((r) => r.label === '< 24 h');
  const earlyShare = early.reduce((s, r) => s + r.babies, 0) / n;
  return {
    headline: `Danger point: babies arriving at ${danger.label} old die most (${fmt(danger.deathRate.value)}%)`,
    what: `Babies born elsewhere, by age when they reached the unit. ${fmt(earlyShare * 100, 0)}% arrived within their first day. `
      + `The highest death rate is at ${danger.label} (${danger.deaths} of ${danger.babies}).`,
    why: 'Babies who arrive late are often cold, low on sugar or already infected; how fast sick newborns reach the unit matters.',
    action: 'Refer sick newborns early, keep them warm and fed on the way, and phone ahead so the unit is ready.',
    who: 'Medical officers at referring facilities, district officers (ambulances) and facility in-charges.',
    basis: `Based on ${n} babies born elsewhere with age on arrival recorded.`,
    caution: danger.deathRate.reliability !== 'ok' ? 'Small numbers: one or two babies more or less would change these figures noticeably.' : undefined,
  };
};

export const sourcesInsight = (rows: GroupRow[]): Insight | null => {
  const named = rows.filter((r) => r.key !== 'not-recorded');
  const clear = named.filter((r) => r.babies >= 10 && r.vsRest?.clearlyHigher);
  const busiest = named[0];
  const missing = rows.find((r) => r.key === 'not-recorded');
  const n = totalOf(rows);
  if (!n) return null;
  return {
    headline: clear.length
      ? `Babies from ${clear[0].label} die more often: ${fmt(clear[0].deathRate.value)}% (${times(clear[0].vsRest?.relativeRisk ?? null)} others)`
      : busiest ? `Most babies come from ${busiest.label} (${busiest.babies}); no sender stands out yet` : 'The sending facility is rarely recorded',
    what: `${named.length} facilities sent babies. ${busiest ? `${busiest.label} sent the most (${busiest.babies}, ${fmt(busiest.deathRate.value)}% died).` : ''}`,
    why: 'A sender whose babies die more often may need help with newborn care, stabilising before transfer, or earlier referral.',
    action: clear.length
      ? `Visit ${clear[0].label}: review its referred babies who died, train staff in stabilisation (warmth, sugar, oxygen) and early referral.`
      : 'Keep recording "Referred from" for every outborn baby so senders can be compared.',
    who: 'District officers and facility in-charges.',
    basis: `Based on ${n} babies born elsewhere.`,
    caution: missing && missing.babies / n > 0.2 ? `The sending facility is missing for ${fmt((missing.babies / n) * 100, 0)}% of these babies.` : undefined,
  };
};

export const transportInsight = (rows: GroupRow[]): Insight | null => {
  const amb = rows.find((r) => r.key === 'ambulance');
  const own = rows.find((r) => r.key === 'own');
  if (!amb && !own) return null;
  const n = totalOf(rows);
  const worse = amb && own && (own.deathRate.value ?? 0) > (amb.deathRate.value ?? 0) ? 'own' : 'ambulance';
  return {
    headline: amb && own
      ? `Died: ${fmt(amb.deathRate.value)}% after ambulance vs ${fmt(own.deathRate.value)}% after self-arranged transport`
      : `${fmt(((amb ?? own)!.babies / n) * 100, 0)}% came by ${amb ? 'government ambulance' : 'self-arranged transport'}`,
    what: 'Babies born elsewhere, by how they travelled to the unit.',
    why: worse === 'own'
      ? 'Families arranging their own transport often travel without warmth, oxygen or a health worker.'
      : 'Ambulances often carry the sickest babies, so a higher rate does not by itself mean ambulances are worse.',
    action: 'Promote 102/108 for every sick newborn; equip ambulances for newborns (warmth, oxygen) and phone ahead.',
    who: 'District officers and ASHAs.',
    basis: `Based on ${n} babies born elsewhere.`,
    caution: 'Sicker babies are more likely to get an ambulance, so compare with care.',
  };
};

export const outgoingInsight = (o: OutgoingSummary): Insight | null => {
  if (!o.referredOut.denominator) return null;
  const top = o.destinations[0];
  return {
    headline: `${fmt(o.referredOut.value, 0)}% of babies were referred on${top ? `, most to ${top.name}` : ''}`,
    what: `${o.referredOut.events} of ${o.referredOut.denominator} finished stays ended in referral to another facility.`,
    why: 'Referring on is right when the unit cannot provide the care, but every transfer carries risk for a sick baby.',
    action: o.reasons[0]
      ? `The commonest reason is "${o.reasons[0].reason}". Check whether that care could be provided here (equipment, staff, training).`
      : 'Record the reason for every referral so avoidable referrals can be found.',
    who: 'Facility in-charges and district officers.',
    basis: `Based on ${o.referredOut.denominator} finished stays.`,
  };
};

// ------------------------------------------------------------------ facilities (step 6)

export const performanceInsight = (rows: PerformanceRow[], what: 'hospital' | 'unit'): Insight | null => {
  if (!rows.length) return null;
  const higher = rows.filter((r) => r.verdict === 'higher');
  const lower = rows.filter((r) => r.verdict === 'lower');
  const noun = what === 'hospital' ? 'hospital' : 'unit';
  const top = higher[0];
  return {
    headline: top
      ? `${top.label}: ${fmt(top.ratio, 1)}× the deaths expected for its babies`
      : `Every ${noun} is within the range expected for its babies`,
    what: `Deaths compared with what each ${noun}'s babies would be expected to have, given their birth weight, gestation, `
      + `whether born elsewhere and age on arrival. ${higher.length} above expected, ${lower.length} below, the rest as expected.`,
    why: 'This is a fairer comparison than raw death rates: a referral centre takes sicker babies and should not look worse just for that.',
    action: top
      ? `Review deaths at ${top.label} together with its staff: infection control, nursing per baby, equipment, and time to first treatment.`
      : `Keep comparing every quarter; learn from ${lower[0]?.label ?? `the best ${noun}`} where deaths are below expected.`,
    who: what === 'hospital' ? 'District officers and facility in-charges.' : 'Facility in-charges.',
    basis: `Based on ${fmtInt(rows.reduce((s, r) => s + r.babies, 0))} finished stays in ${rows.length} ${noun}s.`,
    caution: 'The expected deaths only account for what NeoLink records. Other differences (how sick on arrival, illnesses) are not yet included.',
  };
};

export const crowdingInsight = (c: CrowdingResult, name: string): Insight => {
  const pct = (c.daysOver / Math.max(1, c.days.length)) * 100;
  const worse = c.vsCrowded?.clearlyHigher;
  return {
    headline: c.daysOver
      ? `${name}: over its ${c.beds} newborn beds on ${fmt(pct, 0)}% of days (peak ${c.peak} babies)`
      : `${name}: never over its ${c.beds} newborn beds`,
    what: `Babies in the unit each day compared with the beds set up in NeoLink.`
      + (c.vsCrowded ? ` Babies admitted on crowded days died ${times(c.vsCrowded.relativeRisk)} as often as on other days.` : ''),
    why: 'Crowding stretches nurses and equipment and spreads infection.',
    action: worse
      ? 'Add step-down or KMC beds, move stable babies on sooner, and ask for more nurses on crowded days.'
      : c.daysOver ? 'Plan step-down or KMC beds for busy weeks; keep the bed count in NeoLink up to date.' : 'Keep the bed count in NeoLink up to date.',
    who: 'Facility in-charges and district officers.',
    basis: `Based on ${c.days.length} days.`,
    caution: c.vsCrowded && c.vsCrowded.reliability !== 'ok' ? 'Small numbers: one or two deaths more or less would change these figures noticeably.' : undefined,
  };
};
