/**
 * The numbers the AI may use to write the unit brief. Totals and rates only:
 * no names, record numbers or patient-level rows ever leave the device.
 * Every number the AI writes is checked against these (aiNarrative).
 */
import type { SummaryFacts } from '../aiAnalysis/aiNarrative';
import { CAUSE_INFO } from '../aiAnalysis/insights';
import type { CaseMixResult } from './caseMix';
import type { PerformanceReport, Status } from './unitPerformance';

const STATUS_TEXT: Record<Status, string> = {
  good: 'on target', watch: 'close to target', act: 'off target', none: 'too few babies to judge',
};

const r1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

export const unitSummaryFacts = (
  report: PerformanceReport,
  caseMix: CaseMixResult | null,
  unitName: string,
  periodLabel: string,
): SummaryFacts => ({
  'Unit': unitName,
  'Period': periodLabel,
  'Admissions': report.admitted.length,
  'Finished stays': report.finished.length,
  'Deaths': report.deaths.length,
  'Quality measures (percent)': report.indicators.map((i) => ({
    measure: i.label,
    value: r1(i.rate.value),
    counted: i.rate.d ? `${i.rate.n} of ${i.rate.d}` : 'not recorded',
    target: i.target?.label ?? 'none',
    status: STATUS_TEXT[i.status],
    'previous period': r1(i.previous?.value),
  })),
  'Measures furthest from target': report.gaps.map((g) => g.title),
  'Deaths per 100 finished stays by birth weight': report.byWeight.map((w) => ({ group: w.label, rate: r1(w.rate.value), died: `${w.rate.n} of ${w.rate.d}` })),
  'Deaths per 100 finished stays by place of birth': report.byOrigin.map((o) => ({ group: o.label, rate: r1(o.rate.value), died: `${o.rate.n} of ${o.rate.d}` })),
  'Main causes of death': report.causes.slice(0, 5).map((c) => ({ cause: CAUSE_INFO[c.cause]?.label ?? c.cause, deaths: c.deaths, 'percent of deaths': Math.round(c.share) })),
  'Deaths by time after admission': report.timing.map((t) => ({ when: t.label, deaths: t.rate.n })),
  'AI deaths against expected': caseMix?.available && caseMix.ratio !== null
    ? {
      observed: caseMix.observed,
      expected: r1(caseMix.expected),
      ratio: Math.round(caseMix.ratio * 100) / 100,
      'ratio 95% range': `${caseMix.ratioLow!.toFixed(2)} to ${caseMix.ratioHigh!.toFixed(2)}`,
      meaning: 'below 1 = fewer deaths than expected for babies this small and sick; a range that includes 1 means no clear difference',
    }
    : 'not available',
  'High-risk babies in the unit now (AI)': caseMix?.available ? `${caseMix.highRiskNow} of ${caseMix.inUnitNow}` : 'not available',
  'Not recorded in NeoLink': 'Kangaroo mother care',
});
