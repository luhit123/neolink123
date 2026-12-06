/**
 * Small controls for quick data entry: tap a choice, tap again to clear.
 * Empty always means "not known".
 */
import React, { useId } from 'react';
import { cn } from '../ui';

export interface ChipOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
}

const chipClass = (active: boolean) => cn(
  'inline-flex min-h-[36px] items-center justify-center rounded-full border px-3 text-sm font-medium transition-colors',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-1',
  active
    ? 'border-primary-600 bg-primary-600 text-white'
    : 'border-line bg-surface text-ink-muted hover:border-slate-300 hover:text-ink',
);

/** One choice from a few; tapping the chosen one clears it. */
export function Chips<T extends string | number>({
  options, value, onChange, label,
}: {
  options: ChipOption<T>[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(active ? undefined : o.value)}
            className={chipClass(active)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Several choices. `noneLabel` adds a "none of these" chip, stored as an
 * empty list (answered: none), different from no answer (undefined).
 */
export function MultiChips<T extends string>({
  options, value, onChange, label, noneLabel,
}: {
  options: ChipOption<T>[];
  value: T[] | undefined;
  onChange: (value: T[] | undefined) => void;
  label: string;
  noneLabel?: string;
}) {
  const none = Array.isArray(value) && value.length === 0;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const active = !!value?.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              const next = active ? (value ?? []).filter((v) => v !== o.value) : [...(value ?? []), o.value];
              onChange(next.length ? next : undefined);
            }}
            className={chipClass(active)}
          >
            {o.label}
          </button>
        );
      })}
      {noneLabel && (
        <button type="button" aria-pressed={none} onClick={() => onChange(none ? undefined : [])} className={chipClass(none)}>
          {noneLabel}
        </button>
      )}
    </div>
  );
}

const YES_NO: ChipOption<'yes' | 'no'>[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];

export const YesNo: React.FC<{ value: boolean | undefined; onChange: (v: boolean | undefined) => void; label: string }> = ({ value, onChange, label }) => (
  <Chips
    label={label}
    options={YES_NO}
    value={value === undefined ? undefined : value ? 'yes' : 'no'}
    onChange={(v) => onChange(v === undefined ? undefined : v === 'yes')}
  />
);

/** A number with its unit after it; empty is undefined. */
export const NumberInput: React.FC<{
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  unit?: string;
  label: string;
  step?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
}> = ({ value, onChange, unit, label, step = '1', min, max, placeholder, className }) => (
  <div className={cn('flex h-10 w-full max-w-[11rem] items-center overflow-hidden rounded-lg border border-line bg-surface focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-100', className)}>
    <input
      type="number"
      inputMode={step === '1' ? 'numeric' : 'decimal'}
      aria-label={label}
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      value={value === undefined || value === null || !Number.isFinite(value) ? '' : value}
      onChange={(e) => {
        const raw = e.target.value.trim();
        if (raw === '') return onChange(undefined);
        const n = Number(raw);
        onChange(Number.isFinite(n) ? n : undefined);
      }}
      className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none"
    />
    {unit && <span className="shrink-0 pr-3 text-sm text-ink-subtle">{unit}</span>}
  </div>
);

/** A question: label (and hint) with its control; stacks on phones. */
export const Question: React.FC<{
  label: string;
  hint?: React.ReactNode;
  answered?: boolean;
  inline?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, answered, inline, children }) => {
  const id = useId();
  return (
    <div className={cn('py-2.5', inline && 'sm:flex sm:items-start sm:justify-between sm:gap-4')} aria-labelledby={id} role="group">
      <div className="min-w-0 sm:flex-1">
        <p id={id} className="flex items-center gap-1.5 text-sm font-medium text-ink">
          {answered !== undefined && (
            <span aria-hidden="true" className={cn('inline-block h-1.5 w-1.5 shrink-0 rounded-full', answered ? 'bg-success-500' : 'bg-slate-300')} />
          )}
          {label}
        </p>
        {hint && <p className="mt-0.5 text-xs text-ink-subtle">{hint}</p>}
      </div>
      <div className={cn('mt-1.5', inline && 'sm:mt-0 sm:shrink-0')}>{children}</div>
    </div>
  );
};
