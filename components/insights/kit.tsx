/**
 * Small, shared building blocks for the Insights screens: status pills,
 * horizontal bar rows and the "where to focus" card. Plain divs, so they
 * render instantly, print well and never come out empty.
 */
import React from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Badge, Card, CardHeader, cn } from '../ui';
import type { Tone } from '../ui';
import type { Gap, Indicator, Pct, Status } from '../../services/insights/unitPerformance';
import { fmtPct } from '../../services/insights/unitPerformance';

export const STATUS_META: Record<Status, { tone: Tone; label: string; bar: string; text: string }> = {
  good: { tone: 'success', label: 'On target', bar: 'bg-success-500', text: 'text-success-700' },
  watch: { tone: 'warning', label: 'Watch', bar: 'bg-warning-500', text: 'text-warning-700' },
  act: { tone: 'critical', label: 'Act now', bar: 'bg-critical-500', text: 'text-critical-700' },
  none: { tone: 'neutral', label: 'Too few to judge', bar: 'bg-slate-400', text: 'text-ink' },
};

export const StatusBadge: React.FC<{ status: Status; className?: string }> = ({ status, className }) => (
  <Badge tone={STATUS_META[status].tone} dot className={className}>{STATUS_META[status].label}</Badge>
);

/** A titled content block. */
export const Section: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, description, icon, action, className, children }) => (
  <Card as="section" className={cn('min-w-0', className)}>
    <CardHeader title={title} description={description} icon={icon} action={action} />
    <div className="mt-4">{children}</div>
  </Card>
);

/** "12 of 140" under a percentage, so every rate shows its size. */
export const countOf = (p: Pct) => `${p.n.toLocaleString('en-IN')} of ${p.d.toLocaleString('en-IN')}`;

/**
 * Change against the previous period of the same length.
 * `better` says which direction is good for this measure.
 */
export const Delta: React.FC<{ now: number | null; before: number | null; better: 'up' | 'down' | 'neutral'; unit?: string; className?: string }> = ({
  now, before, better, unit = ' pts', className,
}) => {
  if (now === null || before === null) return <span className={cn('text-ink-subtle', className)}>No earlier figure</span>;
  const diff = now - before;
  if (Math.abs(diff) < 0.05) {
    return <span className={cn('inline-flex items-center gap-1 text-ink-subtle', className)}><Minus className="h-3.5 w-3.5" aria-hidden />Same as before</span>;
  }
  const good = better === 'up' ? diff > 0 : diff < 0;
  const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
  const colour = better === 'neutral' ? 'text-ink-muted' : good ? 'text-success-700' : 'text-critical-700';
  return (
    <span className={cn('inline-flex items-center gap-1 font-medium', colour, className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {diff > 0 ? '+' : '−'}{Math.abs(diff).toFixed(Math.abs(diff) < 10 ? 1 : 0)}{unit}
      <span className="font-normal text-ink-subtle">vs previous</span>
    </span>
  );
};

export interface BarRow {
  key: string;
  label: string;
  /** Bar length, on the same scale for every row. */
  value: number;
  /** Text at the end of the row, e.g. "12.5%". */
  display: string;
  /** Small text under the label, e.g. "4 of 32". */
  sub?: string;
  tone?: 'critical' | 'warning' | 'primary' | 'neutral' | 'success';
  /** Too few babies to be sure: drawn pale. */
  muted?: boolean;
}

const BAR_TONE: Record<NonNullable<BarRow['tone']>, string> = {
  critical: 'bg-critical-500',
  warning: 'bg-warning-500',
  primary: 'bg-primary-500',
  success: 'bg-success-500',
  neutral: 'bg-slate-400',
};

/** Horizontal bars with the label above and the value at the end: readable at 375 px. */
export const BarRows: React.FC<{ rows: BarRow[]; max?: number; empty?: string; className?: string }> = ({ rows, max, empty = 'Nothing to show yet.', className }) => {
  if (!rows.length) return <p className="text-sm text-ink-subtle">{empty}</p>;
  const top = Math.max(max ?? 0, ...rows.map((r) => r.value), 1e-9);
  return (
    <ul className={cn('space-y-3', className)}>
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={cn('min-w-0 truncate', r.muted ? 'text-ink-muted' : 'font-medium text-ink')}>{r.label}</span>
            <span className={cn('shrink-0 tabular-nums', r.muted ? 'text-ink-muted' : 'font-semibold text-ink')}>{r.display}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn('h-full rounded-full', BAR_TONE[r.tone ?? 'primary'], r.muted && 'opacity-35')}
              style={{ width: `${Math.max(r.value > 0 ? 2 : 0, (r.value / top) * 100)}%` }}
            />
          </div>
          {r.sub && <p className="mt-0.5 text-xs text-ink-subtle">{r.sub}</p>}
        </li>
      ))}
    </ul>
  );
};

