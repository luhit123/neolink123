/**
 * Shows the death-review draft for one baby, with Copy so the review team can
 * paste it into the facility death review form.
 */
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Sparkles } from 'lucide-react';
import type { Patient } from '../../types';
import { Badge, Button, Dialog, SectionLabel } from '../ui';
import { buildDeathReviewDraft, draftToText } from '../../services/insights/deathReviewDraft';
import { BAND_LABEL, scorePatient } from '../../services/insights/wardRisk';
import { useWardRisk } from './wardRiskStore';

export const DeathReviewDraftDialog: React.FC<{ patient: Patient | null; onClose: () => void }> = ({ patient, onClose }) => {
  const ward = useWardRisk(patient?.institutionId);
  const [copied, setCopied] = useState(false);
  const draft = useMemo(() => (patient ? buildDeathReviewDraft(patient, scorePatient(ward, patient)) : null), [patient, ward]);

  const copy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draftToText(draft));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Dialog
      open={!!patient}
      onClose={onClose}
      size="lg"
      title={draft?.title ?? 'Death review draft'}
      description="Drafted on this device from the record. Check and complete it at the review meeting."
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button onClick={copy} leadingIcon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}>
            {copied ? 'Copied' : 'Copy draft'}
          </Button>
        </>
      )}
    >
      {draft && (
        <div className="space-y-5 px-5 py-4 text-sm">
          <div className="space-y-1 text-ink">
            {draft.facts.map((f) => <p key={f}>{f}</p>)}
            <p><span className="font-medium">Cause:</span> {draft.cause}</p>
          </div>

          {draft.aiRisk && (
            <div className="rounded-lg bg-primary-50/70 p-3">
              <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                <Sparkles className="h-4 w-4 text-primary-600" aria-hidden />
                AI risk guide on this record
                <Badge tone={draft.aiRisk.band === 'high' ? 'critical' : draft.aiRisk.band === 'medium' ? 'warning' : 'neutral'}>{BAND_LABEL[draft.aiRisk.band]}</Badge>
              </p>
              {draft.aiRisk.reasons.length > 0 && (
                <p className="mt-1 text-ink-muted">Main reasons: {draft.aiRisk.reasons.map((r) => r.label).join(', ')}.</p>
              )}
            </div>
          )}

          <div className="space-y-4">
            {draft.stages.map((s) => (
              <div key={s.id}>
                <SectionLabel>{s.label}</SectionLabel>
                {s.factors.length ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {s.factors.map((f) => (
                      <li key={f.id} className="leading-snug">
                        <span className="font-medium text-ink">{f.label}.</span> <span className="text-ink-muted">{f.action}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-ink-subtle">No risk factor recorded.</p>
                )}
              </div>
            ))}
          </div>

          {(draft.notRecorded.length > 0 || draft.recordGaps.length > 0) && (
            <div className="rounded-lg bg-warning-50 p-3 text-warning-800">
              <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-4 w-4" aria-hidden />To complete</p>
              {draft.notRecorded.length > 0 && <p className="mt-1">Not recorded: {draft.notRecorded.join(', ')}.</p>}
              {draft.recordGaps.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {draft.recordGaps.map((g) => <li key={g.title}>{g.title}</li>)}
                </ul>
              )}
            </div>
          )}

          <div>
            <SectionLabel>Questions for the review meeting</SectionLabel>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-ink">
              {draft.questions.map((q) => <li key={q}>{q}</li>)}
            </ol>
          </div>
        </div>
      )}
    </Dialog>
  );
};

export default DeathReviewDraftDialog;
