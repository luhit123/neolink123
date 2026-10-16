/**
 * Alerts: signals that something may have changed and needs a look now.
 *
 *  - Unusual month: a month's death rate above the control limits for the
 *    unit (p-chart: 3 standard errors = alarm, 2 = warning).
 *  - Cluster: 3 or more deaths from the same cause within 7 days (for sepsis,
 *    a possible infection outbreak), or 3 or more deaths within 24 h of
 *    arrival within 7 days.
 *
 * Alerts are prompts to review, not conclusions.
 */
import type { AnalysisCase, CauseOfDeath } from './types';
import { monthlyUnitTrend } from './hospitalMetrics';

export type AlertLevel = 'red' | 'amber';

export interface Alert {
  id: string;
  level: AlertLevel;
  kind: 'month' | 'cluster' | 'early-deaths';
  title: string;
  detail: string;
  action: string;
  who: string;
  /** ISO date the alert is about (end of the window). */
  at: string;
}

export interface ControlPoint {
  month: string;
  rate: number;
  admissions: number;
  deaths: number;
  centre: number;
  upper2: number;
  upper3: number;
  flag: AlertLevel | null;
}

/** Monthly death rate (per 100 finished stays) with control limits from all months together. */
export const controlChart = (cases: AnalysisCase[]): ControlPoint[] => {
  const months = monthlyUnitTrend(cases);
  const n = months.reduce((s, m) => s + m.admissions, 0);
  const d = months.reduce((s, m) => s + m.deaths, 0);
  if (!n) return [];
  const p = d / n;
  return months.map((m) => {
    const se = m.admissions ? Math.sqrt((p * (1 - p)) / m.admissions) : 0;
    const rate = m.admissions ? m.deaths / m.admissions : 0;
    const upper2 = Math.min(1, p + 2 * se);
    const upper3 = Math.min(1, p + 3 * se);
    // Very small months can swing wildly; need at least 2 deaths to flag.
    const flag: AlertLevel | null = m.deaths >= 2 && rate > upper3 ? 'red' : m.deaths >= 2 && rate > upper2 ? 'amber' : null;
    return {
      month: m.month, rate: rate * 100, admissions: m.admissions, deaths: m.deaths,
      centre: p * 100, upper2: upper2 * 100, upper3: upper3 * 100, flag,
    };
  });
};

const CAUSE_WORDS: Partial<Record<CauseOfDeath, string>> = {
  sepsis: 'sepsis', pneumonia: 'pneumonia', 'birth-asphyxia': 'birth asphyxia', prematurity: 'prematurity',
  hypothermia: 'hypothermia', 'congenital-anomaly': 'birth defects', 'neonatal-jaundice': 'jaundice', diarrhoea: 'diarrhoea',
};

const DAY = 86400_000;

/** Windows of `windowDays` holding at least `min` events; overlapping windows are merged. */
const clusters = (times: number[], windowDays: number, min: number): Array<{ from: number; to: number; n: number }> => {
  const t = [...times].sort((a, b) => a - b);
  const out: Array<{ from: number; to: number; n: number }> = [];
  let i = 0;
  for (let j = 0; j < t.length; j++) {
    while (t[j] - t[i] > windowDays * DAY) i++;
    if (j - i + 1 >= min) {
      const last = out[out.length - 1];
      if (last && t[i] <= last.to) { last.to = t[j]; last.n = Math.max(last.n, j - i + 1); }
      else out.push({ from: t[i], to: t[j], n: j - i + 1 });
    }
  }
  return out;
};

const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

export const buildAlerts = (cases: AnalysisCase[]): Alert[] => {
  const alerts: Alert[] = [];

  for (const pt of controlChart(cases)) {
    if (!pt.flag) continue;
    alerts.push({
      id: `month-${pt.month}`,
      level: pt.flag,
      kind: 'month',
      title: `${monthName(pt.month)}: ${pt.rate.toFixed(0)}% of babies died`,
      detail: `${pt.deaths} of ${pt.admissions} babies admitted that month died, against a usual ${pt.centre.toFixed(0)}%. `
        + (pt.flag === 'red' ? 'Well above the normal range.' : 'Above the normal range.'),
      action: 'Review that month\'s deaths together: staffing, equipment, infection control, sicker referrals.',
      who: 'Facility in-charge',
      at: `${pt.month}-28`,
    });
  }

  const deaths = cases.filter((c) => c.unitStay?.outcome === 'died' && c.death?.diedAt);
  const byCause = new Map<CauseOfDeath, number[]>();
  for (const c of deaths) {
    const cause = c.death!.mainCause;
    if (!CAUSE_WORDS[cause]) continue;
    const t = Date.parse(c.death!.diedAt);
    if (Number.isFinite(t)) byCause.set(cause, [...(byCause.get(cause) ?? []), t]);
  }
  for (const [cause, times] of byCause) {
    for (const cl of clusters(times, 7, 3)) {
      const infection = cause === 'sepsis' || cause === 'pneumonia' || cause === 'diarrhoea';
      alerts.push({
        id: `cluster-${cause}-${cl.from}`,
        level: infection ? 'red' : 'amber',
        kind: 'cluster',
        title: `${cl.n} deaths from ${CAUSE_WORDS[cause]} within a week`,
        detail: `Between ${fmtDate(cl.from)} and ${fmtDate(cl.to)}.` + (infection ? ' This can be the start of an infection outbreak in the unit.' : ''),
        action: infection
          ? 'Check for an outbreak now: hand hygiene, shared equipment, IV fluids and feeds; send blood cultures; tell the infection-control lead.'
          : 'Review these deaths together to look for a shared cause.',
        who: infection ? 'Facility in-charge and infection-control lead' : 'Facility in-charge',
        at: new Date(cl.to).toISOString(),
      });
    }
  }

  const early = deaths
    .filter((c) => (Date.parse(c.death!.diedAt) - Date.parse(c.unitStay!.admittedAt)) / 3600_000 < 24)
    .map((c) => Date.parse(c.death!.diedAt))
    .filter(Number.isFinite);
  for (const cl of clusters(early, 7, 3)) {
    alerts.push({
      id: `early-${cl.from}`,
      level: 'amber',
      kind: 'early-deaths',
      title: `${cl.n} babies died within a day of arrival, in one week`,
      detail: `Between ${fmtDate(cl.from)} and ${fmtDate(cl.to)}. Babies may be arriving too sick or too late.`,
      action: 'Check how these babies were referred and transported, and whether they were warm, fed and stabilised on arrival.',
      who: 'Facility in-charge and district officer',
      at: new Date(cl.to).toISOString(),
    });
  }

  return alerts.sort((a, b) => b.at.localeCompare(a.at));
};
