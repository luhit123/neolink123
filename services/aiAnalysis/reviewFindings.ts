/**
 * Death reviews across many deaths: how many could have been prevented, which
 * of the three delays happened, and the avoidable factors named most often at
 * each level of care. Counted from the ticks on each death certificate.
 */
import type { AnalysisCase } from './types';
import type { Insight } from './insights';
import { fmt } from './insights';
import { DELAYS, DelayId, REVIEW_FACTOR_BY_ID, REVIEW_LEVELS, ReviewLevel } from '../background/deathReview';

export interface ReviewSummary {
  deaths: number;
  /** Deaths with any review finding ticked. */
  reviewed: number;
  /** "Preventable" or "possibly preventable". */
  preventable: number;
  /** Reviews that answered the preventable question. */
  judged: number;
  delays: Array<{ id: DelayId; label: string; deaths: number }>;
  /** Most often named first. */
  factors: Array<{ id: string; label: string; level: ReviewLevel; levelLabel: string; deaths: number }>;
}

export const reviewSummary = (cases: AnalysisCase[]): ReviewSummary => {
  const deaths = cases.filter((c) => c.unitStay?.outcome === 'died');
  const reviews = deaths.map((c) => c.death?.review).filter((r): r is NonNullable<typeof r> => !!r);
  const factorCount = new Map<string, number>();
  for (const r of reviews) for (const f of new Set(r.factors)) factorCount.set(f, (factorCount.get(f) ?? 0) + 1);
  const levelLabel = new Map(REVIEW_LEVELS.map((l) => [l.id, l.label]));
  return {
    deaths: deaths.length,
    reviewed: reviews.length,
    preventable: reviews.filter((r) => r.preventable === 'yes' || r.preventable === 'possibly').length,
    judged: reviews.filter((r) => !!r.preventable).length,
    delays: DELAYS.map((d) => ({ id: d.id, label: d.label, deaths: reviews.filter((r) => r.delays.includes(d.id)).length })),
    factors: [...factorCount.entries()]
      .map(([id, n]) => {
        const f = REVIEW_FACTOR_BY_ID[id];
        return f ? { id, label: f.label, level: f.level, levelLabel: levelLabel.get(f.level) ?? f.level, deaths: n } : null;
      })
      .filter((f): f is NonNullable<typeof f> => !!f)
      .sort((a, b) => b.deaths - a.deaths || a.label.localeCompare(b.label)),
  };
};

const LEVEL_ACTION: Record<ReviewLevel, { action: string; who: string }> = {
  family: {
    action: 'teach danger signs at discharge and in ASHA home visits, and follow up families who come late.',
    who: 'ASHAs, ANMs and medical officers.',
  },
  transport: {
    action: 'fix the referral chain: 102/108 for every sick newborn, kept warm, a health worker on board, the unit phoned ahead.',
    who: 'District officers and referring facilities.',
  },
  'birth-place': {
    action: 'train referring facilities in resuscitation and stabilisation (warmth, sugar, oxygen, first antibiotic) and earlier referral.',
    who: 'Medical officers at referring facilities and district officers.',
  },
  unit: {
    action: 'close that gap in this unit (beds and equipment, staff, drugs, infection control or monitoring) and re-check next month.',
    who: 'Facility in-charge.',
  },
};

export const reviewInsight = (s: ReviewSummary): Insight | null => {
  if (!s.deaths) return null;
  if (!s.reviewed) {
    return {
      headline: 'No death has review findings yet',
      what: `${s.deaths} deaths in this selection, none with review findings ticked.`,
      why: 'Without reviews the avoidable gaps behind deaths cannot be counted or fixed.',
      action: 'Tick the review findings on each death certificate: preventable or not, the delays, and the avoidable factors.',
      who: 'Doctors completing death certificates.',
      basis: `Based on ${s.deaths} deaths.`,
    };
  }
  const top = s.factors[0];
  const delay = [...s.delays].sort((a, b) => b.deaths - a.deaths)[0];
  const step = top ? LEVEL_ACTION[top.level] : null;
  const share = s.judged ? (s.preventable / s.judged) * 100 : null;
  return {
    headline: share !== null
      ? `${fmt(share, 0)}% of reviewed deaths could have been prevented${top ? `; most named: ${top.label.toLowerCase()}` : ''}`
      : top ? `Most named avoidable factor: ${top.label.toLowerCase()}` : 'Reviews record no avoidable factor yet',
    what: `${s.reviewed} of ${s.deaths} deaths reviewed. ${delay && delay.deaths ? `${delay.label}: ${delay.deaths} deaths.` : ''}`.trim(),
    why: 'A gap named again and again across deaths is a fixable weakness in the system, not one person’s mistake.',
    action: top && step ? `Start with "${top.label}" (${top.deaths} deaths): ${step.action}` : 'Tick the avoidable factors in each review so the gaps can be ranked.',
    who: step?.who ?? 'Doctors completing death certificates.',
    basis: `Based on ${s.reviewed} reviewed deaths.`,
    caution: s.reviewed < 5
      ? 'Too few reviewed deaths to see a pattern yet.'
      : s.reviewed / s.deaths < 0.5 ? `Only ${fmt((s.reviewed / s.deaths) * 100, 0)}% of deaths have review findings; the rest are missing.` : undefined,
  };
};
