/**
 * Structured newborn death review: was the death preventable, which of the
 * three delays happened (as in the MoHFW Child Death Review), and the
 * avoidable factors at each level of care. Ticked, not written, so AI
 * Analysis can count them across deaths, units and districts.
 */
import type { DeathReviewFindings, Patient } from '../../types';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import { RISK_FACTORS } from '../aiAnalysis/riskFactors';
import { isOutborn } from './questions';

export type ReviewLevel = 'family' | 'transport' | 'birth-place' | 'unit';

export const REVIEW_LEVELS: Array<{ id: ReviewLevel; label: string }> = [
  { id: 'family', label: 'Family and community' },
  { id: 'transport', label: 'Transport and referral' },
  { id: 'birth-place', label: 'Where the baby was born or first seen' },
  { id: 'unit', label: 'This hospital' },
];

export type DelayId = NonNullable<DeathReviewFindings['delays']>[number];

export const DELAYS: Array<{ id: DelayId; label: string; hint: string }> = [
  { id: 'seeking', label: 'Delay 1 · seeking care', hint: 'Illness not recognised, or the family decided late to go to a facility.' },
  { id: 'reaching', label: 'Delay 2 · reaching care', hint: 'Transport, distance, cost, or being sent between facilities.' },
  { id: 'receiving', label: 'Delay 3 · receiving care', hint: 'Care at the facility was late or not adequate.' },
];

export interface ReviewFactor {
  id: string;
  level: ReviewLevel;
  label: string;
  /** Only for babies born elsewhere. */
  outbornOnly?: boolean;
}

export const DEATH_REVIEW_FACTORS: ReviewFactor[] = [
  { id: 'danger-signs-missed', level: 'family', label: 'Danger signs not recognised' },
  { id: 'care-sought-late', level: 'family', label: 'Care sought late' },
  { id: 'few-anc', level: 'family', label: 'Too few antenatal visits' },
  { id: 'home-birth', level: 'family', label: 'Born at home or on the way' },
  { id: 'cost', level: 'family', label: 'Cost of care or travel' },
  { id: 'left-against-advice', level: 'family', label: 'Refused care or left against advice' },

  { id: 'no-ambulance', level: 'transport', label: 'Ambulance not available or late' },
  { id: 'long-distance', level: 'transport', label: 'Long distance or bad road' },
  { id: 'cold-in-transit', level: 'transport', label: 'Not kept warm on the way', outbornOnly: true },
  { id: 'no-escort', level: 'transport', label: 'No health worker with the baby', outbornOnly: true },
  { id: 'not-informed', level: 'transport', label: 'Receiving unit not told beforehand', outbornOnly: true },
  { id: 'multiple-referrals', level: 'transport', label: 'Sent to more than one facility', outbornOnly: true },

  { id: 'unskilled-birth', level: 'birth-place', label: 'No skilled birth attendant' },
  { id: 'no-steroids', level: 'birth-place', label: 'No antenatal steroids before a preterm birth' },
  { id: 'poor-resuscitation', level: 'birth-place', label: 'Resuscitation at birth not adequate' },
  { id: 'late-referral', level: 'birth-place', label: 'Referred late', outbornOnly: true },
  { id: 'not-stabilised', level: 'birth-place', label: 'Not stabilised before referral (warmth, sugar, oxygen)', outbornOnly: true },
  { id: 'no-first-antibiotic', level: 'birth-place', label: 'First antibiotic dose not given before referral', outbornOnly: true },
  { id: 'avoidable-referral', level: 'birth-place', label: 'Could have been managed there', outbornOnly: true },

  { id: 'triage-delay', level: 'unit', label: 'Delay in being seen or treated' },
  { id: 'no-bed-equipment', level: 'unit', label: 'Bed, warmer, CPAP or ventilator not available' },
  { id: 'staff-shortage', level: 'unit', label: 'Too few nurses or doctors' },
  { id: 'drug-blood-shortage', level: 'unit', label: 'Drug, blood or test not available' },
  { id: 'infection-control', level: 'unit', label: 'Infection caught in hospital' },
  { id: 'monitoring-gap', level: 'unit', label: 'Warning signs missed' },
  { id: 'treatment-delay', level: 'unit', label: 'Treatment late or not as per protocol' },
];

export const REVIEW_FACTOR_BY_ID: Record<string, ReviewFactor> =
  Object.fromEntries(DEATH_REVIEW_FACTORS.map((f) => [f.id, f]));

export const PREVENTABLE_LABEL: Record<NonNullable<DeathReviewFindings['preventable']>, string> = {
  yes: 'Preventable',
  possibly: 'Possibly preventable',
  no: 'Not preventable',
};

/** AI Analysis risk factors that point to a review finding. */
const FROM_RISK_FACTOR: Record<string, { factor?: string; delay?: DelayId }> = {
  'arrived-cold': { factor: 'cold-in-transit' },
  'not-informed': { factor: 'not-informed' },
  'no-ambulance': { factor: 'no-ambulance' },
  'no-escort': { factor: 'no-escort' },
  'not-stabilised': { factor: 'not-stabilised' },
  'no-steroids-preterm': { factor: 'no-steroids' },
  'unskilled-attendant': { factor: 'unskilled-birth' },
  'fewer-than-4-anc': { factor: 'few-anc' },
  'home-birth': { factor: 'home-birth' },
  'long-travel-to-sncu': { factor: 'long-distance' },
  'late-antibiotics': { factor: 'treatment-delay' },
  'overcrowded-unit': { factor: 'no-bed-equipment' },
  'delay-deciding': { delay: 'seeking' },
  'delay-reaching': { delay: 'reaching' },
  'delay-care': { delay: 'receiving' },
};

/** Findings the record already points to, from the risk factors present. */
export const suggestedFindings = (presentRiskFactorIds: string[], outborn: boolean): { factors: string[]; delays: DelayId[] } => {
  const factors: string[] = [];
  const delays: DelayId[] = [];
  for (const id of presentRiskFactorIds) {
    const hit = FROM_RISK_FACTOR[id];
    if (!hit) continue;
    if (hit.factor && (outborn || !REVIEW_FACTOR_BY_ID[hit.factor]?.outbornOnly) && !factors.includes(hit.factor)) factors.push(hit.factor);
    if (hit.delay && !delays.includes(hit.delay)) delays.push(hit.delay);
  }
  return { factors, delays };
};

/** True when the review has any finding recorded. */
export const hasFindings = (f?: DeathReviewFindings): boolean =>
  !!f && (!!f.preventable || (f.delays?.length ?? 0) > 0 || (f.factors?.length ?? 0) > 0);

/** Findings the baby's own record points to (risk factors present, timed delays). */
export const findingsSuggestedByRecord = (patient: Patient): { factors: string[]; delays: DelayId[] } => {
  const c = patientToCase({ ...patient, isDraft: false } as Patient);
  if (!c) return { factors: [], delays: [] };
  const ctx = makeContext([]);
  const present = RISK_FACTORS.filter((f) => f.test(c, ctx) === true).map((f) => f.id);
  return suggestedFindings(present, isOutborn(patient));
};
