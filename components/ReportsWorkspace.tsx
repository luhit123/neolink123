import React, { useMemo, useState } from 'react';
import { Clipboard, ClipboardCheck, FileText, HeartPulse, LayoutDashboard, Loader2, Sparkles, TrendingUp } from 'lucide-react';
import { BedCapacity, ObservationPatient, Patient, Unit } from '../types';
import { calculateOperationsOverview } from '../services/operationsIntelligenceService';
import { generateOperationsBrief, OperationsBrief } from '../services/operationsAiService';
import { getDeathReviewReadiness } from '../services/deathReviewService';
import { getCanonicalOutcome } from '../utils/analytics';

interface ReportsWorkspaceProps {
  patients: Patient[];
  bedCapacity?: BedCapacity;
  observationPatients?: ObservationPatient[];
  selectedUnit: Unit;
  institutionName?: string;
  onOpenDetailedBuilder?: () => void;
}

type ReportMode = 'safety' | 'quality' | 'capacity' | 'mortality';

const modeConfig: Array<{ id: ReportMode; label: string; description: string; icon: React.ReactNode }> = [
  { id: 'safety', label: 'Safety brief', description: 'What needs verification now', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'quality', label: 'Quality improvement', description: 'Care gaps and measurable actions', icon: <FileText className="h-4 w-4" /> },
  { id: 'capacity', label: 'Capacity & flow', description: 'Admissions, occupancy, and demand', icon: <TrendingUp className="h-4 w-4" /> },
  { id: 'mortality', label: 'Mortality review', description: 'Deaths, review gaps, and learning', icon: <HeartPulse className="h-4 w-4" /> },
];

