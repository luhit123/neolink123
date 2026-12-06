import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from './cn';

/** Page title block: optional back button, eyebrow, title, subtitle and actions; tabs/filters go in children. */
export const PageHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, eyebrow, onBack, backLabel = 'Back', actions, children, className }) => (
  <div className={cn('space-y-4', className)}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 items-start gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
            className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-slate-100 hover:text-ink"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <div className="min-w-0 pt-0.5">
          {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.08em] text-primary-700">{eyebrow}</p>}
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </div>
);

/** Standard content width + padding for shell pages. */
export const PageContainer: React.FC<{ children: React.ReactNode; className?: string; width?: 'default' | 'wide' | 'narrow' }> = ({ children, className, width = 'default' }) => (
  <div
    className={cn(
      'mx-auto w-full px-4 py-4 sm:px-6 sm:py-6 lg:px-8',
      width === 'wide' ? 'max-w-[1440px]' : width === 'narrow' ? 'max-w-3xl' : 'max-w-7xl',
      className,
    )}
  >
    {children}
  </div>
);

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className }) => (
  <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
    {icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">{icon}</div>}
    <p className="text-base font-semibold text-ink">{title}</p>
    {description && <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  count?: number;
}

/** Mutually exclusive choice (unit, view, period). 44 px tall; scrolls sideways if it must. */
export function SegmentedControl<T extends string>({
  options, value, onChange, ariaLabel, fullWidth, size = 'md', className,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'scrollbar-hide inline-flex max-w-full gap-0.5 overflow-x-auto rounded-lg bg-slate-100 p-0.5',
        fullWidth && 'flex w-full',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 font-semibold transition-colors',
              size === 'md' ? 'h-10 text-sm' : 'h-8 text-xs',
              fullWidth && 'flex-1',
              active ? 'bg-white text-ink shadow-sm ring-1 ring-line' : 'text-ink-muted hover:text-ink',
            )}
          >
            {opt.label}
            {typeof opt.count === 'number' && (
              <span className={cn('rounded-full px-1.5 text-xs font-semibold tabular-nums', active ? 'bg-primary-50 text-primary-700' : 'bg-white/70 text-ink-subtle')}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Underlined section tabs for a page (Admin, patient record). */
export function Tabs<T extends string>({
  tabs, value, onChange, ariaLabel, className,
}: {
  tabs: Array<{ value: T; label: React.ReactNode; badge?: number }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('scrollbar-hide -mb-px flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              'relative inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3 text-sm font-semibold transition-colors',
              active ? 'text-primary-700' : 'text-ink-muted hover:text-ink',
            )}
          >
            {tab.label}
            {tab.badge ? (
              <span className="rounded-full bg-critical-600 px-1.5 text-[11px] font-bold leading-5 text-white">{tab.badge}</span>
            ) : null}
            <span aria-hidden="true" className={cn('absolute inset-x-2 bottom-0 h-0.5 rounded-full', active ? 'bg-primary-600' : 'bg-transparent')} />
          </button>
        );
      })}
    </div>
  );
}

type StatTone = 'primary' | 'success' | 'warning' | 'critical' | 'neutral' | 'info';
const STAT_ICON: Record<StatTone, string> = {
  primary: 'bg-primary-50 text-primary-700',
  success: 'bg-success-50 text-success-700',
  warning: 'bg-warning-50 text-warning-700',
  critical: 'bg-critical-50 text-critical-700',
  neutral: 'bg-slate-100 text-slate-600',
  info: 'bg-teal-50 text-teal-700',
};

/** KPI tile: label, big number, optional hint. Clickable when onClick is given. */
export const StatTile: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StatTone;
  hint?: React.ReactNode;
  onClick?: () => void;
  emphasis?: boolean;
  className?: string;
}> = ({ label, value, icon, tone = 'primary', hint, onClick, emphasis, className }) => {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="line-clamp-2 text-sm font-medium leading-snug text-ink-muted">{label}</p>
        {icon && <span className={cn('hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:flex', STAT_ICON[tone])}>{icon}</span>}
      </div>
      <p className={cn('mt-2 font-semibold tabular-nums tracking-tight text-ink', emphasis ? 'text-3xl' : 'text-2xl sm:text-[1.75rem]')}>{value}</p>
      {hint && <p className="mt-0.5 line-clamp-2 text-xs text-ink-subtle">{hint}</p>}
    </>
  );
  const base = cn('block w-full rounded-xl border border-line bg-surface p-4 text-left shadow-xs', className);
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(base, 'transition-colors hover:border-primary-200 hover:bg-primary-50/40')}>
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  );
};

/** Consistent loading state for lazy pages and data fetches. */
export const PageLoader: React.FC<{ label?: string; fullScreen?: boolean; className?: string }> = ({ label = 'Loading…', fullScreen, className }) => (
  <div
    role="status"
    aria-live="polite"
    className={cn('flex flex-col items-center justify-center gap-3 text-ink-muted', fullScreen ? 'min-h-[var(--screen-h)] bg-canvas' : 'py-24', className)}
  >
    <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary-100 border-t-primary-600" />
    <p className="text-sm font-medium">{label}</p>
  </div>
);