/** One indicator in the scorecard: name, value, target and status. */
export const IndicatorRow: React.FC<{ indicator: Indicator }> = ({ indicator: i }) => {
  const meta = STATUS_META[i.status];
  // Occupancy is fine anywhere under 100%, so its change is not coloured.
  const better: 'up' | 'down' | 'neutral' = i.id === 'occupancy' ? 'neutral'
    : i.target?.direction === 'max' || i.id === 'mortality' || i.id === 'lama' || i.id === 'referral' ? 'down' : 'up';
  const value = i.rate.value;
  const barWidth = value === null ? 0 : Math.min(100, value);
  const targetPos = i.target && i.target.value <= 100 ? i.target.value : null;
  return (
    <li className="grid gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="font-medium text-ink">{i.label}</p>
          <StatusBadge status={i.status} />
        </div>
        <p className="mt-0.5 text-xs leading-snug text-ink-subtle">{i.definition}</p>
      </div>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className={cn('text-xl font-semibold tabular-nums', meta.text)}>{fmtPct(value, value !== null && value < 10 ? 1 : 0)}</span>
          <span className="truncate text-xs text-ink-subtle">
            {!i.rate.d ? (i.id === 'occupancy' ? 'Beds not set' : 'No records') : i.id === 'occupancy' ? `${countOf(i.rate)} bed-days` : countOf(i.rate)}
          </span>
        </div>
        <div className="relative mt-1.5 h-1.5 rounded-full bg-slate-100">
          <div className={cn('h-full rounded-full', meta.bar)} style={{ width: `${barWidth}%` }} />
          {targetPos !== null && (
            <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-ink" style={{ left: `calc(${targetPos}% - 1px)` }} title={`Target ${i.target!.label}`} />
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs">
          <span className="text-ink-subtle">Target {i.target ? i.target.label : '–'}</span>
          <Delta now={value} before={i.previous?.value ?? null} better={better} />
        </div>
      </div>
    </li>
  );
};

/** The top gaps, each with what to do and why. */
export const FocusList: React.FC<{ gaps: Gap[] }> = ({ gaps }) => (
  <ol className="space-y-3">
    {gaps.map((g, n) => (
      <li key={g.id} className={cn('rounded-lg border p-3.5', g.status === 'act' ? 'border-critical-200 bg-critical-50/50' : 'border-warning-200 bg-warning-50/50')}>
        <div className="flex items-start gap-3">
          <span
            className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white', g.status === 'act' ? 'bg-critical-600' : 'bg-warning-500')}
            aria-hidden
          >
            {n + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-snug text-ink">{g.title}</p>
            <p className="mt-1.5 text-sm leading-snug text-ink-muted"><span className="font-semibold text-primary-700">Do: </span>{g.action}</p>
            <p className="mt-1 text-xs leading-snug text-ink-subtle">{g.evidence}</p>
          </div>
        </div>
      </li>
    ))}
  </ol>
);
