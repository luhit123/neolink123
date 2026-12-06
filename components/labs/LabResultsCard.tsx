/**
 * Lab results as data: the latest of each key test with earlier values, the
 * cultures with their resistance, and results written in notes that are not
 * in the list yet (to confirm).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Pencil, Plus } from 'lucide-react';
import type { LabResult, LabTest, Patient } from '../../types';
import { Badge, Button, Card, CardHeader, IconButton, Tone } from '../ui';
import {
  LAB_ORDER, LAB_TESTS, labFlag, labValueText, markLabNotesReviewed, notesSince, pendingNoteLabs,
  readLabNotesReviewedAt, subscribeLabNotesReviewed,
} from '../../services/background/labs';
import LabResultDialog from './LabResultDialog';
import LabNotesDialog from './LabNotesDialog';

const FLAG: Record<NonNullable<ReturnType<typeof labFlag>>, { text: string; tone: Tone }> = {
  low: { text: 'Low', tone: 'warning' },
  high: { text: 'High', tone: 'warning' },
  grew: { text: 'Grew', tone: 'critical' },
  resistant: { text: 'Multidrug-resistant', tone: 'critical' },
};

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
const byTime = (a: LabResult, b: LabResult) => Date.parse(b.takenAt) - Date.parse(a.takenAt);

const LabResultsCard: React.FC<{
  patient: Patient;
  canEdit: boolean;
  onSave: (updated: Patient) => Promise<void>;
  userName: string;
}> = ({ patient, canEdit, onSave, userName }) => {
  const [reviewedAt, setReviewedAt] = useState(() => readLabNotesReviewedAt(patient.id));
  const [editing, setEditing] = useState<LabResult | 'new' | null>(null);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    setReviewedAt(readLabNotesReviewedAt(patient.id));
    return subscribeLabNotesReviewed(() => setReviewedAt(readLabNotesReviewedAt(patient.id)));
  }, [patient.id]);

  const results = patient.labResults ?? [];
  const groups = useMemo(() => LAB_ORDER
    .map((test) => ({ test, list: results.filter((r) => r.test === test).sort(byTime) }))
    .filter((g) => g.list.length > 0), [results]);
  const pending = useMemo(() => (canEdit ? pendingNoteLabs(patient, reviewedAt) : []), [patient, reviewedAt, canEdit]);
  const notes = useMemo(() => notesSince(patient, reviewedAt), [patient, reviewedAt]);
  const newestNote = notes.length ? notes[notes.length - 1].takenAt : undefined;

  const save = (labResults: LabResult[]) => onSave({
    ...patient,
    labResults,
    lastEditedAt: new Date().toISOString(),
    lastUpdatedByName: userName,
  });

  const upsert = async (r: LabResult) => {
    const rest = results.filter((x) => x.id !== r.id);
    await save([...rest, r]);
  };
  const remove = async (id: string) => save(results.filter((x) => x.id !== id));

  if (!groups.length && !pending.length && !canEdit) return null;

  const row = (r: LabResult, latest: boolean) => {
    const flag = labFlag(r);
    return (
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={latest ? 'text-sm font-semibold text-ink' : 'text-sm text-ink-muted'}>
            {labValueText(r)}
            {flag && latest && <Badge tone={FLAG[flag].tone} className="ml-2 align-middle">{FLAG[flag].text}</Badge>}
          </p>
          {r.test === 'blood-culture' && r.resistantTo?.length ? <p className="text-xs text-ink-muted">Resistant: {r.resistantTo.join(', ')}</p> : null}
          {r.test === 'blood-culture' && r.sensitiveTo?.length ? <p className="text-xs text-ink-muted">Sensitive: {r.sensitiveTo.join(', ')}</p> : null}
          <p className="text-xs text-ink-subtle">{when(r.takenAt)}{r.source === 'note' ? ' · from a note' : ''}</p>
        </div>
        {canEdit && (
          <IconButton label={`Edit ${LAB_TESTS[r.test].label} result`} size="sm" variant="ghost" onClick={() => setEditing(r)}>
            <Pencil className="h-3.5 w-3.5" />
          </IconButton>
        )}
      </div>
    );
  };

  const groupView = (test: LabTest, list: LabResult[]) => {
    const culture = test === 'blood-culture';
    const shown = culture ? list.slice(0, 3) : list.slice(0, 1);
    const earlier = culture ? [] : list.slice(1, 5);
    return (
      <li key={test} className="py-2.5">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{LAB_TESTS[test].label}</p>
        <div className="mt-1 space-y-2">{shown.map((r, i) => <div key={r.id}>{row(r, i === 0)}</div>)}</div>
        {earlier.length > 0 && (
          <p className="mt-1 text-xs text-ink-subtle">
            Earlier: {earlier.map((r) => `${r.value} (${when(r.takenAt).split(',')[0]})`).join(' · ')}
          </p>
        )}
      </li>
    );
  };

  return (
    <Card padding="sm">
      <CardHeader
        icon={<FlaskConical className="h-4 w-4" />}
        title="Lab results"
        description={results.length ? `${results.length} result${results.length === 1 ? '' : 's'} · counted in AI Analysis` : 'Culture, CRP, sugar, bilirubin, platelets, white cells, Hb.'}
        action={canEdit ? (
          <Button size="sm" variant="secondary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>Add</Button>
        ) : undefined}
      />

      {pending.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2">
          <p className="min-w-0 flex-1 text-sm text-primary-900">
            {pending.length} result{pending.length === 1 ? '' : 's'} in the notes: {pending.slice(0, 3).map((f) => `${LAB_TESTS[f.test].label} ${labValueText(f)}`).join(', ')}{pending.length > 3 ? '…' : ''}
          </p>
          <Button size="sm" onClick={() => setReviewing(true)}>Review</Button>
        </div>
      )}

      {groups.length > 0 ? (
        <ul className="mt-2 divide-y divide-line">{groups.map((g) => groupView(g.test, g.list))}</ul>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">No lab results recorded yet.</p>
      )}

      {editing && (
        <LabResultDialog
          result={editing === 'new' ? undefined : editing}
          by={userName}
          onClose={() => setEditing(null)}
          onSave={upsert}
          onDelete={remove}
        />
      )}
      {reviewing && (
        <LabNotesDialog
          patient={patient}
          found={pending}
          notes={notes}
          by={userName}
          onClose={() => setReviewing(false)}
          onAdd={async (added) => save([...results, ...added])}
          onDone={() => markLabNotesReviewed(patient.id, newestNote)}
        />
      )}
    </Card>
  );
};

export default LabResultsCard;
