/**
 * Lab results found in the notes, to confirm before they join the lab list.
 * Read on the device first; "Read with AI" reads the same notes again with AI
 * (only for users who turned AI on), checked against the words of the notes.
 */
import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { LabResult, Patient } from '../../types';
import { Alert, Button, Dialog, cn } from '../ui';
import { FoundLab, LAB_TESTS, NoteText, foundToResult, isMultidrugResistant, labValueText, readLabsFromNotes } from '../../services/background/labs';
import { orderContextFor } from '../../services/medications/orderExtraction';
import { hasAIConsent } from '../../services/aiAnalysis/aiNarrative';

const LAB_WORDS = /crp|culture|c\s?\/\s?s|sugar|grbs|rbs|cbg|glucose|bilirubin|tsb|sbr|platelet|plt|tlc|wbc|\btc\b|\bhb\b|ha?emoglobin/i;

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

const LabNotesDialog: React.FC<{
  patient: Patient;
  found: FoundLab[];
  notes: NoteText[];
  by: string;
  onClose: () => void;
  /** Adds the chosen results; resolves when saved. */
  onAdd: (results: LabResult[]) => Promise<void>;
  /** Marks these notes as read for lab results (added or ignored). */
  onDone: () => void;
}> = ({ patient, found, notes, by, onClose, onAdd, onDone }) => {
  const [items, setItems] = useState<FoundLab[]>(found);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(found.map((_, i) => i)));
  const [aiAllowed, setAiAllowed] = useState(false);
  const [reading, setReading] = useState(false);
  const [method, setMethod] = useState<'ai' | 'on-device'>('on-device');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    hasAIConsent().then((ok) => { if (live) setAiAllowed(ok); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const readWithAI = async () => {
    setReading(true);
    setError('');
    try {
      const relevant = notes.filter((n) => LAB_WORDS.test(n.text)).slice(-8);
      const reading = await readLabsFromNotes(relevant, orderContextFor(patient, []).redact, patient.labResults);
      setItems(reading.results);
      setChosen(new Set(reading.results.map((_, i) => i)));
      setMethod(reading.method);
      setNote(reading.note ?? '');
    } finally {
      setReading(false);
    }
  };

  const toggle = (i: number) => setChosen((s) => {
    const next = new Set(s);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  const handleAdd = async () => {
    const picked = items.filter((_, i) => chosen.has(i));
    if (!picked.length) { onDone(); onClose(); return; }
    setSaving(true);
    setError('');
    try {
      const now = new Date();
      await onAdd(picked.map((f) => foundToResult(f, by, now)));
      onDone();
      onClose();
    } catch (e) {
      console.error('Adding lab results failed:', e);
      setError('The results could not be saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? () => undefined : onClose}
      size="lg"
      title="Lab results in the notes"
      description="Tick the results to add to the lab list. Untick anything that is wrong or is the mother’s."
      footer={(
        <>
          <Button variant="secondary" onClick={() => { onDone(); onClose(); }} disabled={saving}>Ignore all</Button>
          <Button onClick={handleAdd} loading={saving} disabled={reading}>
            {chosen.size ? `Add ${chosen.size} result${chosen.size === 1 ? '' : 's'}` : 'Done'}
          </Button>
        </>
      )}
    >
      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-subtle">{method === 'ai' ? 'Read with AI, checked against the notes.' : 'Read on this device.'}</p>
          {aiAllowed && method !== 'ai' && (
            <Button size="sm" variant="secondary" onClick={readWithAI} loading={reading} leadingIcon={<Sparkles className="h-4 w-4" />}>
              Read with AI
            </Button>
          )}
        </div>
        {note && <Alert tone="info">{note}</Alert>}
        {items.length === 0 ? (
          <p className="rounded-lg bg-surface-muted px-3 py-6 text-center text-sm text-ink-muted">No new lab results in these notes.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {items.map((f, i) => {
              const on = chosen.has(i);
              const mdr = f.test === 'blood-culture' && isMultidrugResistant(f.resistantTo);
              return (
                <li key={`${f.test}-${f.value}-${f.organism}-${i}`}>
                  <label className={cn('flex cursor-pointer items-start gap-3 px-3 py-2.5', !on && 'opacity-60')}>
                    <input type="checkbox" checked={on} onChange={() => toggle(i)} className="mt-1 h-4 w-4 min-h-0! shrink-0 appearance-auto! rounded border-line accent-[var(--color-primary-600)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">
                        {LAB_TESTS[f.test].label}: {labValueText(f)}
                        {mdr && <span className="ml-1.5 rounded bg-critical-50 px-1.5 py-0.5 text-xs font-semibold text-critical-700">Multidrug-resistant</span>}
                      </span>
                      {f.resistantTo?.length ? <span className="block text-xs text-ink-muted">Resistant: {f.resistantTo.join(', ')}</span> : null}
                      {f.sensitiveTo?.length ? <span className="block text-xs text-ink-muted">Sensitive: {f.sensitiveTo.join(', ')}</span> : null}
                      <span className="block truncate text-xs text-ink-subtle">Note of {when(f.takenAt)} · “{f.evidence}”</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {error && <Alert tone="critical">{error}</Alert>}
      </div>
    </Dialog>
  );
};

export default LabNotesDialog;
