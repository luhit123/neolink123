/**
 * How the AI risk score appears in the ward: a one-line flag on the patient
 * list (only for raised and high risk, to keep the list calm) and a card on
 * the patient page with the reasons and what to do.
 */
import React from 'react';
import { Sparkles } from 'lucide-react';
import { Badge, Card, cn } from '../ui';
import { BAND_LABEL, PatientRisk, WardRisk } from '../../services/insights/wardRisk';

const BAND_TONE = { high: 'critical', medium: 'warning', low: 'neutral' } as const;
const BAND_TEXT = { high: 'text-critical-700', medium: 'text-warning-800', low: 'text-ink-muted' } as const;

const times = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);

/**
 * Small flag under a patient's name. Shown for high risk, and for raised risk
 * only from 1.5× the usual, so the list stays calm.
 */
export const AIRiskLine: React.FC<{ risk?: PatientRisk | null; className?: string }> = ({ risk, className }) => {
  if (!risk || risk.band === 'low' || (risk.band === 'medium' && risk.timesUsual < 1.5)) return null;
  const why = risk.reasons.slice(0, 2).map((r) => r.label).join(', ');
  return (
    <p className={cn('mt-0.5 flex min-w-0 items-center gap-1 text-xs font-medium', BAND_TEXT[risk.band], className)} title={`AI risk guide: ${BAND_LABEL[risk.band]}${why ? ` (${why})` : ''}`}>
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="shrink-0">{BAND_LABEL[risk.band]}</span>
      {why && <span className="truncate font-normal text-ink-muted">· {why}</span>}
    </p>
  );
};

/** Full card for the patient page and the admission form. */
export const AIRiskCard: React.FC<{
  risk: PatientRisk | null;
  ward: WardRisk;
  /** Shown above the reasons, e.g. "on admission". */
  context?: string;
  className?: string;
}> = ({ risk, ward, context, className }) => {
  if (!risk) return null;
  const reasons = risk.reasons.slice(0, 3);
  return (
    <Card padding="sm" className={cn('border-l-4', risk.band === 'high' ? 'border-l-critical-500' : risk.band === 'medium' ? 'border-l-warning-500' : 'border-l-success-500', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Sparkles className="h-4 w-4 text-primary-600" aria-hidden />
          AI risk guide{context ? ` ${context}` : ''}
        </p>
        <Badge tone={BAND_TONE[risk.band]} dot>{BAND_LABEL[risk.band]}</Badge>
      </div>
      <p className="mt-1.5 text-sm text-ink-muted">
        {risk.band === 'low'
          ? 'Nothing recorded so far raises this baby above the unit’s usual risk.'
          : <>About <span className={cn('font-semibold', BAND_TEXT[risk.band])}>{times(risk.timesUsual)}×</span> the unit’s usual risk of dying, from what is recorded.</>}
      </p>
      {reasons.length > 0 && (
        <ul className="mt-3 space-y-2">
          {reasons.map((r) => (
            <li key={r.id} className="text-sm leading-snug">
              <span className="font-medium text-ink">{r.label}.</span>{' '}
              <span className="text-ink-muted">{r.action}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs leading-snug text-ink-subtle">
        Learned on this device from {ward.trainedOn.toLocaleString('en-IN')} past stays in this hospital
        {ward.auc !== null && ` (accuracy ${ward.auc.toFixed(2)} on babies it did not learn from)`}.
        {risk.unknownFactors > 0 && ` ${risk.unknownFactors} factor${risk.unknownFactors === 1 ? ' was' : 's were'} not recorded.`}
        {' '}A guide to focus attention, not a diagnosis.
      </p>
    </Card>
  );
};
