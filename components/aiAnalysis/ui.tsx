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

// ------------------------------------------------------------------ concise layout pieces

/** A chart panel: title, one-line subtitle, the chart, and a short takeaway. */
export const Panel: React.FC<{ title: string; subtitle?: string; right?: React.ReactNode; insight?: Insight | null; children: React.ReactNode; className?: string }> = ({
  title, subtitle, right, insight, children, className = '',
}) => (
  // min-w-0: a wide table inside scrolls within the panel instead of stretching the page.
  <section className={`flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.18)] sm:p-5 ${className}`}>
    <header className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </header>
    <div className="flex-1">{children}</div>
    {insight && <Takeaway insight={insight} />}
  </section>
);

/** One-line takeaway, what to do and who acts; the full explanation folds away. */
export const Takeaway: React.FC<{ insight: Insight; bare?: boolean }> = ({ insight, bare = false }) => {
  const [open, setOpen] = React.useState(false);
  // Flag only real data problems (small numbers, missing records); general reminders stay in the detail.
  const flag = insight.caution && /too few|small numbers|missing|not recorded|no known cause/i.test(insight.caution);
  return (
    <div className={`text-sm ${bare ? '' : 'mt-4 border-t border-slate-100 pt-3'}`}>
      <p className="font-medium leading-snug text-slate-800">{insight.headline ?? insight.what}</p>
      <p className="mt-1.5 text-[13px] leading-snug text-slate-600">
        <span className="font-semibold text-sky-700">Do: </span>{insight.action}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{insight.who.replace(/\.$/, '')}</span>
        {flag && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800" title={insight.caution}>
            <AlertTriangle className="h-3 w-3" aria-hidden /> Small numbers
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="ml-auto text-[12px] font-medium text-sky-700 hover:text-sky-900"
        >
          {open ? 'Less' : 'More detail'}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-1.5 rounded-xl bg-slate-50 p-3 text-[13px] leading-snug text-slate-600">
          {insight.headline && <p>{insight.what}</p>}
          <p><span className="font-semibold text-slate-700">Why it matters: </span>{insight.why}</p>
          {insight.caution && <p className="text-amber-800">{insight.caution}</p>}
          <p className="text-xs text-slate-500">{insight.basis} Links in the data, not proof of cause.</p>
        </div>
      )}
    </div>
  );
};

/** Big number tile for the top row. */
export const Stat: React.FC<{ label: string; value: string; hint?: string; tone?: Rag | 'neutral'; bar?: number; children?: React.ReactNode }> = ({
  label, value, hint, tone = 'neutral', bar, children,
}) => {
  const color = tone === 'neutral' ? 'text-slate-900' : RAG_STYLE[tone].text;
  const barColor = tone === 'neutral' ? '#0284c7' : RAG_STYLE[tone].bar;
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-[26px] font-bold leading-none tabular-nums sm:text-3xl ${color}`}>{value}</p>
      {bar !== undefined && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, bar))}%`, background: barColor }} />
        </div>
      )}
      {children}
      {hint && <p className="mt-2 text-[11px] leading-tight text-slate-500">{hint}</p>}
    </div>
  );
};

/**
 * "Forest" chart: for each risk factor, the dot is how many times the risk
 * rises and the line is the 95% range. Log scale, 1 = no difference.
 */
export const RiskForest: React.FC<{
  rows: Array<{ id: string; label: string; rr: number; low: number; high: number; detail?: string; muted?: boolean }>;
  footnote?: string;
}> = ({ rows, footnote = 'Dot = how many times the risk of death rises · line = 95% range · 1× = no difference' }) => {
  if (!rows.length) return null;
  const maxHigh = Math.min(50, Math.max(10, ...rows.map((r) => r.high)));
  const min = 0.5;
  const pos = (v: number) => (Math.log(Math.max(min, Math.min(maxHigh, v)) / min) / Math.log(maxHigh / min)) * 100;
  const ticks = [1, 2, 5, 10, 20, 50].filter((t) => t <= maxHigh);
  return (
    <div>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.id} title={r.detail}>
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className={`truncate font-medium ${r.muted ? 'text-slate-500' : 'text-slate-800'}`}>{r.label}</span>
              <span className={`shrink-0 tabular-nums font-semibold ${r.muted ? 'text-slate-400' : r.rr >= 1 ? 'text-red-700' : 'text-emerald-700'}`}>{r.rr.toFixed(1)}×</span>
            </div>
            <div className="relative mt-1 h-3">
              <div className="absolute inset-y-1/2 left-0 right-0 h-px bg-slate-200" />
              <div className="absolute top-0 h-3 w-px bg-slate-400" style={{ left: `${pos(1)}%` }} />
              <div className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${r.muted ? 'bg-slate-200' : 'bg-red-200'}`} style={{ left: `${pos(r.low)}%`, width: `${Math.max(1, pos(r.high) - pos(r.low))}%` }} />
              <div className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${r.muted ? 'bg-slate-400' : 'bg-red-600'}`} style={{ left: `${pos(r.rr)}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <div className="relative mt-2 h-4 text-[10px] text-slate-400">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${pos(t)}%` }}>{t}×</span>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{footnote}</p>
    </div>
  );
};

/**
 * Heat table: counts shaded by size, rows and columns totalled.
 * Scrolls sideways inside its panel on narrow screens.
 */
export const HeatTable: React.FC<{
  columns: string[];
  rows: Array<{ key: string; label: string; counts: number[]; total: number }>;
  columnTotals: number[];
  total: number;
}> = ({ columns, rows, columnTotals, total }) => {
  const max = Math.max(1, ...rows.flatMap((r) => r.counts));
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[460px] border-separate border-spacing-1 text-center text-[12px]">
        <thead>
          <tr>
            <th className="sticky left-0 bg-white" />
            {columns.map((c) => <th key={c} className="px-1 pb-1 align-bottom text-[11px] font-medium leading-tight text-slate-500">{c}</th>)}
            <th className="px-1 pb-1 align-bottom text-[11px] font-semibold text-slate-600">All</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th className="sticky left-0 max-w-[9rem] truncate bg-white pr-2 text-left font-medium text-slate-700" title={r.label}>{r.label}</th>
              {r.counts.map((n, i) => (
                <td
                  key={i}
                  className="rounded-md py-1.5 tabular-nums"
                  style={{
                    background: n ? `rgba(220, 38, 38, ${0.08 + 0.72 * (n / max)})` : '#f8fafc',
                    color: n / max > 0.55 ? '#fff' : n ? '#7f1d1d' : '#cbd5e1',
                    fontWeight: n ? 600 : 400,
                  }}
                >
                  {n || '·'}
                </td>
              ))}
              <td className="rounded-md bg-slate-100 py-1.5 font-semibold tabular-nums text-slate-700">{r.total}</td>
            </tr>
          ))}
          <tr>
            <th className="sticky left-0 bg-white pr-2 text-left font-semibold text-slate-600">All deaths</th>
            {columnTotals.map((n, i) => <td key={i} className="rounded-md bg-slate-100 py-1.5 font-semibold tabular-nums text-slate-700">{n}</td>)}
            <td className="rounded-md bg-slate-800 py-1.5 font-semibold tabular-nums text-white">{total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
