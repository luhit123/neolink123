import React from 'react';

/** Local calendar date as YYYY-MM-DD (what <input type="date"> uses). */
export const todayIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface Props {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  /** Latest selectable date (default: today). */
  max?: string;
  className?: string;
}

const DateField: React.FC<{ label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }> = ({
  label, value, min, max, onChange,
}) => (
  <label className="block min-w-0 flex-1">
    <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
    <span className="relative block">
      <input
        type="date"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        style={{ colorScheme: 'light' }}
        className={`peer block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 ${
          value ? 'text-slate-900' : 'text-transparent focus:text-slate-900'}`}
      />
      {/* iPhones show an empty date box as blank and computers show "dd/mm/yyyy"; both get a clear prompt. */}
      {!value && (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-slate-500 peer-focus:hidden">Select date</span>
      )}
    </span>
  </label>
);

/**
 * From / To date fields that work on phones: full width, readable in any
 * phone theme, and the "To" date can never be before "From".
 */
const DateRangeFields: React.FC<Props> = ({ from, to, onChange, max = todayIso(), className = '' }) => (
  <div className={`flex flex-col gap-2 sm:flex-row ${className}`}>
    <DateField
      label="From"
      value={from}
      max={to || max}
      onChange={(v) => onChange(v, to && v && to < v ? v : to)}
    />
    <DateField
      label="To"
      value={to}
      min={from || undefined}
      max={max}
      onChange={(v) => onChange(from && v && v < from ? v : from, v)}
    />
  </div>
);

export default DateRangeFields;
