/** Add or correct one lab result. */
import React, { useState } from 'react';
import type { LabResult, LabTest } from '../../types';
import { Alert, Button, Dialog, Field, Input, Select } from '../ui';
import { Chips, MultiChips, NumberInput } from '../background/controls';
import { GROWTH_LABEL, LAB_ORDER, LAB_TESTS, ORGANISMS } from '../../services/background/labs';
import { confirmDialog } from '../../utils/confirmDialog';

/** Antibiotics shown as chips (the rest of a report stays as written). */
const COMMON_ANTIBIOTICS = [
  'Ampicillin', 'Cloxacillin', 'Gentamicin', 'Amikacin', 'Cefotaxime', 'Ceftriaxone', 'Ceftazidime',
  'Cefoperazone–sulbactam', 'Piperacillin–tazobactam', 'Meropenem', 'Imipenem', 'Vancomycin', 'Linezolid',
  'Colistin', 'Ciprofloxacin',
];
const ANTIBIOTIC_OPTIONS = COMMON_ANTIBIOTICS.map((value) => ({ value, label: value }));
const GROWTH_OPTIONS = (['no-growth', 'grew', 'contaminant'] as const).map((value) => ({ value, label: GROWTH_LABEL[value] }));

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const LabResultDialog: React.FC<{
  result?: LabResult;
  by: string;
  onClose: () => void;
  onSave: (result: LabResult) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}> = ({ result, by, onClose, onSave, onDelete }) => {
  const [test, setTest] = useState<LabTest>(result?.test ?? 'crp');
  const [takenAt, setTakenAt] = useState(result?.takenAt ?? new Date().toISOString());
  const [value, setValue] = useState<number | undefined>(result?.value);
  const [growth, setGrowth] = useState<LabResult['growth']>(result?.growth);
  const [organism, setOrganism] = useState(result?.organism ?? '');
  const [resistantTo, setResistantTo] = useState<string[] | undefined>(result?.resistantTo);
  const [sensitiveTo, setSensitiveTo] = useState<string[] | undefined>(result?.sensitiveTo);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const info = LAB_TESTS[test];
  const culture = test === 'blood-culture';

  const extra = (list?: string[]) => (list ?? []).filter((d) => !COMMON_ANTIBIOTICS.includes(d));

  const handleSave = async () => {
    const when = Date.parse(takenAt);
    if (!Number.isFinite(when)) return setProblem('Enter when the sample was taken.');
    if (when > Date.now() + 5 * 60_000) return setProblem('The sample time is in the future.');
    if (culture) {
      if (!growth) return setProblem('Choose the culture result.');
      if (growth === 'grew' && !organism.trim()) return setProblem('Enter the organism that grew.');
    } else if (value === undefined || value < info.min || value > info.max) {
      return setProblem(`Enter ${info.label.toLowerCase()} in ${info.unit} (${info.min} to ${info.max}).`);
    }
    setProblem('');
    const now = new Date().toISOString();
    const next: LabResult = {
      id: result?.id ?? `lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      test,
      takenAt: new Date(when).toISOString(),
      source: result?.source ?? 'entered',
      addedBy: result?.addedBy ?? by,
      addedAt: result?.addedAt ?? now,
    };
    if (result?.sourceText) next.sourceText = result.sourceText;
    if (culture) {
      next.growth = growth;
      if (growth !== 'no-growth' && organism.trim()) next.organism = organism.trim();
      if (growth === 'grew' && resistantTo?.length) next.resistantTo = resistantTo;
      if (growth === 'grew' && sensitiveTo?.length) next.sensitiveTo = sensitiveTo;
    } else {
      next.value = value;
    }
    setSaving(true);
    try {
      await onSave(next);
      onClose();
    } catch (e) {
      console.error('Lab result save failed:', e);
      setProblem('The result could not be saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!result || !onDelete) return;
    const ok = await confirmDialog({ title: 'Remove this result?', message: 'It is removed from the lab list and from AI Analysis.', confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    setSaving(true);
    try {
      await onDelete(result.id);
      onClose();
    } catch (e) {
      console.error('Lab result delete failed:', e);
      setProblem('The result could not be removed. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? () => undefined : onClose}
      title={result ? 'Edit lab result' : 'Add lab result'}
      footer={(
        <>
          {result && onDelete && <Button variant="danger-outline" onClick={handleDelete} disabled={saving} className="mr-auto">Remove</Button>}
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} loading={saving}>Save</Button>
        </>
      )}
    >
      <div className="space-y-4 px-5 py-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Test">
            {(p) => (
              <Select {...p} value={test} onChange={(e) => { setTest(e.target.value as LabTest); setValue(undefined); }}>
                {LAB_ORDER.map((t) => <option key={t} value={t}>{LAB_TESTS[t].label}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Sample taken">
            {(p) => <Input {...p} type="datetime-local" value={toLocalInput(takenAt)} onChange={(e) => setTakenAt(e.target.value ? new Date(e.target.value).toISOString() : '')} />}
          </Field>
        </div>

        {culture ? (
          <>
            <div>
              <p className="mb-1.5 text-sm font-medium text-ink">Result</p>
              <Chips<NonNullable<LabResult['growth']>> label="Culture result" options={GROWTH_OPTIONS} value={growth} onChange={(v) => setGrowth(v)} />
            </div>
            {growth && growth !== 'no-growth' && (
              <Field label="Organism">
                {(p) => (
                  <>
                    <Input {...p} list="lab-organisms" value={organism} onChange={(e) => setOrganism(e.target.value)} autoComplete="off" />
                    <datalist id="lab-organisms">{ORGANISMS.map((o) => <option key={o} value={o} />)}</datalist>
                  </>
                )}
              </Field>
            )}
            {growth === 'grew' && (
              <>
                <div>
                  <p className="mb-1.5 text-sm font-medium text-ink">Resistant to</p>
                  <MultiChips label="Resistant to" options={ANTIBIOTIC_OPTIONS} value={resistantTo} onChange={setResistantTo} />
                  {extra(resistantTo).length > 0 && <p className="mt-1 text-xs text-ink-subtle">Also: {extra(resistantTo).join(', ')}</p>}
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-medium text-ink">Sensitive to</p>
                  <MultiChips label="Sensitive to" options={ANTIBIOTIC_OPTIONS} value={sensitiveTo} onChange={setSensitiveTo} />
                  {extra(sensitiveTo).length > 0 && <p className="mt-1 text-xs text-ink-subtle">Also: {extra(sensitiveTo).join(', ')}</p>}
                </div>
              </>
            )}
          </>
        ) : (
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">{info.label}</p>
            <NumberInput label={info.label} unit={info.unit} step={info.step} min={info.min} max={info.max} value={value} onChange={setValue} />
          </div>
        )}

        {result?.sourceText && <p className="text-xs text-ink-subtle">Read from a note: “{result.sourceText}”</p>}
        {problem && <Alert tone="critical">{problem}</Alert>}
      </div>
    </Dialog>
  );
};

export default LabResultDialog;
