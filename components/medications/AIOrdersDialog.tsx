/**
 * Dictate medication orders (or review the orders found in clinical notes):
 * speech → text → AI reads the orders → the clinician checks each change
 * against the chart, edits if needed, and applies the ticked ones.
 * Nothing reaches the chart without that last tap.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Cpu, Mic, Sparkles, Square } from 'lucide-react';
import type { Medication, Patient } from '../../types';
import { Badge, Button, Dialog, Select, Spinner, Textarea, cn } from '../ui';
import {
  MicrophoneError,
  cancelLiveTranscription,
  prefetchRealtimeToken,
  startLiveTranscription,
  stopLiveTranscription,
  transcribeWithElevenLabs,
} from '../../services/elevenLabsSTTService';
import { checkDose, DoseContext } from '../../services/medications/doseCheck';
import { FREQUENCIES, ROUTES, lookupDrug } from '../../services/medications/formulary';
import { extractOrders, ExtractionResult, orderContextFor } from '../../services/medications/orderExtraction';
import { Proposal, ProposalKind, applyProposals, proposalProblem, reconcileOrders } from '../../services/medications/reconcile';
import { DoseCheckLine, TickBox } from './shared';

const KIND: Record<ProposalKind, { label: string; tone: 'success' | 'warning' | 'critical' | 'neutral' }> = {
  start: { label: 'New', tone: 'success' },
  change: { label: 'Change', tone: 'warning' },
  stop: { label: 'Stop', tone: 'critical' },
  already: { label: 'Already charted', tone: 'neutral' },
  'not-on-chart': { label: 'Not on chart', tone: 'neutral' },
};

const EXAMPLE = 'Stop amikacin. Start meropenem 20 mg per kg IV 8 hourly. Increase dopamine to 10 mcg per kg per minute.';

export interface AIOrdersSource {
  mode: 'dictate' | 'notes';
  /** For notes: the text of the notes to read. */
  text?: string;
  /** For notes: when the newest note was written. */
  newestNoteAt?: string;
}