const ReportsWorkspace: React.FC<ReportsWorkspaceProps> = ({
  patients,
  bedCapacity,
  observationPatients = [],
  selectedUnit,
  institutionName,
  onOpenDetailedBuilder,
}) => {
  const [mode, setMode] = useState<ReportMode>('safety');
  const [brief, setBrief] = useState<OperationsBrief | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const unitPatients = useMemo(() => patients.filter((patient) => patient.unit === selectedUnit), [patients, selectedUnit]);
  const overview = useMemo(
    () => calculateOperationsOverview(unitPatients, bedCapacity, observationPatients.filter((observation) => observation.unit === selectedUnit)),
    [unitPatients, bedCapacity, observationPatients, selectedUnit]
  );
  const selectedOccupancy = overview.occupancy.find((item) => item.unit === selectedUnit);
  const deathReviews = useMemo(
    () => unitPatients
      .filter((patient) => getCanonicalOutcome(patient) === 'Deceased')
      .map((patient) => ({ patient, review: getDeathReviewReadiness(patient) }))
      .filter((item): item is { patient: Patient; review: NonNullable<ReturnType<typeof getDeathReviewReadiness>> } => Boolean(item.review))
      .sort((a, b) => a.review.completionPercentage - b.review.completionPercentage),
    [unitPatients]
  );

  const generate = async () => {
    setLoading(true);
    try {
      setBrief(await generateOperationsBrief(overview));
    } finally {
      setLoading(false);
    }
  };

  const copyBrief = async () => {
    const text = [
      `${modeConfig.find((item) => item.id === mode)?.label} — ${institutionName || 'NeoLink'}`,
      brief?.executiveSummary || 'No AI brief generated.',
      ...(brief?.priorities || []).map((item) => `• ${item.title}: ${item.action}`),
    ].join('\n\n');
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const activeSignals = overview.surveillance.filter((item) => item.level !== 'Routine').length;
  const mortalityCards = [
    ['Deaths in 28 days', overview.deaths28d],
    ['Completed outcomes', overview.completedOutcomes28d],
    ['Death among admissions', overview.caseFatalityRate28d === null ? '—' : `${overview.caseFatalityRate28d}%`],
    ['Referrals in 28 days', overview.referrals28d],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-3xl border border-sky-100 bg-white p-5 shadow-[0_12px_40px_-16px_rgba(14,165,233,0.14)] sm:p-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-sky-600">Reports workspace</p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Reports that lead to action</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Review safety, quality, capacity, and mortality signals here. Open the detailed builder when you need a formal period export (PDF / CSV).</p>
        </div>
        {onOpenDetailedBuilder && (
          <button
            type="button"
            onClick={onOpenDetailedBuilder}
            className="rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/25 transition hover:from-sky-600 hover:to-cyan-700"
          >
            Open detailed report builder
          </button>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {modeConfig.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMode(item.id)}
            className={`rounded-2xl border p-4 text-left transition ${mode === item.id ? 'border-sky-300 bg-sky-50 shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
          >
            <span className={`flex items-center gap-2 text-sm font-bold ${mode === item.id ? 'text-sky-700' : 'text-slate-800'}`}>{item.icon}{item.label}</span>
            <span className="mt-1 block text-xs leading-5 text-slate-500">{item.description}</span>
          </button>
        ))}
      </div>

      {mode === 'mortality' && (
        <section className="rounded-3xl border border-rose-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-rose-600">Death-review queue</p>
              <h3 className="mt-1 text-lg font-bold text-slate-950">Certificate completion is not review completion</h3>
              <p className="mt-1 text-sm text-slate-500">Close chronology, notification, modifiable factors, ownership, and follow-up gaps for every death.</p>
            </div>
            <span className="text-xs font-semibold text-slate-500">{deathReviews.filter((item) => item.review.status !== 'Complete').length} need action</span>
          </div>
          <div className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-100">
            {deathReviews.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No deceased records are present for this unit and data window.</p>
            ) : deathReviews.map(({ patient, review }) => (
              <div key={patient.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{patient.name}</p>
                  <p className="mt-1 text-xs text-slate-500">{review.gaps[0]?.title || 'Review complete'}{review.gaps[0] ? ` — ${review.gaps[0].action}` : ''}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${review.status === 'Complete' ? 'bg-emerald-50 text-emerald-700' : review.status === 'Ready for review' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>{review.status}</span>
                  <span className="text-xs font-bold text-slate-600">{review.completionPercentage}%</span>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">Use the existing death certificate workflow to open the record and enter the missing review fields. AI-generated text is assistance only and never closes a review by itself.</p>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">Current view</p><h3 className="mt-1 text-lg font-bold text-slate-950">{modeConfig.find((item) => item.id === mode)?.label}</h3></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{selectedUnit}</span></div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {mode === 'safety' && <>
              <Summary value={activeSignals} label="Records needing review" tone="rose" />
              <Summary value={overview.dataQuality.activeWithoutRecentObservation} label="Observation gaps" tone="amber" />
              <Summary value={overview.activePatients} label="Active patients" tone="indigo" />
              <Summary value={overview.admissions24h} label="Admissions, 24h" tone="emerald" />
            </>}
            {mode === 'quality' && overview.qualityIndicators.map((indicator) => <Summary key={indicator.id} value={indicator.percentage === null ? '—' : `${indicator.percentage}%`} label={indicator.label} tone="indigo" />)}
            {mode === 'capacity' && <>
              <Summary value={selectedOccupancy?.occupancyRate === null || selectedOccupancy?.occupancyRate === undefined ? '—' : `${selectedOccupancy.occupancyRate}%`} label="Current occupancy" tone="indigo" />
              <Summary value={overview.forecastAdmissionsNext24h ?? '—'} label="Baseline next 24h" tone="emerald" />
              <Summary value={overview.admissions7d} label="Admissions, 7 days" tone="amber" />
              <Summary value={overview.medianLengthOfStayDays ?? '—'} label="Median stay, days" tone="slate" />
            </>}
            {mode === 'mortality' && mortalityCards.map(([label, value]) => <Summary key={String(label)} value={value} label={String(label)} tone="rose" />)}
          </div>
          <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-xs leading-5 text-slate-600">
            <strong className="text-slate-800">Source note:</strong> Metrics use the selected unit's recorded patients, observations, outcomes, and configured capacity. Missing data is shown as a gap rather than silently estimated.
          </div>
        </section>

        <section className="rounded-3xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-sky-50 p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sky-700"><Sparkles className="h-5 w-5" /><h3 className="font-bold">AI interpretation</h3></div><p className="mt-1 text-sm text-slate-600">Use AI to turn the verified metrics into a short, reviewable improvement brief.</p></div><button type="button" onClick={generate} disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{loading ? 'Generating' : 'Generate'}</button></div>
          <div className="mt-5 rounded-2xl border border-white/80 bg-white/80 p-4"><p className="text-sm leading-6 text-slate-700">{brief?.executiveSummary || 'No AI interpretation generated yet. The deterministic metrics above remain available without AI.'}</p></div>
          {brief?.priorities && brief.priorities.length > 0 && <div className="mt-4 space-y-2">{brief.priorities.map((item, index) => <div key={`${item.title}-${index}`} className="rounded-2xl border border-white/80 bg-white/75 p-3"><p className="text-sm font-semibold text-slate-900">{item.title}</p><p className="mt-1 text-xs leading-5 text-slate-600">{item.reason}</p><p className="mt-1 text-xs font-semibold text-sky-700">Action: {item.action}</p></div>)}</div>}
          <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" onClick={copyBrief} disabled={!brief} className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 disabled:text-slate-400">{copied ? <ClipboardCheck className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}{copied ? 'Copied' : 'Copy brief'}</button><span className="text-[11px] text-slate-500">No patient identifiers are sent for aggregate interpretation.</span></div>
        </section>
      </div>
    </div>
  );
};

const Summary: React.FC<{ value: string | number; label: string; tone: 'rose' | 'amber' | 'indigo' | 'emerald' | 'slate' }> = ({ value, label, tone }) => {
  const classes = { rose: 'bg-rose-50 text-rose-700 border-rose-100', amber: 'bg-amber-50 text-amber-700 border-amber-100', indigo: 'bg-sky-50 text-sky-700 border-sky-100', emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100', slate: 'bg-sky-50/60 text-slate-700 border-sky-100' };
  return <div className={`rounded-2xl border p-3 ${classes[tone]}`}><p className="text-xl font-bold">{value}</p><p className="mt-1 text-[11px] font-semibold uppercase tracking-wide opacity-75">{label}</p></div>;
};

export default ReportsWorkspace;
