/**
 * Unit performance: one clean page that answers three questions for the unit
 * in-charge, using the indicators India's MusQan programme and WHO's 2025
 * small-and-sick-newborn indicator set prioritise:
 *   1. How are we doing?        (four headline numbers, each against last period)
 *   2. What needs fixing first? (at most three gaps, each with what to do)
 *   3. Where are babies dying?  (by weight, by place of birth, cause, timing)
 * Definitions, targets and sources: docs/INSIGHTS_INDICATORS.md.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  Activity, BedDouble, CheckCircle2, FileText, Info, Sparkles, Target, TrendingUp, UserMinus, Users,
} from 'lucide-react';
import {
  Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { db } from '../firebaseConfig';
import { toStoredPatient, useLivePatients, usePatientQueryMode } from '../hooks/useInstitutionPatients';
import { BedCapacity, Unit } from '../types';
import {
  Button, Card, EmptyState, PageContainer, PageHeader, PageLoader, SectionLabel, SegmentedControl, Select, StatTile, cn,
} from './ui';
import DateRangeFields from './common/DateRangeFields';
import { BarRows, Delta, FocusList, IndicatorRow, Section, STATUS_META, countOf } from './insights/kit';
import {
  buildReport, fmtPct, matchesOrigin, ORIGIN_LABEL, toStay, WEIGHT_BANDS,
} from '../services/insights/unitPerformance';
import type { Indicator, IndicatorGroup, OriginFilter, Stay } from '../services/insights/unitPerformance';
import { caseMixAdjusted } from '../services/insights/caseMix';
import { PERIOD_OPTIONS, periodRange } from '../services/aiAnalysis/period';
import type { PeriodPreset } from '../services/aiAnalysis/period';
import { CAUSE_INFO } from '../services/aiAnalysis/insights';
import { unitSummaryFacts } from '../services/insights/unitSummaryFacts';
import AISummaryCard from './aiAnalysis/AISummaryCard';

interface AnalyticsPageProps {
  institutionId: string;
  selectedUnit: Unit;
  onSelectUnit: (unit: Unit) => void;
  enabledFacilities: Unit[];
  onBack: () => void;
  institutionName?: string;
  onOpenDetailedBuilder?: () => void;
  /** Opens AI Analysis (watchlist, risk factors). Only passed to roles that can see it. */
  onOpenAIAnalysis?: () => void;
}

const DAY_MS = 86_400_000;

const UNIT_SHORT: Record<Unit, string> = {
  [Unit.NICU]: 'NICU',
  [Unit.SNCU]: 'SNCU',
  [Unit.PICU]: 'PICU',
  [Unit.HDU]: 'HDU',
  [Unit.GENERAL_WARD]: 'Ward',
};

const NEWBORN_UNITS: Unit[] = [Unit.NICU, Unit.SNCU];

const bedsFor = (cap: BedCapacity | undefined, unit: Unit, origin: OriginFilter): number | null => {
  if (!cap) return null;
  if (unit === Unit.NICU) {
    if (origin === 'inborn') return cap.NICU_INBORN ?? null;
    if (origin === 'outborn') return cap.NICU_OUTBORN ?? null;
    return cap.NICU || ((cap.NICU_INBORN ?? 0) + (cap.NICU_OUTBORN ?? 0)) || null;
  }
  if (origin !== 'all') return null; // beds are not split by place of birth
  const key = ({ [Unit.PICU]: 'PICU', [Unit.SNCU]: 'SNCU', [Unit.HDU]: 'HDU', [Unit.GENERAL_WARD]: 'GENERAL_WARD' } as const)[unit as Exclude<Unit, Unit.NICU>];
  return (cap[key] as number | undefined) || null;
};

const PERIODS = PERIOD_OPTIONS.filter((o) => o.id !== 'all');

const GROUPS: Array<{ id: IndicatorGroup; label: string }> = [
  { id: 'outcomes', label: 'Outcomes' },
  { id: 'care', label: 'Care that saves lives' },
  { id: 'unit', label: 'Unit and records' },
];

const dateLabel = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const monthShort = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
};

const tileTone = (i: Indicator | undefined) =>
  !i ? 'neutral' : i.status === 'act' ? 'critical' : i.status === 'watch' ? 'warning' : i.status === 'good' ? 'success' : 'neutral';

