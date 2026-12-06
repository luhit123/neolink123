/**
 * Mortality review: a review board for the unit's death review meeting.
 * It shows how many babies died, why and when, which avoidable factors were
 * present, and which deaths still need their paperwork (MoHFW Child Death
 * Review asks for a facility review of every newborn death within 48 hours).
 * The Reports tab keeps the printable mortality reports.
 */
import React, { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Clock, FileCheck2, FileText, FileWarning, HeartPulse, ListChecks } from 'lucide-react';
import { Patient, Unit, UserRole } from '../types';
import {
  Badge, Card, EmptyState, PageContainer, PageHeader, SectionLabel, SegmentedControl, Select, StatTile, Tabs, Button, cn,
} from './ui';
import DateRangeFields from './common/DateRangeFields';
import MortalityReportsSection from './MortalityReportsSection';
import DeathReviewDraftDialog from './insights/DeathReviewDraftDialog';
import { BarRows, Section } from './insights/kit';
import {
  causesOfDeath, deathTiming, fmtPct, matchesOrigin, ORIGIN_LABEL, toStay,
} from '../services/insights/unitPerformance';
import type { OriginFilter, Stay } from '../services/insights/unitPerformance';
import { PERIOD_OPTIONS, periodLabel, periodRange } from '../services/aiAnalysis/period';
import type { PeriodPreset } from '../services/aiAnalysis/period';
import { CAUSE_INFO } from '../services/aiAnalysis/insights';

interface DeathAnalyticsPageProps {
  patients: Patient[];
  institutionName: string;
  selectedUnit: Unit;
  onBack: () => void;
  userRole?: UserRole;
}

type ViewTab = 'review' | 'reports';

const UNIT_SHORT: Record<string, string> = {
  [Unit.NICU]: 'NICU', [Unit.SNCU]: 'SNCU', [Unit.PICU]: 'PICU', [Unit.HDU]: 'HDU', [Unit.GENERAL_WARD]: 'Ward',
};

const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtHours = (h: number | null) => {
  if (h === null) return 'Time not recorded';
  if (h < 1) return 'Within 1 h of admission';
  if (h < 48) return `${Math.round(h)} h after admission`;
  return `Day ${Math.floor(h / 24) + 1} of stay`;
};

const PAGE_SIZE = 12;

