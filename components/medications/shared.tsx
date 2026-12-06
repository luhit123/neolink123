/** Small pieces shared by the medication chart and its dialogs. */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Info, OctagonAlert, Search } from 'lucide-react';
import { cn, Input } from '../ui';
import type { ChartAlert, DoseCheck } from '../../services/medications/doseCheck';
import { CLASS_META, FORMULARY, FormularyDrug, lookupDrug } from '../../services/medications/formulary';

/** One line under a dose: what it comes to for the baby, and whether it is in range. */
export const DoseCheckLine: React.FC<{ check: DoseCheck; className?: string; compact?: boolean }> = ({ check, className, compact }) => {
  const bad = check.status === 'high' || check.status === 'low';
  const severe = check.status === 'very-high' || check.status === 'very-low';
  if (!check.forBaby && check.status === 'unchecked') return null;
  return (
    <div className={cn('space-y-0.5 text-xs leading-snug', className)}>
      {check.forBaby && <p className="text-ink-muted">= {check.forBaby}</p>}
      {check.status === 'ok' && !compact && (
        <p className="flex items-center gap-1 text-success-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Within the usual {check.range}
        </p>
      )}
      {(bad || severe) && (
        <p className={cn('flex items-start gap-1 font-medium', severe ? 'text-critical-700' : 'text-warning-800')}>
          {severe ? <OctagonAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />}
          <span>{check.message}</span>
        </p>
      )}
    </div>
  );
};

const ALERT_STYLE = {
  critical: { box: 'border-critical-200 bg-critical-50', title: 'text-critical-800', Icon: OctagonAlert, icon: 'text-critical-600' },
  warning: { box: 'border-warning-200 bg-warning-50', title: 'text-warning-900', Icon: AlertTriangle, icon: 'text-warning-600' },
  info: { box: 'border-primary-100 bg-primary-50', title: 'text-primary-900', Icon: Info, icon: 'text-primary-600' },
} as const;

export const AlertList: React.FC<{ alerts: ChartAlert[]; className?: string }> = ({ alerts, className }) => {
  if (!alerts.length) return null;
  return (
    <ul className={cn('space-y-2', className)} aria-label="Safety checks">
      {alerts.map((a) => {
        const s = ALERT_STYLE[a.tone];
        return (
          <li key={a.id} className={cn('flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm', s.box)} role={a.tone === 'critical' ? 'alert' : undefined}>
            <s.Icon className={cn('mt-0.5 h-4 w-4 shrink-0', s.icon)} aria-hidden />
            <div className="min-w-0">
              <p className={cn('font-semibold', s.title)}>{a.title}</p>
              <p className="mt-0.5 text-ink-muted">{a.detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

/** Drug name field that suggests from the built-in formulary; any name can be typed. */
export const DrugPicker: React.FC<{
  value: string;
  onChange: (name: string, drug?: FormularyDrug) => void;
  id?: string;
  autoFocus?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}> = ({ value, onChange, id, autoFocus, ...aria }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [];
    return FORMULARY
      .map((d) => {
        const names = [d.name, ...d.aliases].map((n) => n.toLowerCase());
        const rank = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(q)) ? 1 : -1;
        return { d, rank };
      })
      .filter((x) => x.rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.d.name.localeCompare(b.d.name))
      .slice(0, 8)
      .map((x) => x.d);
  }, [value]);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const choose = (d: FormularyDrug) => {
    onChange(d.name, d);
    setOpen(false);
  };
  const exact = lookupDrug(value);
  const showList = open && matches.length > 0 && !(matches.length === 1 && matches[0].name === value);

  return (
    <div ref={boxRef} className="relative">
      <Input
        id={id}
        {...aria}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder="Start typing, e.g. amikacin"
        leadingIcon={<Search className="h-4 w-4" />}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value, lookupDrug(e.target.value));
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); choose(matches[active]); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {showList && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-white py-1 shadow-lg">
          {matches.map((d, i) => (
            <li
              key={d.id}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => { e.preventDefault(); choose(d); }}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm', i === active ? 'bg-primary-50' : '')}
            >
              <span className="min-w-0 truncate font-medium text-ink">{d.name}</span>
              <span className="shrink-0 text-xs text-ink-subtle">{CLASS_META[d.cls].label}</span>
            </li>
          ))}
        </ul>
      )}
      {value.trim().length > 2 && !exact && !showList && (
        <p className="mt-1 text-xs text-ink-subtle">Not in the built-in list: dose checks will not run for this drug.</p>
      )}
    </div>
  );
};

/** Checkbox drawn by us: the app resets native checkbox appearance. */
export const TickBox: React.FC<{ id: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; className?: string }> = ({ id, checked, disabled, onChange, className }) => (
  <label htmlFor={id} className={cn('relative inline-flex shrink-0', disabled ? 'cursor-not-allowed' : 'cursor-pointer', className)}>
    <input id={id} type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span
      aria-hidden
      className={cn(
        'flex h-5 w-5 items-center justify-center rounded-md border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-2',
        checked ? 'border-primary-600 bg-primary-600 text-white' : 'border-line-strong bg-white',
        disabled && 'opacity-40',
      )}
    >
      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
  </label>
);
