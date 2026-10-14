import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bed,
  Brain,
  CheckCircle2,
  Clock3,
  FileWarning,
  HeartPulse,
  Loader2,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  BedCapacity,
  ObservationPatient,
  Patient,
  Unit,
} from '../types';
import { calculateOperationsOverview, OperationsOverview, PatientSurveillance } from '../services/operationsIntelligenceService';
import { generateOperationsBrief, OperationsBrief } from '../services/operationsAiService';
import { getDeathReviewReadiness } from '../services/deathReviewService';
import { getCanonicalOutcome } from '../utils/analytics';

interface ClinicalCommandCenterProps {
  patients: Patient[];
  bedCapacity?: BedCapacity;
  observationPatients?: ObservationPatient[];
  selectedUnit: Unit;
  onSelectUnit: (unit: Unit) => void;
  enabledFacilities: Unit[];
  institutionName?: string;
  onViewPatient?: (patient: Patient) => void;
  onOpenReports?: () => void;
  onOpenDetailedWorkspace?: () => void;
  onOpenPatients?: () => void;
  onOpenAddPatient?: () => void;
  onOpenActions?: () => void;
}

const unitLabel = (unit: Unit): string => {
  if (unit === Unit.GENERAL_WARD) return 'General ward';
  return unit.replace(' Unit', '');
};

const formatHour = (hour: number | null): string => {
  if (hour === null) return 'Not enough data';
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const normalized = hour % 12 || 12;
  return `${normalized}:00 ${suffix}`;
};