const DeathAnalyticsPage: React.FC<DeathAnalyticsPageProps> = ({ patients, institutionName, selectedUnit, onBack }) => {
  const [tab, setTab] = useState<ViewTab>('review');
  const [unit, setUnit] = useState<Unit | 'all'>(selectedUnit);
  const [preset, setPreset] = useState<PeriodPreset>('3m');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [origin, setOrigin] = useState<OriginFilter>('all');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [reviewPatient, setReviewPatient] = useState<Patient | null>(null);

  const stays = useMemo(() => patients.map(toStay).filter((s): s is Stay => !!s), [patients]);
  const units = useMemo(() => {
    const present = new Set(stays.map((s) => s.unit));
    return Object.values(Unit).filter((u) => present.has(u));
  }, [stays]);
  const newbornView = unit === Unit.NICU || unit === Unit.SNCU;
  const originFilter: OriginFilter = newbornView ? origin : 'all';

  const range = useMemo(() => {
    const r = periodRange(preset, customFrom, customTo) ?? { start: null, end: null };
    return { start: r.start?.getTime() ?? -Infinity, end: r.end?.getTime() ?? Infinity, label: periodLabel(r) || 'All time' };
  }, [preset, customFrom, customTo]);

  const scoped = useMemo(
    () => stays.filter((s) => (unit === 'all' || s.unit === unit) && matchesOrigin(s, originFilter)),
    [stays, unit, originFilter],
  );
  const finished = useMemo(
    () => scoped.filter((s) => s.endedAt !== null && s.endedAt >= range.start && s.endedAt <= range.end),
    [scoped, range],
  );
  const deaths = useMemo(
    () => finished.filter((s) => s.outcome === 'died').sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)),
    [finished],
  );

  const causes = useMemo(() => causesOfDeath(deaths), [deaths]);
  const timing = useMemo(() => deathTiming(deaths), [deaths]);
  const within24 = timing.find((t) => t.id === 'lt24h')?.rate;
  const certified = deaths.filter((s) => s.certified).length;
  const topCause = causes.find((c) => c.cause !== 'unknown') ?? causes[0];

  // Factors that care can change, among the babies who died.
  const factors = useMemo(() => {
    const withTemp = deaths.filter((s) => s.admissionTempC !== null);
    const preterm = deaths.filter((s) => s.gestationWeeks !== null && s.gestationWeeks < 34 && s.steroids !== null);
    const weighed = deaths.filter((s) => s.birthWeightG !== null);
    const known = deaths.filter((s) => s.origin !== 'unknown');
    const row = (key: string, label: string, n: number, d: number, sub: string) => ({
      key, label, value: d ? (n / d) * 100 : 0, display: d ? fmtPct((n / d) * 100) : '–', sub: d ? `${n} of ${d} ${sub}` : 'Not recorded', tone: 'warning' as const, muted: !d,
    });
    return [
      row('cold', 'Cold on arrival (below 36.5 °C)', withTemp.filter((s) => s.admissionTempC! < 36.5).length, withTemp.length, 'with a temperature recorded'),
      row('steroids', 'Under 34 weeks, no maternal steroids', preterm.filter((s) => s.steroids === false).length, preterm.length, 'preterm deaths with steroids recorded'),
      row('outborn', 'Born elsewhere and brought in', known.filter((s) => s.origin !== 'inborn').length, known.length, 'with place of birth recorded'),
      row('vlbw', 'Under 1.5 kg at birth', weighed.filter((s) => s.birthWeightG! < 1500).length, weighed.length, 'weighed'),
    ];
  }, [deaths]);

  const unitLabel = unit === 'all' ? 'All units' : UNIT_SHORT[unit] ?? unit;
  const reportsDeceased = useMemo(() => deaths.map((s) => s.patient), [deaths]);

  return (
    <PageContainer className="space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8">
      <PageHeader title="Mortality review" subtitle={`${institutionName} · ${unitLabel} · ${range.label}`} onBack={onBack}>
        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
          {units.length > 1 && (
            <SegmentedControl
              ariaLabel="Unit"
              value={unit}
              onChange={(v) => { setUnit(v as Unit | 'all'); setShown(PAGE_SIZE); }}
              options={[{ value: 'all' as const, label: 'All' }, ...units.map((u) => ({ value: u, label: UNIT_SHORT[u] ?? u }))]}
            />
          )}
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block min-w-0 sm:w-52">
              <span className="sr-only">Period</span>
              <Select value={preset} onChange={(e) => { setPreset(e.target.value as PeriodPreset); setShown(PAGE_SIZE); }} aria-label="Period">
                {PERIOD_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </Select>
            </label>
            {newbornView && (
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
            {(!customFrom || !customTo) && <p className="mt-1 text-xs text-ink-subtle">Pick both dates. Until then all deaths are shown.</p>}
          </div>
        )}
        <Tabs
          ariaLabel="Mortality review views"
          value={tab}
          onChange={(v) => setTab(v as ViewTab)}
          tabs={[{ value: 'review', label: 'Review' }, { value: 'reports', label: 'Reports' }]}
        />
      </PageHeader>

      {tab === 'reports' ? (
        <MortalityReportsSection
          patients={patients}
          deceasedPatients={reportsDeceased}
          institutionName={institutionName}
          selectedTimeRange={preset === 'all' ? 'all' : 'custom'}
          selectedMonth=""
          selectedYear=""
          customStartDate={Number.isFinite(range.start) ? new Date(range.start).toISOString().slice(0, 10) : ''}
          customEndDate={Number.isFinite(range.end) ? new Date(range.end).toISOString().slice(0, 10) : ''}
          selectedUnitFilter={unit}
          birthTypeFilter={originFilter}
          timeRangeLabel={range.label}
        />
      ) : !deaths.length ? (
        <EmptyState
          icon={<HeartPulse className="h-6 w-6" />}
          title="No deaths in this period"
          description={finished.length ? `${finished.length} stays finished in ${unitLabel} and no baby died.` : 'No stays finished in this period. Choose a longer period.'}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label="Deaths"
              value={deaths.length}
              icon={<Activity className="h-4 w-4" />}
              tone="critical"
              hint={`${fmtPct((deaths.length / Math.max(1, finished.length)) * 100, 1)} of ${finished.length} finished stays`}
            />
            <StatTile
              label="Within 24 h of admission"
              value={within24 ? within24.n : 0}
              icon={<Clock className="h-4 w-4" />}
              tone="warning"
              hint={within24?.d ? `${fmtPct(within24.value)} of deaths with times` : 'Times not recorded'}
            />
            <StatTile
              label="Death certificate saved"
              value={<span className={certified < deaths.length ? 'text-critical-700' : 'text-success-700'}>{certified}/{deaths.length}</span>}
              icon={<FileCheck2 className="h-4 w-4" />}
              tone={certified < deaths.length ? 'critical' : 'success'}
              hint={certified < deaths.length ? `${deaths.length - certified} still to complete` : 'All complete'}
            />
            <StatTile
              label="Leading cause"
              value={<span className="block text-base leading-snug sm:text-lg">{topCause ? CAUSE_INFO[topCause.cause]?.label ?? topCause.cause : '–'}</span>}
              icon={<HeartPulse className="h-4 w-4" />}
              tone="neutral"
              hint={topCause ? `${topCause.deaths} deaths · ${Math.round(topCause.share)}%` : undefined}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Why babies died" description="Main cause, from the death certificate or the diagnosis at death" icon={<HeartPulse className="h-5 w-5" />}>
              <BarRows
                rows={causes.slice(0, 6).map((c) => ({
                  key: c.cause,
                  label: CAUSE_INFO[c.cause]?.label ?? c.cause,
                  value: c.share,
                  display: `${c.deaths}`,
                  sub: `${Math.round(c.share)}% of deaths`,
                  tone: 'critical' as const,
                  muted: c.cause === 'unknown',
                }))}
              />
              {topCause && CAUSE_INFO[topCause.cause] && (
                <p className="mt-4 rounded-lg bg-primary-50/70 p-3 text-sm leading-snug text-ink">
                  <span className="font-semibold text-primary-700">Do: </span>{CAUSE_INFO[topCause.cause].action}
                </p>
              )}
            </Section>

            <Section title="Avoidable factors among these deaths" description="Share of the babies who died, where it was recorded" icon={<AlertTriangle className="h-5 w-5" />}>
              <BarRows rows={factors} max={100} />
              <p className="mt-4 text-xs leading-snug text-ink-subtle">
                Warmth on arrival, antenatal steroids and safe transfer are among the WHO and ENAP priorities that most reduce newborn deaths.
              </p>
            </Section>
          </div>

          <Section
            title="Deaths to review"
            description="Most recent first. Review each death within 48 hours; Review draft pre-fills the facts, risk factors and questions from the record."
            icon={<ListChecks className="h-5 w-5" />}
          >
            <ul className="divide-y divide-line">
              {deaths.slice(0, shown).map((s) => {
                const p = s.patient;
                const facts = [
                  s.birthWeightG !== null ? `${(s.birthWeightG / 1000).toFixed(2)} kg` : null,
                  s.gestationWeeks !== null ? `${s.gestationWeeks} wk` : null,
                  s.origin !== 'unknown' ? ORIGIN_LABEL[s.origin] : null,
                  s.admissionTempC !== null ? `${s.admissionTempC.toFixed(1)} °C on arrival` : null,
                ].filter(Boolean);
                return (
                  <li key={p.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{p.name || 'Unnamed baby'}</p>
                      <p className="mt-0.5 text-sm text-ink-muted">
                        {s.cause ? CAUSE_INFO[s.cause]?.label ?? s.cause : 'Cause not recorded'} · {fmtHours(s.hoursAfterAdmission)}
                      </p>
                      {facts.length > 0 && <p className="mt-0.5 text-xs text-ink-subtle">{facts.join(' · ')}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                      <span className="text-xs text-ink-subtle">{s.endedAt ? fmtDate(s.endedAt) : ''}{unit === 'all' ? ` · ${UNIT_SHORT[s.unit] ?? s.unit}` : ''}</span>
                      {s.certified
                        ? <Badge tone="success" dot>Certificate saved</Badge>
                        : <Badge tone="critical"><FileWarning className="h-3 w-3" aria-hidden />Certificate missing</Badge>}
                      <Button variant="secondary" size="sm" leadingIcon={<FileText className="h-4 w-4" />} onClick={() => setReviewPatient(p)}>
                        Review draft
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {deaths.length > shown && (
              <div className={cn('mt-4 border-t border-line pt-3')}>
                <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                  Show {Math.min(PAGE_SIZE, deaths.length - shown)} more of {deaths.length - shown}
                </Button>
              </div>
            )}
          </Section>

          <Card padding="sm" className="text-xs leading-snug text-ink-subtle">
            <SectionLabel>How this is counted</SectionLabel>
            <p className="mt-1.5">
              Deaths are counted by date of death; the percentage is deaths among stays that finished in the period. Causes come from the saved death certificate, or from the diagnosis at death when there is no certificate.
            </p>
          </Card>
        </>
      )}
      <DeathReviewDraftDialog patient={reviewPatient} onClose={() => setReviewPatient(null)} />
    </PageContainer>
  );
};

export default DeathAnalyticsPage;
