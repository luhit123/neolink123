/**
 * The patient's medication chart (Meds tab).
 *
 * - Active orders grouped by class, each with dose, what it comes to for this
 *   baby, the usual-range check, route, frequency, dosing times and day of
 *   therapy.
 * - Safety checks across the chart (combinations to avoid in newborns,
 *   duplicates, doses outside range, missing details, 48-hour antibiotic review).
 * - AI: dictate orders, and orders found in recent clinical notes, both
 *   reviewed by the clinician before anything changes.
 */
import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Clock, FileText, Mic, Pencil, Pill, Plus, Sparkles, Sun } from 'lucide-react';
import type { Medication, Patient } from '../../types';
import { Unit } from '../../types';
import { Alert, Badge, Button, Card, EmptyState, IconButton, cn } from '../ui';
import { chartAlerts, checkDose, dayOfTherapy, DoseContext, latestWeight, fmt } from '../../services/medications/doseCheck';
import { CLASS_META, DrugClass, classOf, doseTimes, frequencyLabel, lookupDrug } from '../../services/medications/formulary';
import { markNotesReviewed, pendingNoteOrders, readNotesReviewedAt, subscribeNotesReviewed } from '../../services/medications/noteOrders';
import { AIOrdersDialog, AIOrdersSource } from './AIOrdersDialog';
import { MedicationOrderDialog, OrderDialogResult } from './MedicationOrderDialog';
import { AlertList, DoseCheckLine } from './shared';

export interface MedicationChartProps {
  medications: Medication[];
  onUpdate: (medications: Medication[]) => void;
  userRole: string;
  userName?: string;
  userEmail?: string;
  readOnly?: boolean;
  /** The patient, for weight, unit and notes. Without it dose amounts and note reading are off. */
  patient?: Patient;
  // Older props, still accepted.
  patientName?: string;
  patientAge?: string;
  patientUnit?: string;
}

const fmtWhen = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const nextTime = (times: string[], now = new Date()): string | null => {
  const clock = times.filter((t) => /^\d\d:\d\d$/.test(t));
  if (!clock.length) return null;
  const mins = now.getHours() * 60 + now.getMinutes();
  return clock.find((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) > mins) ?? clock[0];
};

const ROUTE_TONE: Record<string, 'primary' | 'success' | 'info' | 'neutral'> = { IV: 'primary', IM: 'info', PO: 'success', OG: 'success', NG: 'success' };

