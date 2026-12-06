/**
 * Add or edit one medication order. Knows the built-in formulary: picking a
 * drug fills its usual route and frequency and offers its usual doses; the
 * dose is checked live and shown as the amount for this baby.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CircleStop, Sun, Trash2 } from 'lucide-react';
import type { Medication } from '../../types';
import { Button, Dialog, Field, Input, Select, cn } from '../ui';
import { confirmDialog } from '../../utils/confirmDialog';
import { checkDose, DoseContext, fmt } from '../../services/medications/doseCheck';
import { FREQUENCIES, FormularyDrug, ROUTES, lookupDrug, normalizeFrequency } from '../../services/medications/formulary';
import { DoseCheckLine, DrugPicker } from './shared';

const QUICK_PICKS = ['Double surface phototherapy', 'Single surface phototherapy', 'Ampicillin', 'Gentamicin', 'Amikacin', 'Caffeine citrate', 'IV fluids', 'Vitamin K'];

const toLocalInput = (iso?: string) => {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

export interface OrderDialogResult {
  medication: Medication;
  /** For edits: the order was stopped or deleted instead. */
  action: 'save' | 'stop' | 'delete';
}

export const MedicationOrderDialog: React.FC<{
  open: boolean;
  /** The order being edited, or null to add a new one. */
  editing: Medication | null;
  doseContext: DoseContext;
  who: string;
  onClose: () => void;
  onDone: (result: OrderDialogResult) => void;
}> = ({ open, editing, doseContext, who, onClose, onDone }) => {
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [route, setRoute] = useState('IV');
  const [frequency, setFrequency] = useState('q12h');
  const [indication, setIndication] = useState('');
  const [start, setStart] = useState('');
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setDose(editing?.dose ?? '');
    setRoute(editing?.route ?? 'IV');
    setFrequency(normalizeFrequency(editing?.frequency) ?? editing?.frequency ?? 'q12h');
    setIndication(editing?.indication ?? '');
    setStart(toLocalInput(editing?.startDate));
    setTried(false);
  }, [open, editing]);

  const drug = lookupDrug(name);
  const check = useMemo(() => checkDose({ name, dose, route, frequency }, doseContext), [name, dose, route, frequency, doseContext]);
  const needsDose = !drug?.noDose;
  const nameError = tried && !name.trim() ? 'Enter the drug name.' : undefined;
  const doseError = tried && needsDose && !dose.trim() ? 'Enter the dose, e.g. 50 mg/kg.' : undefined;

  const pickDrug = (nextName: string, d?: FormularyDrug) => {
    setName(nextName);
    if (!d || editing) return;
    setRoute(d.routes[0] ?? route);
    setFrequency(d.frequencies[0] ?? frequency);
    if (d.noDose) setDose('');
  };

  const routeOptions = ROUTES.some((r) => r.value === route) || !route ? ROUTES : [...ROUTES, { value: route, label: route }];
  const freqOptions = FREQUENCIES.some((f) => f.value === frequency) || !frequency ? FREQUENCIES : [...FREQUENCIES, { value: frequency, label: frequency, perDay: null }];

  const save = async () => {
    setTried(true);
    if (!name.trim() || (needsDose && !dose.trim())) return;
    if (check.status === 'very-high' || check.status === 'very-low') {
      const ok = await confirmDialog({
        title: 'Save this dose?',
        message: `${check.message} Save only if you have double-checked it.`,
        confirmLabel: 'Save anyway',
        tone: 'danger',
      });
      if (!ok) return;
    }
    const now = new Date().toISOString();
    const startIso = start ? new Date(start).toISOString() : now;
    const base: Medication = {
      ...(editing ?? {}),
      name: name.trim(),
      dose: dose.trim() || (drug?.noDose ? 'As per protocol' : ''),
      route,
      frequency,
      startDate: startIso,
      ...(indication.trim() ? { indication: indication.trim() } : { indication: undefined }),
    };
    if (editing) {
      const changed = [
        editing.dose !== base.dose ? `dose ${editing.dose || '—'} → ${base.dose}` : '',
        (editing.route ?? '') !== route ? `route ${editing.route || '—'} → ${route}` : '',
        (normalizeFrequency(editing.frequency) ?? '') !== frequency ? `frequency ${editing.frequency || '—'} → ${frequency}` : '',
        editing.name !== base.name ? `name ${editing.name} → ${base.name}` : '',
      ].filter(Boolean).join(', ');
      onDone({
        action: 'save',
        medication: {
          ...base,
          lastUpdatedBy: who,
          lastUpdatedAt: now,
          history: changed ? [...(editing.history || []), { at: now, by: who, change: changed }] : editing.history,
        },
      });
    } else {
      onDone({
        action: 'save',
        medication: { ...base, isActive: true, isCustom: !drug, addedBy: who, addedAt: now, source: 'manual' },
      });
    }
  };

  const stop = async () => {
    if (!editing) return;
    const ok = await confirmDialog({ title: `Stop ${editing.name}?`, message: 'It moves to the stopped list with the time and your name.', confirmLabel: 'Stop drug', tone: 'danger' });
    if (!ok) return;
    const now = new Date().toISOString();
    onDone({ action: 'stop', medication: { ...editing, isActive: false, stopDate: now, stoppedAt: now, stoppedBy: who } });
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await confirmDialog({
      title: `Delete this ${editing.name} entry?`,
      message: 'Only for an entry made in error. To end a drug that was given, use Stop instead so the record stays.',
      confirmLabel: 'Delete entry',
      tone: 'danger',
    });
    if (ok) onDone({ action: 'delete', medication: editing });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${editing.name}` : 'Add a drug'}
      description={editing ? 'Changes are recorded with your name and the time.' : 'Pick from the list for dose checks, or type any name.'}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{editing ? 'Save changes' : 'Add to chart'}</Button>
        </>
      )}
    >
      <div className="space-y-4 px-5 py-4">
        {!editing && !name && (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-subtle">Common</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_PICKS.map((n) => {
                const d = lookupDrug(n);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => pickDrug(d?.name ?? n, d)}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors',
                      d?.cls === 'phototherapy' ? 'border-warning-200 bg-warning-50 text-warning-900 hover:bg-warning-100' : 'border-line-strong bg-white text-ink hover:bg-surface-muted',
                    )}
                  >
                    {d?.cls === 'phototherapy' && <Sun className="h-3.5 w-3.5" aria-hidden />}
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <Field label="Drug or treatment" required error={nameError}>
          {(p) => <DrugPicker {...p} value={name} onChange={pickDrug} autoFocus={!editing} />}
        </Field>

        {drug && (drug.usual || drug.caution) && (
          <div className="rounded-lg bg-surface-muted px-3 py-2.5 text-sm">
            {drug.usual && <p className="text-ink"><span className="font-medium">Usual newborn dose:</span> {drug.usual}</p>}
            {drug.caution && (
              <p className="mt-1 flex items-start gap-1.5 text-warning-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {drug.caution}
              </p>
            )}
          </div>
        )}

        {needsDose && (
          <Field label="Dose" required error={doseError} hint={!doseError && !check.forBaby && !dose ? 'Per kg when you can, e.g. 50 mg/kg or 10 mcg/kg/min.' : undefined}>
            {(p) => (
              <div className="space-y-2">
                <Input {...p} value={dose} onChange={(e) => setDose(e.target.value)} placeholder="e.g. 50 mg/kg" inputMode="text" className="font-mono" />
                {drug?.quickDoses && drug.quickDoses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {drug.quickDoses.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setDose(q)}
                        className={cn('h-8 rounded-md border px-2.5 font-mono text-xs font-medium', dose === q ? 'border-primary-500 bg-primary-50 text-primary-800' : 'border-line-strong bg-white text-ink-muted hover:bg-surface-muted')}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                <DoseCheckLine check={check} />
              </div>
            )}
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Route">
            {(p) => (
              <Select {...p} value={route} onChange={(e) => setRoute(e.target.value)}>
                {routeOptions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Frequency">
            {(p) => (
              <Select {...p} value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                {freqOptions.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </Select>
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Started">
            {(p) => <Input {...p} type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="Reason (optional)">
            {(p) => <Input {...p} value={indication} onChange={(e) => setIndication(e.target.value)} placeholder="e.g. Suspected sepsis" />}
          </Field>
        </div>

        {editing && editing.history && editing.history.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-ink-subtle">Changes</p>
            <ul className="space-y-1 text-xs text-ink-muted">
              {editing.history.slice(-5).reverse().map((h) => (
                <li key={h.at + h.change}>
                  {new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {h.by}: {h.change}
                </li>
              ))}
            </ul>
          </div>
        )}

        {editing && editing.isActive !== false && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant="danger-outline" size="sm" leadingIcon={<CircleStop className="h-4 w-4" />} onClick={stop}>Stop drug</Button>
            <Button variant="ghost" size="sm" leadingIcon={<Trash2 className="h-4 w-4" />} onClick={remove}>Delete entry made in error</Button>
          </div>
        )}
        {doseContext.weightKg && (
          <p className="text-xs text-ink-subtle">Dose amounts use {fmt(doseContext.weightKg)} kg.</p>
        )}
      </div>
    </Dialog>
  );
};

export default MedicationOrderDialog;
