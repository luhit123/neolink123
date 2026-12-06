/**
 * Structured newborn death review: preventable?, the three delays, and the
 * avoidable factors at each level. Ticks, so AI Analysis can count them.
 */
import React from 'react';
import type { DeathReviewFindings } from '../../types';
import { Button } from '../ui';
import { Chips, MultiChips } from './controls';
import {
  DEATH_REVIEW_FACTORS, DELAYS, DelayId, PREVENTABLE_LABEL, REVIEW_FACTOR_BY_ID, REVIEW_LEVELS,
} from '../../services/background/deathReview';

const PREVENTABLE = (['yes', 'possibly', 'no'] as const).map((value) => ({ value, label: PREVENTABLE_LABEL[value] }));
const DELAY_OPTIONS = DELAYS.map((d) => ({ value: d.id, label: d.label }));

const DeathReviewFields: React.FC<{
  value: DeathReviewFindings | undefined;
  onChange: (next: DeathReviewFindings) => void;
  outborn: boolean;
  suggested: { factors: string[]; delays: DelayId[] };
  disabled?: boolean;
}> = ({ value, onChange, outborn, suggested, disabled }) => {
  const v = value ?? {};
  const factors = v.factors ?? [];
  const delays = v.delays ?? [];
  const missingSuggestions = [
    ...suggested.delays.filter((d) => !delays.includes(d)).map((d) => DELAYS.find((x) => x.id === d)!.label),
    ...suggested.factors.filter((f) => !factors.includes(f)).map((f) => REVIEW_FACTOR_BY_ID[f]?.label).filter(Boolean),
  ];

  const useSuggestions = () => onChange({
    ...v,
    delays: [...new Set([...delays, ...suggested.delays])],
    factors: [...new Set([...factors, ...suggested.factors])],
  });

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div>
        <p className="mb-1.5 text-xs font-semibold text-indigo-800">Could this death have been prevented?</p>
        <Chips label="Could this death have been prevented?" options={PREVENTABLE} value={v.preventable} onChange={(p) => onChange({ ...v, preventable: p })} />
      </div>

      {missingSuggestions.length > 0 && (
        <div className="rounded-lg border border-indigo-200 bg-white px-3 py-2">
          <p className="text-xs text-indigo-900">The record points to: {missingSuggestions.join(', ')}.</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={useSuggestions}>Tick these</Button>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-semibold text-indigo-800">Delays (MoHFW three delays)</p>
        <MultiChips<DelayId> label="Delays" options={DELAY_OPTIONS} value={delays.length ? delays : undefined} onChange={(d) => onChange({ ...v, delays: d ?? [] })} />
        <ul className="mt-1.5 space-y-0.5 text-xs text-indigo-800/80">
          {DELAYS.map((d) => <li key={d.id}><span className="font-medium">{d.label.split(' · ')[0]}:</span> {d.hint}</li>)}
        </ul>
      </div>

      {REVIEW_LEVELS.map((level) => {
        const options = DEATH_REVIEW_FACTORS
          .filter((f) => f.level === level.id && (outborn || !f.outbornOnly || factors.includes(f.id)))
          .map((f) => ({ value: f.id, label: f.label }));
        if (!options.length) return null;
        const ids = options.map((o) => o.value);
        const chosen = factors.filter((f) => ids.includes(f));
        return (
          <div key={level.id}>
            <p className="mb-1.5 text-xs font-semibold text-indigo-800">{level.label}</p>
            <MultiChips
              label={level.label}
              options={options}
              value={chosen.length ? chosen : undefined}
              onChange={(next) => onChange({ ...v, factors: [...factors.filter((f) => !ids.includes(f)), ...(next ?? [])] })}
            />
          </div>
        );
      })}
    </fieldset>
  );
};

export default DeathReviewFields;