export const AIOrdersDialog: React.FC<{
  source: AIOrdersSource | null;
  patient?: Patient;
  medications: Medication[];
  doseContext: DoseContext;
  who: string;
  onClose: () => void;
  onApply: (next: Medication[], summary: string) => void;
}> = ({ source, patient, medications, doseContext, who, onClose, onApply }) => {
  const open = !!source;
  const [phase, setPhase] = useState<'input' | 'reading' | 'review'>('input');
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExtractionResult | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [seconds, setSeconds] = useState(0);
  const finalRef = useRef('');
  const partialRef = useRef('');
  const timerRef = useRef<number | null>(null);

  const ctx = useMemo(
    () => orderContextFor(patient, medications.filter((m) => m.isActive !== false).map((m) => m.name)),
    [patient, medications],
  );

  const read = async (input: string) => {
    setError('');
    setPhase('reading');
    try {
      const r = await extractOrders(input, ctx);
      setResult(r);
      setProposals(reconcileOrders(r.orders, medications));
      setPhase('review');
    } catch (e) {
      setError((e as Error).message || 'Could not read the orders.');
      setPhase('input');
    }
  };

  useEffect(() => {
    if (!open) return;
    setError('');
    setResult(null);
    setProposals([]);
    finalRef.current = '';
    partialRef.current = '';
    if (source?.mode === 'notes' && source.text) {
      setText(source.text);
      void read(source.text);
    } else {
      setText('');
      setPhase('input');
      prefetchRealtimeToken();
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      cancelLiveTranscription();
      setRecording(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source]);

  const startMic = async () => {
    if (recording || starting) return;
    setError('');
    setStarting(true);
    finalRef.current = text.trim();
    partialRef.current = '';
    try {
      // Must run straight from the tap (iPhone needs the mic and audio context created synchronously).
      await startLiveTranscription(
        (t, isFinal) => {
          if (isFinal) {
            finalRef.current = [finalRef.current, t].filter(Boolean).join(' ');
            partialRef.current = '';
          } else {
            partialRef.current = t;
          }
          setText([finalRef.current, partialRef.current].filter(Boolean).join(' '));
        },
        (msg) => setError(msg),
      );
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (e) {
      setError(e instanceof MicrophoneError ? e.message : `Could not start the microphone: ${(e as Error).message}`);
    } finally {
      setStarting(false);
    }
  };

  const stopMic = async () => {
    if (!recording) return;
    if (timerRef.current) window.clearInterval(timerRef.current);
    setRecording(false);
    const before = finalRef.current;
    const { audio } = await stopLiveTranscription();
    const live = [finalRef.current, partialRef.current].filter(Boolean).join(' ').trim();
    setText(live);
    // Live text empty (poor connection): transcribe the backup recording.
    if (audio && audio.size > 0 && live.length <= before.length + 2) {
      setTranscribing(true);
      try {
        const t = await transcribeWithElevenLabs(audio);
        setText([before, t].filter(Boolean).join(' '));
      } catch (e) {
        setError(`Could not turn the recording into text: ${(e as Error).message}. Type the orders instead.`);
      } finally {
        setTranscribing(false);
      }
    }
  };

  const update = (key: string, patch: Partial<Proposal> | ((p: Proposal) => Partial<Proposal>)) =>
    setProposals((ps) => ps.map((p) => (p.key === key ? { ...p, ...(typeof patch === 'function' ? patch(p) : patch) } : p)));

  const actionable = proposals.filter((p) => p.kind === 'start' || p.kind === 'change' || p.kind === 'stop');
  const chosen = actionable.filter((p) => p.selected && !proposalProblem(p));

  const apply = () => {
    const next = applyProposals(medications, chosen, who, source?.mode === 'notes' ? 'note' : 'voice');
    const count = (k: ProposalKind) => chosen.filter((p) => p.kind === k).length;
    const parts = [
      count('start') && `${count('start')} started`,
      count('change') && `${count('change')} changed`,
      count('stop') && `${count('stop')} stopped`,
    ].filter(Boolean);
    onApply(next, `${parts.join(', ')} from ${source?.mode === 'notes' ? 'clinical notes' : 'dictation'}.`);
  };

  const footer = phase === 'review' ? (
    <>
      {source?.mode === 'dictate' && (
        <Button variant="secondary" leadingIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => setPhase('input')}>Back</Button>
      )}
      <Button onClick={apply} disabled={!chosen.length}>
        {chosen.length ? `Apply ${chosen.length} change${chosen.length === 1 ? '' : 's'}` : 'Nothing to apply'}
      </Button>
    </>
  ) : phase === 'input' ? (
    <>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button leadingIcon={<Sparkles className="h-4 w-4" />} disabled={!text.trim() || recording || transcribing} onClick={() => read(text)}>Find orders</Button>
    </>
  ) : undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={source?.mode === 'notes' ? 'Orders found in clinical notes' : 'Dictate orders'}
      description={phase === 'review'
        ? 'Check each change against the chart. Only ticked changes are applied.'
        : 'Say or type the orders as you would write them. AI fills in the chart for you to check.'}
      footer={footer}
    >
      <div className="space-y-4 px-5 py-4">
        {error && <p role="alert" className="rounded-lg border border-critical-200 bg-critical-50 px-3 py-2 text-sm text-critical-800">{error}</p>}

        {phase === 'input' && (
          <>
            <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface-muted px-4 py-5 text-center">
              <button
                type="button"
                onClick={recording ? stopMic : startMic}
                disabled={starting || transcribing}
                aria-label={recording ? 'Stop recording' : 'Start recording'}
                className={cn(
                  'relative flex h-16 w-16 items-center justify-center rounded-full text-white shadow-md transition-colors disabled:opacity-60',
                  recording ? 'bg-critical-600 hover:bg-critical-700' : 'bg-primary-600 hover:bg-primary-700',
                )}
              >
                {recording && <span className="absolute inset-0 animate-ping rounded-full bg-critical-400 opacity-40" aria-hidden />}
                {starting || transcribing ? <Spinner className="h-6 w-6" /> : recording ? <Square className="h-6 w-6 fill-current" /> : <Mic className="h-7 w-7" />}
              </button>
              <p className="text-sm font-medium text-ink">
                {transcribing ? 'Turning speech into text…' : recording ? `Listening… ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · tap to stop` : starting ? 'Starting the microphone…' : 'Tap to speak'}
              </p>
              <p className="max-w-md text-xs text-ink-subtle">For example: “{EXAMPLE}”</p>
            </div>
            <div>
              <label htmlFor="ai-orders-text" className="mb-1.5 block text-sm font-medium text-ink">Orders</label>
              <Textarea
                id="ai-orders-text"
                rows={4}
                value={text}
                onChange={(e) => { setText(e.target.value); finalRef.current = e.target.value; }}
                placeholder="The words appear here as you speak. You can also type or correct them."
              />
            </div>
          </>
        )}

        {phase === 'reading' && (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Spinner className="h-6 w-6 text-primary-600" />
            <p className="text-sm font-medium text-ink">Reading the orders…</p>
            <p className="text-xs text-ink-subtle">Names are removed before any text leaves this device.</p>
          </div>
        )}

        {phase === 'review' && result && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              {result.method === 'ai'
                ? <Badge tone="primary"><Sparkles className="h-3 w-3" aria-hidden />Read by AI</Badge>
                : <Badge tone="neutral"><Cpu className="h-3 w-3" aria-hidden />Read on this device</Badge>}
              {result.note && <span>{result.note}</span>}
            </div>

            {!proposals.length ? (
              <p className="rounded-lg bg-surface-muted px-4 py-6 text-center text-sm text-ink-muted">
                No drug orders were found. Name the drug, the dose and how often, for example “{EXAMPLE.split('. ')[1]}”.
              </p>
            ) : (
              <ul className="space-y-3">
                {proposals.map((p) => (
                  <ProposalRow key={p.key} p={p} doseContext={doseContext} onChange={(patch) => update(p.key, patch)} />
                ))}
              </ul>
            )}
            {actionable.length > 0 && (
              <p className="text-xs text-ink-subtle">Each change is saved with your name, the time and the words it came from.</p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
};

const ProposalRow: React.FC<{ p: Proposal; doseContext: DoseContext; onChange: (patch: Partial<Proposal> | ((p: Proposal) => Partial<Proposal>)) => void }> = ({ p, doseContext, onChange }) => {
  const actionable = p.kind === 'start' || p.kind === 'change' || p.kind === 'stop';
  const editable = p.kind === 'start' || p.kind === 'change';
  const problem = proposalProblem(p);
  const drug = lookupDrug(p.draft.name);
  const check = editable ? checkDose(p.draft, doseContext) : null;
  const setDraft = (patch: Partial<Proposal['draft']>) => onChange((cur) => ({ draft: { ...cur.draft, ...patch } }));
  const id = `proposal-${p.key}`;

  return (
    <li className={cn('rounded-xl border p-3 transition-colors', p.selected && actionable && !problem ? 'border-primary-300 bg-primary-50/50' : 'border-line bg-white', !actionable && 'opacity-75')}>
      <div className="flex items-start gap-3">
        <TickBox
          id={id}
          className="mt-0.5"
          checked={p.selected && actionable && !problem}
          disabled={!actionable || !!problem}
          onChange={(checked) => onChange({ selected: checked })}
        />
        <div className="min-w-0 flex-1 space-y-2">
          <label htmlFor={id} className="flex flex-wrap items-center gap-2">
            <Badge tone={KIND[p.kind].tone}>{KIND[p.kind].label}</Badge>
            <span className="font-semibold text-ink">{p.draft.name}</span>
            {p.order.confidence === 'low' && <Badge tone="warning">Check name</Badge>}
          </label>

          {editable && (
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
              {!drug?.noDose && (
                <input
                  aria-label={`Dose for ${p.draft.name}`}
                  value={p.draft.dose}
                  onChange={(e) => setDraft({ dose: e.target.value })}
                  placeholder="Dose, e.g. 50 mg/kg"
                  className={cn('h-11 w-full rounded-lg border bg-white px-3 font-mono text-base outline-none focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/15 sm:text-sm', problem ? 'border-critical-400' : 'border-line-strong')}
                />
              )}
              <Select aria-label={`Route for ${p.draft.name}`} value={p.draft.route} onChange={(e) => setDraft({ route: e.target.value })}>
                <option value="">Route</option>
                {ROUTES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                {p.draft.route && !ROUTES.some((r) => r.value === p.draft.route) && <option value={p.draft.route}>{p.draft.route}</option>}
              </Select>
              <Select aria-label={`Frequency for ${p.draft.name}`} value={p.draft.frequency} onChange={(e) => setDraft({ frequency: e.target.value })}>
                <option value="">Frequency</option>
                {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                {p.draft.frequency && !FREQUENCIES.some((f) => f.value === p.draft.frequency) && <option value={p.draft.frequency}>{p.draft.frequency}</option>}
              </Select>
            </div>
          )}

          {p.changes.length > 0 && <p className="text-sm text-ink">{p.changes.join(' · ')}</p>}
          {p.kind === 'stop' && <p className="text-sm text-ink-muted">Moves to the stopped list.</p>}
          {p.kind === 'already' && <p className="text-sm text-ink-muted">Already on the chart with this order.</p>}
          {p.kind === 'not-on-chart' && <p className="text-sm text-ink-muted">Not running, so there is nothing to stop.</p>}
          {check && <DoseCheckLine check={check} />}
          {problem && <p className="text-sm font-medium text-critical-700">{problem}</p>}
          {!problem && p.order.caveat && <p className="text-xs text-warning-800">{p.order.caveat}</p>}
          <p className="text-xs italic leading-snug text-ink-subtle">“{p.order.evidence}”</p>
        </div>
      </div>
    </li>
  );
};

export default AIOrdersDialog;
