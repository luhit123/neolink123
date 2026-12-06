/**
 * A first draft of the facility death review, built on the device from the
 * baby's own record: the facts, the AI risk guide's reasons, every risk factor
 * present (grouped before birth / at birth / getting to care / in the unit,
 * which follows the "three delays" used in MoHFW Child Death Review), what was
 * not recorded, and the questions for the review meeting.
 *
 * Nothing is sent to an AI service: the review team edits and completes it.
 */
import type { Patient } from '../../types';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import { RISK_FACTORS, RiskDomain } from '../aiAnalysis/riskFactors';
import { CAUSE_INFO } from '../aiAnalysis/insights';
import { getDeathReviewReadiness } from '../deathReviewService';
import { ORIGIN_LABEL, toStay } from './unitPerformance';
import type { PatientRisk } from './wardRisk';
import { BAND_LABEL } from './wardRisk';

export interface DraftFactor { id: string; label: string; action: string }

export interface DraftStage {
  id: 'before-birth' | 'birth' | 'getting-to-care' | 'in-unit';
  label: string;
  factors: DraftFactor[];
}

export interface DeathReviewDraft {
  title: string;
  facts: string[];
  cause: string;
  aiRisk: PatientRisk | null;
  stages: DraftStage[];
  notRecorded: string[];
  recordGaps: Array<{ title: string; action: string }>;
  questions: string[];
}

const STAGES: Array<{ id: DraftStage['id']; label: string; domains: RiskDomain[] }> = [
  { id: 'before-birth', label: 'Before birth', domains: ['mother', 'pregnancy-care', 'maternal-illness', 'anemia'] },
  { id: 'birth', label: 'At birth', domains: ['delivery', 'newborn'] },
  { id: 'getting-to-care', label: 'Getting to care', domains: ['access-referral'] },
  { id: 'in-unit', label: 'In the unit', domains: ['facility-care', 'labs'] },
];

/** Details that matter most for a newborn death review, and the factor that needs each. */
const KEY_DETAILS: Array<{ factorId: string; what: string }> = [
  { factorId: 'low-birth-weight', what: 'Birth weight' },
  { factorId: 'preterm', what: 'Gestational age' },
  { factorId: 'arrived-cold', what: 'Temperature on arrival' },
  { factorId: 'arrived-low-sugar', what: 'Blood sugar on arrival' },
  { factorId: 'no-steroids-preterm', what: 'Antenatal steroids' },
  { factorId: 'fewer-than-4-anc', what: 'Antenatal visits' },
];

const fmtDateTime = (t: number) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const buildDeathReviewDraft = (patient: Patient, aiRisk: PatientRisk | null = null): DeathReviewDraft => {
  const stay = toStay(patient);
  const c = patientToCase({ ...patient, isDraft: false } as Patient);
  const ctx = makeContext([]);
  const present = c ? RISK_FACTORS.filter((f) => f.domain !== 'season' && f.test(c, ctx) === true) : [];
  const unknown = new Set(c ? RISK_FACTORS.filter((f) => f.test(c, ctx) == null).map((f) => f.id) : []);

  const facts: string[] = [];
  if (stay) {
    facts.push(`Admitted ${fmtDateTime(stay.admittedAt)}${stay.endedAt ? `, died ${fmtDateTime(stay.endedAt)}` : ''}`);
    if (stay.hoursAfterAdmission !== null) {
      const h = stay.hoursAfterAdmission;
      facts.push(h < 48 ? `Died ${Math.round(h)} hours after admission` : `Died on day ${Math.floor(h / 24) + 1} of the stay`);
    }
    const baby = [
      stay.birthWeightG !== null ? `${(stay.birthWeightG / 1000).toFixed(2)} kg at birth` : null,
      stay.gestationWeeks !== null ? `${stay.gestationWeeks} weeks` : null,
      stay.origin !== 'unknown' ? ORIGIN_LABEL[stay.origin] : null,
      stay.admissionTempC !== null ? `${stay.admissionTempC.toFixed(1)} °C on arrival` : null,
    ].filter(Boolean);
    if (baby.length) facts.push(baby.join(' · '));
  }
  const certCause = patient.savedDeathCertificate?.causeOfDeathPartI;
  const writtenCause = [certCause?.immediateCause, certCause?.antecedentCause, certCause?.underlyingCause].filter(Boolean).join(' ← ')
    || patient.diagnosisAtDeath || '';
  const cause = stay?.cause ? `${CAUSE_INFO[stay.cause]?.label ?? stay.cause}${writtenCause ? ` (recorded: ${writtenCause})` : ''}` : writtenCause || 'Not recorded';

  const stages = STAGES.map((s) => ({
    id: s.id,
    label: s.label,
    factors: present.filter((f) => s.domains.includes(f.domain)).map((f) => ({ id: f.id, label: f.label, action: f.action })),
  }));

  const notRecorded = KEY_DETAILS
    .filter((k) => unknown.has(k.factorId))
    // Steroids only matter for preterm babies; skip them when gestation shows term.
    .filter((k) => k.factorId !== 'no-steroids-preterm' || (stay?.gestationWeeks ?? 0) < 34)
    // Arrival measures are only asked of babies brought from elsewhere.
    .filter((k) => !['arrived-cold', 'arrived-low-sugar'].includes(k.factorId) || (stay?.origin !== 'inborn'))
    .map((k) => k.what);

  const readiness = getDeathReviewReadiness(patient);
  const recordGaps = (readiness?.gaps ?? []).map((g) => ({ title: g.title, action: g.action }));

  const outborn = stay ? stay.origin === 'outborn-facility' || stay.origin === 'outborn-community' : false;
  const questions = [
    'Could this death have been prevented, and at which stage?',
    outborn
      ? 'Delays: was care sought in time, how long did the journey take, and was the baby kept warm and fed on the way?'
      : 'Was the risk known before or at birth, and was the baby kept warm and breathing well from the first minutes?',
    'After admission: were warmth, oxygen or CPAP, antibiotics and feeding started on time, and was the baby reviewed when signs changed?',
    'What one change in this unit would most likely prevent a similar death?',
  ];

  return {
    title: `Death review draft: ${patient.name || 'Unnamed baby'}`,
    facts,
    cause,
    aiRisk,
    stages,
    notRecorded,
    recordGaps,
    questions,
  };
};

/** Plain text for copying into the review form or a message. */
export const draftToText = (d: DeathReviewDraft): string => {
  const lines: string[] = [d.title, '', ...d.facts, `Cause: ${d.cause}`, ''];
  if (d.aiRisk) {
    lines.push(`AI risk guide on the record: ${BAND_LABEL[d.aiRisk.band]}${d.aiRisk.reasons.length ? ` (${d.aiRisk.reasons.map((r) => r.label).join(', ')})` : ''}`, '');
  }
  d.stages.forEach((s) => {
    lines.push(`${s.label}:`);
    if (s.factors.length) s.factors.forEach((f) => lines.push(`- ${f.label}. ${f.action}`));
    else lines.push('- No risk factor recorded');
  });
  if (d.notRecorded.length) lines.push('', `Not recorded: ${d.notRecorded.join(', ')}`);
  if (d.recordGaps.length) {
    lines.push('', 'To complete:');
    d.recordGaps.forEach((g) => lines.push(`- ${g.title}. ${g.action}`));
  }
  lines.push('', 'Questions for the review meeting:');
  d.questions.forEach((q, i) => lines.push(`${i + 1}. ${q}`));
  lines.push('', 'Drafted by NeoLink from the record. Check and complete before filing.');
  return lines.join('\n');
};