const formatAge = (hours?: number): string => {
  if (hours === undefined) return 'No observation';
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const levelStyles: Record<PatientSurveillance['level'], { badge: string; dot: string; label: string }> = {
  'Urgent review': { badge: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', label: 'Urgent' },
  'Priority review': { badge: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500', label: 'Priority' },
  Routine: { badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', label: 'Routine' },
  'Data gap': { badge: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400', label: 'Data gap' },
};

const getTopReason = (surveillance: PatientSurveillance): string => {
  return surveillance.signals[0]?.detail || 'No current high-concern signal detected by the structured surveillance layer.';
};

const MetricCard: React.FC<{
  label: string;
  value: string;
  detail: string;
  tone: 'slate' | 'rose' | 'sky' | 'emerald' | 'amber';
  icon: React.ReactNode;
}> = ({ label, value, detail, tone, icon }) => {
  const tones = {
    slate: 'border-sky-100 bg-white text-slate-900',
    rose: 'border-rose-200 bg-rose-50/60 text-rose-900',
    sky: 'border-sky-200 bg-sky-50/70 text-sky-900',
    emerald: 'border-emerald-200 bg-emerald-50/60 text-emerald-900',
    amber: 'border-amber-200 bg-amber-50/60 text-amber-900',
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] opacity-65">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight">{value}</p>
          <p className="mt-1 text-xs opacity-70">{detail}</p>
        </div>
        <div className="rounded-xl bg-white/70 p-2.5 shadow-sm">{icon}</div>
      </div>
    </div>
  );
};

const ClinicalCommandCenter: React.FC<ClinicalCommandCenterProps> = ({
  patients,
  bedCapacity,
  observationPatients = [],
  selectedUnit,
  onSelectUnit,
  enabledFacilities,
  institutionName,
  onViewPatient,
  onOpenReports,
  onOpenDetailedWorkspace,
  onOpenPatients,
  onOpenAddPatient,
  onOpenActions,
}) => {
  const [brief, setBrief] = useState<OperationsBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);

  const unitPatients = useMemo(
    () => patients.filter((patient) => patient.unit === selectedUnit),
    [patients, selectedUnit]
  );
  const unitObservations = useMemo(
    () => observationPatients.filter((observation) => observation.unit === selectedUnit),
    [observationPatients, selectedUnit]
  );
  const overview: OperationsOverview = useMemo(
    () => calculateOperationsOverview(unitPatients, bedCapacity, unitObservations),
    [unitPatients, bedCapacity, unitObservations]
  );

  const urgent = overview.surveillance.filter((item) => item.level === 'Urgent review');
  const reviewQueue = overview.surveillance.filter((item) => item.level !== 'Routine').slice(0, 8);
  const occupancy = overview.occupancy.find((item) => item.unit === selectedUnit);
  const deceasedPatients = unitPatients.filter((patient) => getCanonicalOutcome(patient) === 'Deceased');
  const deathReviewGaps = deceasedPatients
    .map((patient) => getDeathReviewReadiness(patient))
    .filter((review): review is NonNullable<ReturnType<typeof getDeathReviewReadiness>> => Boolean(review));
  const incompleteDeathReviews = deathReviewGaps.filter((review) => review.status !== 'Complete').length;

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    try {
      setBrief(await generateOperationsBrief(overview));
    } finally {
      setBriefLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-sky-100 bg-white p-5 shadow-[0_12px_40px_-16px_rgba(14,165,233,0.18)] sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-sky-600">
              <span className="rounded-full bg-sky-50 border border-sky-100 px-2.5 py-1">Clinical command center</span>
              <span className="text-slate-400">Live operational view</span>
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">What needs attention now?</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              A focused view of bedside review signals, capacity pressure, recent outcomes, and improvement opportunities for {institutionName || 'this institution'}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPatients && <button type="button" onClick={onOpenPatients} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">Patients</button>}
            {onOpenAddPatient && <button type="button" onClick={onOpenAddPatient} className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100">New admission</button>}
            {onOpenActions && <button type="button" onClick={onOpenActions} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100">More actions</button>}
            {onOpenDetailedWorkspace && <button type="button" onClick={onOpenDetailedWorkspace} className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm font-semibold text-sky-700 transition hover:bg-sky-100">Detailed workspace</button>}
            <label className="sr-only" htmlFor="command-unit">Unit</label>
            <select
              id="command-unit"
              value={selectedUnit}
              onChange={(event) => onSelectUnit(event.target.value as Unit)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            >
              {enabledFacilities.map((unit) => <option key={unit} value={unit}>{unitLabel(unit)}</option>)}
            </select>
            <button
              type="button"
              onClick={handleGenerateBrief}
              disabled={briefLoading}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/25 transition hover:from-sky-600 hover:to-cyan-700 disabled:cursor-wait disabled:opacity-70"
            >
              {briefLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {briefLoading ? 'Preparing brief' : 'Generate shift brief'}
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Review queue"
          value={`${overview.surveillance.filter((item) => item.level !== 'Routine').length}`}
          detail={`${urgent.length} urgent · ${overview.surveillance.filter((item) => item.level === 'Priority review').length} priority`}
          tone={urgent.length > 0 ? 'rose' : 'amber'}
          icon={<ShieldAlert className="h-5 w-5 text-rose-600" />}
        />
        <MetricCard
          label="Current occupancy"
          value={occupancy?.capacity ? `${occupancy.occupied}/${occupancy.capacity}` : `${overview.activePatients}`}
          detail={occupancy?.capacity ? `${occupancy.occupancyRate}% of ${unitLabel(selectedUnit)} capacity` : 'Capacity not configured'}
          tone={occupancy?.occupancyRate && occupancy.occupancyRate >= 90 ? 'amber' : 'sky'}
          icon={<Bed className="h-5 w-5 text-sky-600" />}
        />
        <MetricCard
          label="Admissions"
          value={`${overview.admissions24h}`}
          detail={`${overview.admissions7d} in the last 7 days · peak ${formatHour(overview.peakAdmissionHour)}`}
          tone="emerald"
          icon={<TrendingUp className="h-5 w-5 text-emerald-600" />}
        />
        <MetricCard
          label="Mortality review"
          value={`${overview.deaths28d}`}
          detail={`${incompleteDeathReviews} death review${incompleteDeathReviews === 1 ? '' : 's'} need action`}
          tone={incompleteDeathReviews > 0 ? 'rose' : 'slate'}
          icon={<HeartPulse className="h-5 w-5 text-rose-600" />}
        />
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <div className="rounded-3xl border border-sky-100 bg-white shadow-[0_12px_40px_-16px_rgba(14,165,233,0.12)]">
          <div className="flex items-start justify-between gap-4 border-b border-sky-50 p-5">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-rose-500" />
                <h3 className="font-bold text-slate-950">Needs attention</h3>
              </div>
              <p className="mt-1 text-sm text-slate-500">Structured signals only. Verify at bedside before acting.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{unitLabel(selectedUnit)}</span>
          </div>
          <div className="divide-y divide-slate-100">
            {reviewQueue.length === 0 ? (
              <div className="flex items-center gap-3 p-6 text-sm text-emerald-700">
                <CheckCircle2 className="h-5 w-5" /> No structured warning signals in the current data.
              </div>
            ) : reviewQueue.map((surveillance) => {
              const patient = unitPatients.find((candidate) => candidate.id === surveillance.patientId);
              if (!patient) return null;
              const styles = levelStyles[surveillance.level];
              return (
                <button
                  type="button"
                  key={surveillance.patientId}
                  onClick={() => onViewPatient?.(patient)}
                  className="flex w-full items-start gap-3 p-4 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                >
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${styles.dot}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{patient.name}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${styles.badge}`}>{styles.label}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-slate-600">{getTopReason(surveillance)}</span>
                    <span className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <Clock3 className="h-3.5 w-3.5" /> {formatAge(surveillance.hoursSinceLastReading)} · data completeness {surveillance.completeness}%
                    </span>
                  </span>
                  {onViewPatient && <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-sky-50 p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sky-700"><Sparkles className="h-5 w-5" /><h3 className="font-bold">AI shift brief</h3></div>
              <p className="mt-1 text-sm text-slate-600">Aggregate, evidence-bound prioritization for the next review.</p>
            </div>
            <span className="rounded-full bg-white/80 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-sky-600">Human verified</span>
          </div>
          <div className="mt-5 rounded-2xl border border-white/80 bg-white/75 p-4">
            <p className="text-sm leading-6 text-slate-700">{brief?.executiveSummary || 'Generate a short operational brief from the current unit metrics. Patient identifiers are not sent to the AI synthesis step.'}</p>
          </div>
          {brief && brief.priorities.length > 0 && (
            <div className="mt-4 space-y-2">
              {brief.priorities.slice(0, 3).map((priority, index) => (
                <div key={`${priority.title}-${index}`} className="rounded-2xl border border-white/80 bg-white/75 p-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-700">{priority.urgency}</span>
                    <div><p className="text-sm font-semibold text-slate-900">{priority.title}</p><p className="mt-1 text-xs leading-5 text-slate-600">{priority.action}</p></div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="mt-4 text-[11px] leading-5 text-slate-500">AI is an operational assistant. It cannot diagnose, replace bedside assessment, calculate a validated early-warning score, or authorize treatment.</p>
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <div className="rounded-3xl border border-sky-100 bg-white p-5 shadow-[0_12px_40px_-16px_rgba(14,165,233,0.12)]">
          <div className="flex items-center justify-between gap-3">
            <div><h3 className="font-bold text-slate-950">Admissions rhythm</h3><p className="mt-1 text-sm text-slate-500">Last seven days, based on recorded admission times.</p></div>
            <Activity className="h-5 w-5 text-sky-500" />
          </div>
          <div className="mt-5 grid grid-cols-7 items-end gap-2">
            {overview.admissionTrend.map((point) => {
              const max = Math.max(...overview.admissionTrend.map((item) => item.admissions), 1);
              const height = Math.max(8, Math.round((point.admissions / max) * 104));
              return <div key={point.date} className="flex flex-col items-center gap-2"><div className="flex h-28 items-end"><div className="w-7 rounded-t-lg bg-sky-500/80 transition-all" style={{ height }} title={`${point.admissions} admissions`} /></div><span className="text-[10px] font-medium text-slate-500">{point.label}</span><span className="text-[10px] font-bold text-slate-700">{point.admissions}</span></div>;
            })}
          </div>
          <div className="mt-5 flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600"><span>Baseline next 24h</span><strong className="text-slate-900">{overview.forecastAdmissionsNext24h ?? '—'} admissions</strong></div>
        </div>

        <div className="rounded-3xl border border-sky-100 bg-white p-5 shadow-[0_12px_40px_-16px_rgba(14,165,233,0.12)]">
          <div className="flex items-center justify-between gap-3"><div><h3 className="font-bold text-slate-950">Quality signals</h3><p className="mt-1 text-sm text-slate-500">Coverage and gaps in the current documentation.</p></div><Brain className="h-5 w-5 text-emerald-500" /></div>
          <div className="mt-4 space-y-3">
            {overview.qualityIndicators.slice(0, 3).map((indicator) => (
              <div key={indicator.id}>
                <div className="flex items-center justify-between gap-3 text-xs"><span className="font-semibold text-slate-700">{indicator.label}</span><span className="font-bold text-slate-900">{indicator.percentage === null ? 'No data' : `${indicator.percentage}%`}</span></div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${indicator.percentage || 0}%` }} /></div>
                {indicator.unknown > 0 && <p className="mt-1 text-[11px] text-amber-700">{indicator.unknown} record{indicator.unknown === 1 ? '' : 's'} not documented</p>}
              </div>
            ))}
          </div>
          {onOpenReports && <button type="button" onClick={onOpenReports} className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-sky-600 hover:text-sky-800">Open quality reports <ArrowUpRight className="h-4 w-4" /></button>}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {overview.occupancy.map((item) => (
          <div key={item.unit} className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[0_8px_28px_-14px_rgba(14,165,233,0.14)]">
            <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-800">{unitLabel(item.unit)}</span><Bed className="h-4 w-4 text-slate-400" /></div>
            <p className="mt-3 text-xl font-bold text-slate-950">{item.occupied}{item.capacity ? <span className="text-sm font-medium text-slate-400"> / {item.capacity}</span> : null}</p>
            <p className="mt-1 text-xs text-slate-500">{item.capacity ? `${item.occupancyRate}% occupied · ${item.available} available` : 'Configure capacity to track occupancy'}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-sky-100 bg-sky-50/70 p-4 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2"><FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /><p><strong className="text-slate-800">Data quality matters:</strong> {overview.dataQuality.activeWithNoProgressNotes} active record{overview.dataQuality.activeWithNoProgressNotes === 1 ? '' : 's'} have no progress notes; {overview.dataQuality.activeWithoutRecentObservation} may not have a recent structured observation.</p></div>
        <span className="shrink-0 font-semibold text-slate-500">Updates live from recorded data</span>
      </section>
    </div>
  );
};

export default ClinicalCommandCenter;
