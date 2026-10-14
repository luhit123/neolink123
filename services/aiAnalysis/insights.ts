/**
 * The plain-language note under every chart: what it shows, why it matters,
 * what to do, who should act, and how many cases it is based on.
 *
 * Notes are written from the numbers by fixed rules, so the same data always
 * gives the same note and every sentence can be traced to a figure. Findings are
 * described as links ("linked with", "more common among"), never as proven causes.
 */
import type { CauseOfDeath } from './types';
import type { CoreRates, MonthPoint, CauseCount } from './metrics';
import type { FactorAnalysis } from './riskAnalysis';
import type { AreaRate, AreaDriver } from './areas';
import type { Actor } from './riskFactors';
import { relativeRisk, Reliability } from './stats';
import { RATE_TARGETS } from './targets';

export interface Insight {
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