const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  institutionId, selectedUnit, onSelectUnit, enabledFacilities, onBack, institutionName, onOpenDetailedBuilder, onOpenAIAnalysis,
}) => {
  const [bedCapacity, setBedCapacity] = useState<BedCapacity | undefined>(undefined);
  const [preset, setPreset] = useState<PeriodPreset>('3m');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [origin, setOrigin] = useState<OriginFilter>('all');

  useEffect(() => {
    if (!institutionId) return;
    getDoc(doc(db, 'institutions', institutionId))
      .then((snap) => { if (snap.exists() && snap.data().bedCapacity) setBedCapacity(snap.data().bedCapacity as BedCapacity); })
      .catch((err) => console.error('Unit performance: could not load bed capacity', err));
  }, [institutionId]);

  const range = useMemo(() => {
    const r = periodRange(preset, customFrom, customTo) ?? periodRange('3m')!;
    return { start: r.start!.getTime(), end: r.end!.getTime() };
  }, [preset, customFrom, customTo]);

  // Load only the stays this report looks at: the period, the period before it,
  // the 12 months before it (case-mix model) and the 12-month trend.
  const sinceMs = useMemo(() => {
    const now = new Date();
    const from = new Date(Math.min(
      range.start - (range.end - range.start) - 1,
      range.start - 365 * DAY_MS,
      new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime(),
    ));
    from.setHours(0, 0, 0, 0);
    return from.getTime();
  }, [range]);
  const queryMode = usePatientQueryMode(institutionId);
  const { patients, loading: firstLoad, updating, error } = useLivePatients(institutionId, queryMode, sinceMs, toStoredPatient);
  const loading = firstLoad || updating;

  const units = enabledFacilities.length ? enabledFacilities : [selectedUnit];
  const showOrigin = NEWBORN_UNITS.includes(selectedUnit);
  const originFilter: OriginFilter = showOrigin ? origin : 'all';

  const stays = useMemo(() => patients.map(toStay).filter((s): s is Stay => !!s), [patients]);
  const unitStays = useMemo(
    () => stays.filter((s) => s.unit === selectedUnit && matchesOrigin(s, originFilter)),
    [stays, selectedUnit, originFilter],
  );

  const beds = bedsFor(bedCapacity, selectedUnit, originFilter);
  const report = useMemo(() => buildReport(unitStays, range, beds), [unitStays, range, beds]);
  const caseMix = useMemo(
    () => (NEWBORN_UNITS.includes(selectedUnit) || selectedUnit === Unit.PICU ? caseMixAdjusted(unitStays.map((s) => s.patient), range) : null),
    [unitStays, range, selectedUnit],
  );

  const ind = useMemo(() => Object.fromEntries(report.indicators.map((i) => [i.id, i])) as Record<Indicator['id'], Indicator>, [report]);
  const prevLen = range.end - range.start;
  const prevAdmissions = useMemo(
    () => unitStays.filter((s) => s.admittedAt >= range.start - prevLen - 1 && s.admittedAt <= range.start - 1).length,
    [unitStays, range, prevLen],
  );

  const unitName = UNIT_SHORT[selectedUnit] ?? selectedUnit;
  const subtitle = [institutionName, unitName, `${dateLabel(range.start)} – ${dateLabel(range.end)}`].filter(Boolean).join(' · ');
  const summaryFacts = useMemo(
    () => unitSummaryFacts(report, caseMix, `${unitName}${originFilter === 'inborn' ? ' (born here)' : originFilter === 'outborn' ? ' (born elsewhere)' : ''}`, `${dateLabel(range.start)} to ${dateLabel(range.end)}`),
    [report, caseMix, unitName, originFilter, range],
  );

  const header = (
    <PageHeader
      title="Unit performance"
      subtitle={subtitle}
      onBack={onBack}
      actions={onOpenDetailedBuilder && (
        <Button variant="secondary" size="sm" onClick={onOpenDetailedBuilder} leadingIcon={<FileText className="h-4 w-4" />}>
          Report builder
        </Button>
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
        {units.length > 1 && (
          <SegmentedControl
            ariaLabel="Unit"
            value={selectedUnit}
            onChange={(u) => onSelectUnit(u as Unit)}
            options={units.map((u) => ({ value: u, label: UNIT_SHORT[u] ?? u }))}
          />
        )}
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block min-w-0 sm:w-52">
            <span className="sr-only">Period</span>
            <Select value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)} aria-label="Period">
              {PERIODS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </Select>
          </label>
          {showOrigin && (
            <SegmentedControl
              ariaLabel="Place of birth"
              value={origin}
              onChange={(v) => setOrigin(v as OriginFilter)}
              options={[{ value: 'all' as OriginFilter, label: 'All babies' }, { value: 'inborn', label: 'Born here' }, { value: 'outborn', label: 'Born elsewhere' }]}
            />
          )}
        </div>
      </div>
      {preset === 'custom' && (
        <div className="max-w-md">
          <DateRangeFields from={customFrom} to={customTo} onChange={(f, t) => { setCustomFrom(f); setCustomTo(t); }} />
          {(!customFrom || !customTo) && <p className="mt-1 text-xs text-ink-subtle">Pick both dates. Until then the last 3 months are shown.</p>}
        </div>
      )}
    </PageHeader>
  );

  if (loading) return <PageContainer>{header}<PageLoader label="Loading unit records…" /></PageContainer>;
  if (error) return <PageContainer>{header}<EmptyState className="mt-6" title={error} description="Check your connection and open the page again." /></PageContainer>;

  if (!report.admitted.length && !report.finished.length) {
    return (
      <PageContainer>
        {header}
        <EmptyState
          className="mt-6"
          icon={<Activity className="h-6 w-6" />}
          title={`No ${unitName} stays in this period`}
          description="Choose a longer period or another unit."
        />
      </PageContainer>
    );
  }

  const mortality = ind.mortality;
  const lama = ind.lama;
  const occupancy = ind.occupancy;
  const weightRows = report.byWeight.filter((r) => r.rate.d > 0);
  const originRows = report.byOrigin.filter((r) => r.rate.d > 0 && r.id !== 'unknown');
  const deathCount = report.deaths.length;

  return (
    <PageContainer className="space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8">
      {header}

      {/* 1. How are we doing? */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Admissions"
          value={report.admitted.length.toLocaleString('en-IN')}
          icon={<Users className="h-4 w-4" />}
          hint={<Delta now={report.admitted.length} before={prevAdmissions || null} better="up" unit="" />}
        />
        <StatTile
          label="Babies who died"
          value={<span className={STATUS_META[mortality.status].text}>{fmtPct(mortality.rate.value, 1)}</span>}
          icon={<Activity className="h-4 w-4" />}
          tone={tileTone(mortality)}
          hint={mortality.rate.d ? `${countOf(mortality.rate)} finished stays` : 'No finished stays'}
        />
        <StatTile
          label="Left against advice"
          value={<span className={STATUS_META[lama.status].text}>{fmtPct(lama.rate.value, 1)}</span>}
          icon={<UserMinus className="h-4 w-4" />}
          tone={tileTone(lama)}
          hint={lama.rate.d ? countOf(lama.rate) : 'No finished stays'}
        />
        <StatTile
          label="Bed occupancy"
          value={<span className={STATUS_META[occupancy.status].text}>{occupancy.rate.value === null ? '–' : fmtPct(occupancy.rate.value)}</span>}
          icon={<BedDouble className="h-4 w-4" />}
          tone={tileTone(occupancy)}
          hint={beds ? `${beds} beds` : 'Set beds in Hospital admin'}
        />
      </div>

      {/* AI brief, on request */}
      <AISummaryCard
        facts={summaryFacts}
        title="AI brief for the unit meeting"
        subtitle="Written from the totals on this page, in English, Assamese or Hindi · no patient details sent"
      />

      {/* 2. What needs fixing first? + the AI's fair comparison */}
      <div className="grid gap-5 lg:grid-cols-5">
        <Section
          className="lg:col-span-3"
          title="Where to focus"
          description="The measures furthest from target, with what to do"
          icon={<Target className="h-5 w-5" />}
        >
          {report.gaps.length ? (
            <FocusList gaps={report.gaps} />
          ) : (
            <div className="flex items-start gap-3 rounded-lg bg-success-50 p-3.5 text-sm text-success-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p>No measure is off target in this period, or there are too few babies to judge. Keep recording temperature, steroids and feeding so gaps show up early.</p>
            </div>
          )}
        </Section>

        <Section
          className="lg:col-span-2"
          title="Deaths against expected"
          description="AI adjusts for how small and sick the babies were"
          icon={<Sparkles className="h-5 w-5" />}
        >
          {caseMix?.available && caseMix.ratio !== null ? (() => {
            const lowEnough = caseMix.ratioHigh !== null && caseMix.ratioHigh < 1;
            const highEnough = caseMix.ratioLow !== null && caseMix.ratioLow > 1;
            const verdict = lowEnough ? 'Fewer deaths than expected' : highEnough ? 'More deaths than expected' : 'Within the expected range';
            const tone = lowEnough ? 'text-success-700' : highEnough ? 'text-critical-700' : 'text-ink';
            return (
              <div className="space-y-4">
                <div>
                  <p className={cn('text-3xl font-semibold tabular-nums', tone)}>{caseMix.ratio.toFixed(2)}</p>
                  <p className={cn('text-sm font-medium', tone)}>{verdict}</p>
                  <p className="mt-2 text-sm leading-snug text-ink-muted">
                    {caseMix.observed} deaths where {caseMix.expected.toFixed(1)} were expected for babies of this weight, gestation and condition
                    {' '}(95% range {caseMix.ratioLow!.toFixed(2)}–{caseMix.ratioHigh!.toFixed(2)}; 1.00 = as expected).
                  </p>
                </div>
                <div className="rounded-lg bg-surface-muted p-3">
                  <p className="text-sm text-ink">
                    <span className="font-semibold">{caseMix.highRiskNow}</span> of {caseMix.inUnitNow} babies in the unit now are rated high risk.
                  </p>
                  {onOpenAIAnalysis && (
                    <Button variant="ghost" size="sm" className="-ml-2 mt-1" onClick={onOpenAIAnalysis}>Open the watchlist</Button>
                  )}
                </div>
                <p className="text-xs leading-snug text-ink-subtle">
                  Learned from your own {caseMix.trainedOn.toLocaleString('en-IN')} stays in the 12 months before this period
                  {caseMix.auc !== null && ` (accuracy ${caseMix.auc.toFixed(2)} on held-out babies)`}. A guide for review, not a verdict on care.
                </p>
              </div>
            );
          })() : (
            <div className="space-y-3 text-sm text-ink-muted">
              <p>{caseMix?.reason ?? 'Available for newborn and paediatric units.'}</p>
              <p className="text-xs text-ink-subtle">This comparison needs at least a year of finished stays with birth weight, gestation and outcome recorded.</p>
              {onOpenAIAnalysis && <Button variant="secondary" size="sm" onClick={onOpenAIAnalysis}>Open AI Analysis</Button>}
            </div>
          )}
        </Section>
      </div>

      {/* 3. Scorecard */}
      <Section
        title="Quality scorecard"
        description="Each measure for this period against its target. The black tick on each bar marks the target."
        icon={<CheckCircle2 className="h-5 w-5" />}
      >
        <div className="grid gap-6 xl:grid-cols-2">
          {GROUPS.map((g) => (
            <div key={g.id} className={cn(g.id === 'care' && 'xl:row-span-2')}>
              <SectionLabel>{g.label}</SectionLabel>
              <ul className="mt-3 divide-y divide-line">
                {report.indicators.filter((i) => i.group === g.id).map((i) => <IndicatorRow key={i.id} indicator={i} />)}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      {/* 4. Where are babies dying? */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Who is dying" description="Deaths per 100 finished stays" icon={<Activity className="h-5 w-5" />}>
          <div className="space-y-6">
            <div>
              <SectionLabel>By birth weight</SectionLabel>
              <BarRows
                className="mt-3"
                empty="No birth weights recorded for finished stays."
                rows={WEIGHT_BANDS.map((b) => weightRows.find((r) => r.id === b.id)).filter(Boolean).map((r) => ({
                  key: r!.id,
                  label: r!.label,
                  value: r!.rate.value ?? 0,
                  display: fmtPct(r!.rate.value, 1),
                  sub: `${countOf(r!.rate)} died`,
                  tone: 'critical' as const,
                  muted: r!.id === 'unknown' || r!.rate.reliability === 'insufficient',
                }))}
              />
            </div>
            {showOrigin && originFilter === 'all' && originRows.length > 1 && (
              <div>
                <SectionLabel>By place of birth</SectionLabel>
                <BarRows
                  className="mt-3"
                  rows={originRows.map((r) => ({
                    key: r.id,
                    label: ORIGIN_LABEL[r.id as keyof typeof ORIGIN_LABEL] ?? r.label,
                    value: r.rate.value ?? 0,
                    display: fmtPct(r.rate.value, 1),
                    sub: `${countOf(r.rate)} died`,
                    tone: 'critical' as const,
                    muted: r.rate.reliability === 'insufficient',
                  }))}
                />
              </div>
            )}
            <p className="text-xs leading-snug text-ink-subtle">Pale bars: too few babies or deaths in that group to be sure.</p>
          </div>
        </Section>

        <Section
          title="Why and when"
          description={deathCount ? `${deathCount} death${deathCount === 1 ? '' : 's'} in this period` : 'No deaths in this period'}
          icon={<Info className="h-5 w-5" />}
        >
          {deathCount ? (
            <div className="space-y-6">
              <div>
                <SectionLabel>Main cause</SectionLabel>
                <BarRows
                  className="mt-3"
                  rows={report.causes.slice(0, 5).map((c) => ({
                    key: c.cause,
                    label: CAUSE_INFO[c.cause]?.label ?? c.cause,
                    value: c.share,
                    display: `${c.deaths}`,
                    sub: `${Math.round(c.share)}% of deaths`,
                    tone: 'critical' as const,
                    muted: c.cause === 'unknown',
                  }))}
                />
              </div>
              <div>
                <SectionLabel>Time from admission to death</SectionLabel>
                <BarRows
                  className="mt-3"
                  rows={report.timing.filter((t) => t.rate.d > 0).map((t) => ({
                    key: t.id,
                    label: t.label,
                    value: t.rate.value ?? 0,
                    display: `${t.rate.n}`,
                    sub: `${fmtPct(t.rate.value)} of deaths`,
                    tone: t.id === 'lt24h' ? 'critical' as const : 'warning' as const,
                  }))}
                />
                <p className="mt-3 text-xs leading-snug text-ink-subtle">
                  Deaths in the first 24 hours usually reflect how the baby arrived: cold, low sugar or not breathing well. Later deaths point to infection and care on the unit.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No babies died in {unitName} in this period.</p>
          )}
        </Section>
      </div>

      {/* 5. Trend */}
      <Section
        title="Last 12 months"
        description="Admissions (bars) and deaths per 100 finished stays (line)"
        icon={<TrendingUp className="h-5 w-5" />}
      >
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={report.months.map((m) => ({ ...m, label: monthShort(m.month) }))} margin={{ top: 8, right: 4, bottom: 0, left: -16 }}>
              <CartesianGrid vertical={false} stroke="#e2e7ec" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#6a7585' }} interval="preserveStartEnd" />
              <YAxis yAxisId="n" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#6a7585' }} allowDecimals={false} />
              <YAxis yAxisId="pct" orientation="right" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#c10007' }} unit="%" width={36} />
              <Tooltip
                cursor={{ fill: '#f1f4f8' }}
                formatter={(v: number, name: string) => (name === 'Died' ? [`${v.toFixed(1)}%`, name] : [v, name])}
                contentStyle={{ borderRadius: 8, border: '1px solid #e2e7ec', fontSize: 12 }}
              />
              <Bar yAxisId="n" dataKey="admissions" name="Admissions" fill="#bdddff" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              <Line yAxisId="pct" dataKey="mortality" name="Died" stroke="#e7000b" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Section>

      {/* About the measures */}
      <Card padding="md" className="text-sm text-ink-muted">
        <details>
          <summary className="cursor-pointer font-medium text-ink">About these measures</summary>
          <div className="mt-3 space-y-3">
            <ul className="space-y-2">
              {report.indicators.map((i) => (
                <li key={i.id}>
                  <span className="font-medium text-ink">{i.label}.</span> {i.definition}. Target {i.target?.label ?? '–'}
                  {i.target?.kind === 'baseline' && ' (20% below your own previous 12 months, as MusQan asks)'}. <span className="text-ink-subtle">Source: {i.source}.</span>
                </li>
              ))}
            </ul>
            <p>
              Rates count stays that <em>finished</em> in the period; admissions count stays that started in it. A status is shown only when at least 10 babies are counted.
            </p>
            <p className="rounded-lg bg-warning-50 p-3 text-warning-800">
              Kangaroo mother care is a key WHO and MusQan measure but is not recorded in NeoLink yet, so it cannot be tracked here.
            </p>
          </div>
        </details>
      </Card>
    </PageContainer>
  );
};

export default AnalyticsPage;