export const MedicationChart: React.FC<MedicationChartProps> = ({
  medications, onUpdate, userRole, userName, userEmail, readOnly = false, patient, patientUnit,
}) => {
  const who = userName || userEmail || userRole;
  const [editing, setEditing] = useState<{ index: number | null } | null>(null);
  const [aiSource, setAiSource] = useState<AIOrdersSource | null>(null);
  const [showStopped, setShowStopped] = useState(false);
  const [notice, setNotice] = useState('');
  const reviewedAt = useSyncExternalStore(subscribeNotesReviewed, () => readNotesReviewedAt(patient?.id));

  const unit = patient?.unit ?? patientUnit;
  const newborn = unit === Unit.NICU || unit === Unit.SNCU || unit === 'NICU' || unit === 'SNCU';
  const weight = useMemo(() => latestWeight(patient), [patient]);
  const doseContext: DoseContext = useMemo(() => ({ weightKg: weight?.kg ?? null, newborn }), [weight, newborn]);

  const rows = useMemo(() => medications.map((m, index) => ({ m, index })), [medications]);
  const active = rows.filter(({ m }) => m.isActive !== false);
  const stopped = rows
    .filter(({ m }) => m.isActive === false)
    .sort((a, b) => new Date(b.m.stopDate || 0).getTime() - new Date(a.m.stopDate || 0).getTime());

  const groups = useMemo(() => {
    const g = new Map<DrugClass, typeof active>();
    active.forEach((r) => {
      const c = classOf(r.m.name);
      g.set(c, [...(g.get(c) || []), r]);
    });
    return [...g.entries()].sort((a, b) => CLASS_META[a[0]].order - CLASS_META[b[0]].order);
  }, [active]);

  const jaundice = /jaundice|hyperbilirubin/i.test(patient?.diagnosis || '');
  const alerts = useMemo(
    () => chartAlerts(medications, { newborn, weightKg: weight?.kg ?? null, jaundice }),
    [medications, newborn, weight, jaundice],
  );

  // Orders written in recent notes that the chart does not show yet (read on the device; AI on review).
  const fromNotes = useMemo(
    () => (readOnly ? null : pendingNoteOrders(patient, medications, reviewedAt)),
    [patient, medications, reviewedAt, readOnly],
  );

  const onOrderDone = ({ action, medication }: OrderDialogResult) => {
    const idx = editing?.index ?? null;
    if (action === 'delete' && idx !== null) onUpdate(medications.filter((_, i) => i !== idx));
    else if (idx !== null) onUpdate(medications.map((m, i) => (i === idx ? medication : m)));
    else onUpdate([...medications, medication]);
    setNotice(action === 'stop' ? `${medication.name} stopped.` : action === 'delete' ? `${medication.name} entry deleted.` : idx !== null ? `${medication.name} updated.` : `${medication.name} added.`);
    setEditing(null);
  };

  const editingMed = editing?.index !== null && editing?.index !== undefined ? medications[editing.index] : null;

  return (
    <div className="space-y-3">
      <Card padding="none" className="overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Pill className="h-5 w-5 text-primary-600" aria-hidden />
              Medication chart
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">
              {active.length} active{stopped.length ? ` · ${stopped.length} stopped` : ''}
              {weight ? ` · doses at ${fmt(weight.kg)} kg (${weight.source})` : newborn ? ' · no weight recorded' : ''}
            </p>
          </div>
          {!readOnly && (
            <div className="flex shrink-0 gap-2">
              <Button variant="subtle" size="sm" leadingIcon={<Mic className="h-4 w-4" />} onClick={() => setAiSource({ mode: 'dictate' })}>Dictate</Button>
              <Button size="sm" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ index: null })}>Add drug</Button>
            </div>
          )}
        </div>

        {notice && (
          <div className="border-b border-line px-4 py-3">
            <Alert tone="success" onDismiss={() => setNotice('')}>{notice}</Alert>
          </div>
        )}

        {fromNotes && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-primary-50/60 px-4 py-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden />
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-ink">
                  {fromNotes.pending.length} order{fromNotes.pending.length === 1 ? '' : 's'} in recent notes not on the chart
                </p>
                <p className="mt-0.5 text-ink-muted">
                  {fromNotes.pending.slice(0, 4).map((p) => `${p.kind === 'stop' ? 'Stop' : p.kind === 'change' ? 'Change' : 'Start'} ${p.draft.name}`).join(' · ')}
                  {fromNotes.pending.length > 4 ? ' …' : ''}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="ghost" size="sm" onClick={() => markNotesReviewed(patient?.id, fromNotes.newest)}>Dismiss</Button>
              <Button variant="secondary" size="sm" leadingIcon={<FileText className="h-4 w-4" />} onClick={() => setAiSource({ mode: 'notes', text: fromNotes.text, newestNoteAt: fromNotes.newest })}>Review</Button>
            </div>
          </div>
        )}

        {alerts.length > 0 && <AlertList alerts={alerts} className="border-b border-line px-4 py-3" />}

        {/* Active orders */}
        {!active.length ? (
          <EmptyState
            icon={<Pill className="h-6 w-6" />}
            title="No active medications"
            description={readOnly ? 'Nothing is charted for this patient.' : 'Add a drug, or dictate the orders and AI fills in the chart for you to check.'}
            action={!readOnly && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="subtle" leadingIcon={<Mic className="h-4 w-4" />} onClick={() => setAiSource({ mode: 'dictate' })}>Dictate orders</Button>
                <Button leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ index: null })}>Add drug</Button>
              </div>
            )}
          />
        ) : (
          <div>
            {/* Column heads on wide screens */}
            <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,1.5fr)_5.5rem] gap-4 border-b border-line bg-surface-muted px-4 py-2 text-xs font-medium uppercase tracking-wide text-ink-subtle md:grid">
              <span>Drug</span><span>Dose</span><span>When</span><span className="sr-only">Actions</span>
            </div>
            {groups.map(([cls, list]) => (
              <section key={cls} aria-label={CLASS_META[cls].label}>
                <h3 className="flex items-center gap-2 border-b border-line bg-white px-4 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                  {cls === 'phototherapy' && <Sun className="h-3.5 w-3.5 text-warning-600" aria-hidden />}
                  {CLASS_META[cls].label}
                  <span className="font-normal normal-case tracking-normal">· {list.length}</span>
                </h3>
                <ul className="divide-y divide-line">
                  {list.map(({ m, index }) => (
                    <MedRow key={index} m={m} doseContext={doseContext} readOnly={readOnly} onEdit={() => setEditing({ index })} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {/* Stopped */}
        {stopped.length > 0 && (
          <div className="border-t border-line">
            <button
              type="button"
              onClick={() => setShowStopped((s) => !s)}
              aria-expanded={showStopped}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink-muted hover:bg-surface-muted"
            >
              Stopped ({stopped.length})
              <ChevronDown className={cn('h-4 w-4 transition-transform', showStopped && 'rotate-180')} aria-hidden />
            </button>
            {showStopped && (
              <ul className="divide-y divide-line border-t border-line bg-surface-muted/50">
                {stopped.map(({ m, index }) => {
                  const days = dayOfTherapy(m);
                  return (
                    <li key={index} className="px-4 py-2.5 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium text-ink-muted">{m.name}</span>
                        <span className="font-mono text-xs text-ink-subtle">{[m.dose, m.route, frequencyLabel(m.frequency)].filter(Boolean).join(' · ')}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {m.startDate ? `${fmtWhen(m.startDate)} → ` : ''}{fmtWhen(m.stopDate) || 'stopped'}
                        {days ? ` · ${days} day${days === 1 ? '' : 's'}` : ''}
                        {m.stoppedBy ? ` · stopped by ${m.stoppedBy}` : ''}
                      </p>
                      {m.stopReason && <p className="mt-0.5 text-xs text-ink-subtle">{m.stopReason}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <p className="border-t border-line px-4 py-2.5 text-xs leading-snug text-ink-subtle">
          {newborn
            ? 'Dose checks compare with usual newborn ranges to catch slips such as a missed decimal point. Follow your unit protocol.'
            : 'Dose range checks run for newborn units only.'}
        </p>
      </Card>

      <MedicationOrderDialog
        open={!!editing}
        editing={editingMed}
        doseContext={doseContext}
        who={who}
        onClose={() => setEditing(null)}
        onDone={onOrderDone}
      />
      <AIOrdersDialog
        source={aiSource}
        patient={patient}
        medications={medications}
        doseContext={doseContext}
        who={who}
        onClose={() => setAiSource(null)}
        onApply={(next, summary) => {
          onUpdate(next);
          if (aiSource?.mode === 'notes') markNotesReviewed(patient?.id, aiSource.newestNoteAt);
          setNotice(summary.charAt(0).toUpperCase() + summary.slice(1));
          setAiSource(null);
        }}
      />
    </div>
  );
};

const MedRow: React.FC<{ m: Medication; doseContext: DoseContext; readOnly: boolean; onEdit: () => void }> = ({ m, doseContext, readOnly, onEdit }) => {
  const check = checkDose(m, doseContext);
  const drug = lookupDrug(m.name);
  const day = dayOfTherapy(m);
  const times = doseTimes(m.frequency);
  const next = nextTime(times);
  const fromAI = m.source === 'voice' || m.source === 'note';

  return (
    <li className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,1.5fr)_5.5rem]">
      {/* Drug */}
      <div className="col-span-2 min-w-0 md:col-span-1">
        <div className="flex items-start justify-between gap-2 md:block">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-ink">{m.name}</span>
              {m.route && <Badge tone={ROUTE_TONE[m.route] ?? 'neutral'}>{m.route}</Badge>}
              {fromAI && (
                <span title={m.source === 'voice' ? `From dictation: “${m.sourceText ?? ''}”` : `From a clinical note: “${m.sourceText ?? ''}”`} className="inline-flex text-primary-600">
                  <Sparkles className="h-3.5 w-3.5" aria-label={m.source === 'voice' ? 'Added from dictation' : 'Added from a clinical note'} />
                </span>
              )}
            </p>
            <p className="mt-0.5 text-xs text-ink-subtle">
              {day ? <span className="font-medium text-ink-muted">Day {day}</span> : null}
              {m.startDate ? `${day ? ' · ' : ''}from ${fmtWhen(m.startDate)}` : ''}
              {m.addedBy ? ` · ${m.addedBy}` : ''}
            </p>
            {m.indication && <p className="mt-0.5 text-xs text-ink-muted">For {m.indication.charAt(0).toLowerCase() + m.indication.slice(1)}</p>}
          </div>
          {!readOnly && (
            <IconButton label={`Edit or stop ${m.name}`} size="sm" variant="ghost" className="md:hidden" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
          )}
        </div>
      </div>

      {/* Dose */}
      <div className="min-w-0">
        {drug?.noDose ? (
          <p className="text-sm text-ink-muted">{m.dose && !/as per protocol/i.test(m.dose) ? m.dose : 'As per protocol'}</p>
        ) : (
          <p className={cn('font-mono text-sm font-semibold', m.dose ? 'text-ink' : 'text-critical-700')}>{m.dose || 'Dose not written'}</p>
        )}
        <DoseCheckLine check={check} compact className="mt-0.5" />
      </div>

      {/* When */}
      <div className="min-w-0">
        <p className="text-sm text-ink">{frequencyLabel(m.frequency) || <span className="text-critical-700">Frequency not written</span>}</p>
        {times.length > 0 && times[0] !== 'Continuous' && times[0] !== 'Once' && times[0] !== 'When needed' && (
          <div className="mt-1 flex flex-wrap gap-1" aria-label="Dosing times">
            {times.map((t) => (
              <span
                key={t}
                className={cn('rounded px-1.5 py-0.5 font-mono text-[11px] font-medium', t === next ? 'bg-primary-600 text-white' : 'bg-surface-muted text-ink-muted')}
                title={t === next ? 'Next dose' : undefined}
              >
                {t}
              </span>
            ))}
          </div>
        )}
        {next && <p className="mt-1 flex items-center gap-1 text-xs text-ink-subtle"><Clock className="h-3 w-3" aria-hidden />Next at {next}</p>}
      </div>

      {/* Actions */}
      <div className="hidden items-start justify-end md:flex">
        {!readOnly && (
          <Button variant="ghost" size="sm" leadingIcon={<Pencil className="h-4 w-4" />} onClick={onEdit}>Edit</Button>
        )}
      </div>
    </li>
  );
};

export default MedicationChart;
