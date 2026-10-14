import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import type { Insight } from '../../services/aiAnalysis/insights';
import type { Rag } from '../../services/aiAnalysis/targets';
import { RAG_LABEL } from '../../services/aiAnalysis/targets';
import type { Reliability } from '../../services/aiAnalysis/stats';

export const RAG_STYLE: Record<Rag, { chip: string; dot: string; text: string; bar: string }> = {
  red: { chip: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-600', text: 'text-red-700', bar: '#dc2626' },
  amber: { chip: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', text: 'text-amber-700', bar: '#d97706' },
  green: { chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-600', text: 'text-emerald-700', bar: '#059669' },
  grey: { chip: 'bg-slate-100 text-slate-600 ring-slate-200', dot: 'bg-slate-400', text: 'text-slate-600', bar: '#94a3b8' },
};

export const RagChip: React.FC<{ rag: Rag; label?: string }> = ({ rag, label }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${RAG_STYLE[rag].chip}`}>
    <span className={`h-1.5 w-1.5 rounded-full ${RAG_STYLE[rag].dot}`} aria-hidden />
    {label ?? RAG_LABEL[rag]}
  </span>
);

export const ReliabilityFlag: React.FC<{ reliability: Reliability }> = ({ reliability }) =>
  reliability === 'ok' ? null : (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200"
      title={reliability === 'insufficient' ? 'Too few cases to rely on' : 'Small numbers: interpret with care'}
    >
      <AlertTriangle className="h-3 w-3" aria-hidden />
      {reliability === 'insufficient' ? 'Too few cases' : 'Small numbers'}
    </span>
  );

export const Card: React.FC<{ title: string; subtitle?: string; children: React.ReactNode; right?: React.ReactNode; className?: string }> = ({
  title, subtitle, children, right, className = '',
}) => (
  <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
    <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </header>
    {children}
  </section>
);

const ROWS: Array<[keyof Insight, string]> = [
  ['what', 'What this shows'],
  ['why', 'Why it matters'],
  ['action', 'What to do'],
  ['who', 'Who should act'],
];

/** The explanation under every chart. */
export const InsightNote: React.FC<{ insight: Insight | null }> = ({ insight }) => {
  if (!insight) return null;
  return (
    <div className="mt-4 rounded-xl border border-sky-100 bg-sky-50/60 p-3 text-sm text-slate-700">
      <dl className="grid gap-2 sm:grid-cols-[9rem_1fr]">
        {ROWS.map(([key, label]) => (
          <React.Fragment key={key}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-sky-800">{label}</dt>
            <dd className="leading-snug">{insight[key]}</dd>
          </React.Fragment>
        ))}
      </dl>
      <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{insight.basis} These are links found in the data, not proof of cause.</span>
      </p>
      {insight.caution && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{insight.caution}</span>
        </p>
      )}
    </div>
  );
};

export const ComingNext: React.FC<{ step: number; title: string; points: string[] }> = ({ step, title, points }) => (
  <Card title={title} subtitle={`Being built in step ${step}`}>
    <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
      {points.map((p) => <li key={p}>{p}</li>)}
    </ul>
  </Card>
);
