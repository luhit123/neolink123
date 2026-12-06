import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, Moon, Printer, Sun } from 'lucide-react';
import { Button, Dialog, SegmentedControl } from './ui';
import { Patient } from '../types';
import { generateHandoffNote, generateRoundingSheet } from '../services/openaiService';
import { alertDialog } from '../utils/confirmDialog';

/** One handoff: each S / B / A / R line with its letter in bold. */
const HandoffText: React.FC<{ text: string }> = ({ text }) => (
  <div className="space-y-1 text-sm leading-relaxed text-ink-muted">
    {text.split('\n').map((line, i) => {
      const m = /^([SBAR]):\s*(.*)$/.exec(line);
      return (
        <p key={i}>
          {m ? <><span className="font-semibold text-ink">{m[1]}</span>{' '}{m[2]}</> : line}
        </p>
      );
    })}
  </div>
);

interface SmartHandoffProps {
  patients: Patient[];
  unit: string;
  onClose: () => void;
}

const SmartHandoff: React.FC<SmartHandoffProps> = ({ patients, unit, onClose }) => {
  const [shiftType, setShiftType] = useState<'day' | 'night'>('day');
  const [selectedPatients, setSelectedPatients] = useState<Set<string>>(new Set());
  const [generatedHandoffs, setGeneratedHandoffs] = useState<Record<string, string>>({});
  const [roundingSheet, setRoundingSheet] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [activeView, setActiveView] = useState<'individual' | 'rounding'>('individual');
  const [copied, setCopied] = useState<string | null>(null);

  const activePatients = patients.filter(p => p.outcome === 'In Progress');

  const togglePatientSelection = (patientId: string) => {
    const newSelected = new Set(selectedPatients);
    if (newSelected.has(patientId)) {
      newSelected.delete(patientId);
    } else {
      newSelected.add(patientId);
    }
    setSelectedPatients(newSelected);
  };

  const selectAll = () => {
    setSelectedPatients(new Set(activePatients.map(p => p.id)));
  };

  const clearAll = () => {
    setSelectedPatients(new Set());
  };

  const generateIndividualHandoffs = async () => {
    setLoading(true);
    const handoffs: Record<string, string> = {};

    const patientsToProcess = activePatients.filter(p => selectedPatients.has(p.id));

    for (const patient of patientsToProcess) {
      try {
        const handoff = await generateHandoffNote(patient, shiftType);
        handoffs[patient.id] = handoff;
        setGeneratedHandoffs({ ...handoffs });
        // Small delay between requests
        if (patientsToProcess.indexOf(patient) < patientsToProcess.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 800));
        }
      } catch (error) {
        handoffs[patient.id] = 'Failed to generate handoff. Please try again.';
      }
    }

    setGeneratedHandoffs(handoffs);
    setLoading(false);
  };

  const generateRoundingList = async () => {
    setLoading(true);
    try {
      const sheet = await generateRoundingSheet(activePatients, unit);
      setRoundingSheet(sheet);
    } catch (error) {
      setRoundingSheet('Failed to generate rounding sheet. Please try again.');
    }
    setLoading(false);
  };

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    } catch {
      void alertDialog('Could not copy. Select the text and copy it instead.');
    }
  };
  const copyLabel = (key: string, label = 'Copy') => (copied === key ? 'Copied' : label);
  const copyIcon = (key: string) => (copied === key ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />);

  const copyAllHandoffs = () => {
    const allHandoffs = Object.entries(generatedHandoffs)
      .map(([patientId, handoff]) => {
        const patient = activePatients.find(p => p.id === patientId);
        return `=== ${patient?.name} ===\n${handoff}\n\n`;
      })
      .join('\n');

    void copyToClipboard(allHandoffs, 'all');
  };

  const printHandoffs = () => {
    window.print();
  };

  // The ! utilities undo the global input rule in styles/native.css (unlayered, so it beats plain utilities), which hides tick boxes.
  const checkClass = 'h-5 w-5 min-h-0! shrink-0 cursor-pointer appearance-auto! rounded border-line-strong accent-[var(--color-primary-600)]';

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Shift handoff · ${unit}`}
      description={`SBAR handoff notes for ${activePatients.length} active patient${activePatients.length === 1 ? '' : 's'}`}
      footer={
        <p className="flex w-full items-center justify-center gap-1.5 text-xs text-ink-muted">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning-600" />
          AI-written notes must be checked by clinical staff before use.
        </p>
      }
    >
      <div className="space-y-5 p-5">
        <SegmentedControl
          ariaLabel="Handoff type"
          fullWidth
          value={activeView}
          onChange={(v) => setActiveView(v)}
          options={[
            { value: 'individual', label: 'Per patient' },
            { value: 'rounding', label: 'Rounding list' },
          ]}
        />

        {activeView === 'individual' ? (
          <>
            <div className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="mb-1.5 text-sm font-medium text-ink">Shift</p>
                  <SegmentedControl
                    ariaLabel="Shift"
                    value={shiftType}
                    onChange={(v) => setShiftType(v)}
                    options={[
                      { value: 'day', label: <><Sun className="h-4 w-4" /> Day</> },
                      { value: 'night', label: <><Moon className="h-4 w-4" /> Night</> },
                    ]}
                  />
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" className="h-11 sm:h-9" onClick={selectAll}>Select all</Button>
                  <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={clearAll}>Clear</Button>
                </div>
              </div>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink">Patients</legend>
              {activePatients.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-muted">No active patients in this unit.</p>
              ) : (
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {activePatients.map(patient => (
                    <li key={patient.id}>
                      <label className="flex min-h-[3.5rem] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-muted">
                        <input
                          type="checkbox"
                          checked={selectedPatients.has(patient.id)}
                          onChange={() => togglePatientSelection(patient.id)}
                          className={checkClass}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">{patient.name}</span>
                          <span className="block truncate text-xs text-ink-muted">{patient.age} {patient.ageUnit} · {patient.diagnosis}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>

            <Button
              fullWidth
              size="lg"
              loading={loading}
              disabled={selectedPatients.size === 0 || loading}
              onClick={generateIndividualHandoffs}
            >
              {loading
                ? 'Writing handoffs…'
                : `Write handoffs for ${selectedPatients.size} patient${selectedPatients.size !== 1 ? 's' : ''}`}
            </Button>

            {Object.keys(generatedHandoffs).length > 0 && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" leadingIcon={copyIcon('all')} onClick={copyAllHandoffs}>{copyLabel('all', 'Copy all')}</Button>
                  <Button variant="secondary" size="sm" leadingIcon={<Printer className="h-4 w-4" />} onClick={printHandoffs}>Print</Button>
                </div>
                {Object.entries(generatedHandoffs).map(([patientId, handoff]) => {
                  const patient = activePatients.find(p => p.id === patientId);
                  return (
                    <article key={patientId} className="rounded-lg border border-line p-4">
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <h4 className="text-sm font-semibold text-ink">{patient?.name}</h4>
                        <Button variant="ghost" size="sm" leadingIcon={copyIcon(patientId)} onClick={() => void copyToClipboard(handoff, patientId)}>{copyLabel(patientId)}</Button>
                      </div>
                      <HandoffText text={handoff} />
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <Button fullWidth size="lg" loading={loading} disabled={loading} onClick={generateRoundingList}>
              {loading ? 'Writing rounding list…' : 'Write a rounding list, sickest first'}
            </Button>

            {roundingSheet && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" leadingIcon={copyIcon('rounds')} onClick={() => void copyToClipboard(roundingSheet, 'rounds')}>{copyLabel('rounds')}</Button>
                  <Button variant="secondary" size="sm" leadingIcon={<Printer className="h-4 w-4" />} onClick={printHandoffs}>Print</Button>
                </div>
                <article className="rounded-lg border border-line p-4">
                  <h3 className="mb-2 text-sm font-semibold text-ink">Rounding list</h3>
                  <div className="whitespace-pre-line text-sm leading-relaxed text-ink-muted">{roundingSheet}</div>
                </article>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
};

export default SmartHandoff;
