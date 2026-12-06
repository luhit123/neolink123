import { Patient, Unit } from '../types';
import { getCanonicalOutcome, getPatientDeathDate } from '../utils/analytics';

export type DeathReviewGapSeverity = 'critical' | 'warning' | 'info';

export interface DeathReviewGap {
  id: string;
  severity: DeathReviewGapSeverity;
  title: string;
  detail: string;
  action: string;
}

export interface DeathReviewReadiness {
  patientId: string;
  status: 'Action required' | 'Ready for review' | 'Complete';
  completionPercentage: number;
  gaps: DeathReviewGap[];
  reviewFields: Array<{ label: string; complete: boolean; detail: string }>;
}

const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

export const getDeathReviewReadiness = (
  patient: Patient,
  now: Date = new Date()
): DeathReviewReadiness | null => {
  if (getCanonicalOutcome(patient) !== 'Deceased') return null;

  const certificate = patient.savedDeathCertificate;
  const deathDate = getPatientDeathDate(patient);
  const gaps: DeathReviewGap[] = [];
  const reviewFields: DeathReviewReadiness['reviewFields'] = [];

  const addField = (label: string, complete: boolean, detail: string) => {
    reviewFields.push({ label, complete, detail });
  };

  if (!certificate) {
    gaps.push({
      id: 'certificate-missing',
      severity: 'critical',
      title: 'Death certificate not completed',
      detail: 'The death is recorded, but the MCCD/death-review record is not saved.',
      action: 'Open the death certificate and complete the review fields.',
    });
  }

  const hasDateTime = Boolean(certificate?.dateOfDeath && certificate?.timeOfDeath) || Boolean(patient.dateOfDeath && patient.timeOfDeath);
  addField('Death date and time', hasDateTime, 'Required for a reliable chronology and notification clock.');
  if (!hasDateTime) {
    gaps.push({
      id: 'death-time-missing',
      severity: 'critical',
      title: 'Death date or time is missing',
      detail: 'The record cannot support a complete event timeline without a documented date and time of death.',
      action: 'Verify and record the exact death date and time.',
    });
  }

  const partI = certificate?.causeOfDeathPartI;
  const hasCauseSequence = Boolean(partI?.immediateCause && (partI?.underlyingCause || partI?.antecedentCause));
  addField('Cause-of-death sequence', hasCauseSequence, 'Immediate and antecedent/underlying causes should be linked as a causal sequence.');
  if (!hasCauseSequence) {
    gaps.push({
      id: 'cause-sequence-incomplete',
      severity: 'critical',
      title: 'Cause-of-death sequence is incomplete',
      detail: 'The record needs an immediate cause and an antecedent or underlying cause where applicable.',
      action: 'Complete the WHO/ICD cause-of-death sequence and verify the coding.',
    });
  }

  const hasCourse = hasText(certificate?.clinicalCourseSummary) || (patient.progressNotes || []).length >= 2;
  addField('Clinical chronology', hasCourse, 'The clinical course should show admission, major events, escalation, and terminal events.');
  if (!hasCourse) {
    gaps.push({
      id: 'clinical-chronology-missing',
      severity: 'warning',
      title: 'Clinical chronology is thin',
      detail: 'There are not enough structured notes or a saved course summary to support a meaningful review.',
      action: 'Add a time-ordered course summary and preserve key interventions.',
    });
  }

  const resuscitationRequired = certificate?.resuscitationAttempted ?? patient.resuscitationRequired;
  const hasResuscitationDetail = !resuscitationRequired || hasText(certificate?.resuscitationDetails || patient.resuscitationDetails) || hasText(certificate?.terminalEvents);
  addField('Resuscitation and terminal events', hasResuscitationDetail, 'If resuscitation was attempted, the response, duration, and stopping decision should be recorded.');
  if (!hasResuscitationDetail) {
    gaps.push({
      id: 'resuscitation-detail-missing',
      severity: 'critical',
      title: 'Resuscitation detail is missing',
      detail: 'The record indicates resuscitation, but does not preserve enough detail for a safety review.',
      action: 'Document start time, key interventions, response, duration, and reason for stopping.',
    });
  }

  const hasReviewClassification = Boolean(certificate?.deathClassification && certificate?.nhmDeathCategory);
  addField('Review classification', hasReviewClassification, 'Classify the death and select the relevant NHM/child-death review category.');
  if (!hasReviewClassification) {
    gaps.push({
      id: 'classification-missing',
      severity: 'warning',
      title: 'Death-review classification is missing',
      detail: 'Without a classification and category, mortality patterns cannot be compared reliably.',
      action: 'Complete the death classification and NHM category after clinical verification.',
    });
  }

  const isNeonatal = patient.unit === Unit.NICU || patient.unit === Unit.SNCU;
  const hasNotification = Boolean(certificate?.nhmCDRFormCompleted && certificate?.deathNotifiedToCMO);
  addField('Notification and CDR status', hasNotification, 'Facility-based newborn/child death review status should be visible and traceable.');
  if (!hasNotification) {
    const deathAge = deathDate ? now.getTime() - deathDate.getTime() : 0;
    const overdue = deathAge > 48 * 60 * 60 * 1000;
    gaps.push({
      id: 'notification-or-cdr-missing',
      severity: overdue && isNeonatal ? 'critical' : 'warning',
      title: overdue && isNeonatal ? 'Death-review notification may be overdue' : 'Notification or CDR status is incomplete',
      detail: isNeonatal
        ? 'The record does not show both CDR completion and CMO notification.'
        : 'The record does not show a completed child-death review and notification trail.',
      action: 'Confirm the local notification requirement and update the CDR status.',
    });
  }

  const hasLearningAction = hasText(certificate?.qualityImprovementAction) && hasText(certificate?.reviewOwner);
  addField('Learning action and owner', hasLearningAction, 'A death review should result in a verified improvement action with a named owner, not only a certificate.');
  if (!hasLearningAction) {
    gaps.push({
      id: 'learning-action-missing',
      severity: 'info',
      title: 'Learning action or owner is missing',
      detail: 'A completed certificate is not the same as a completed mortality review. The action must be owned.',
      action: 'Record the verified learning point or modifiable factor and assign a responsible owner.',
    });
  }

  const findings = certificate?.reviewFindings;
  const hasFindings = !!findings?.preventable
    && (findings.preventable === 'no' || (findings.delays?.length ?? 0) > 0 || (findings.factors?.length ?? 0) > 0);
  addField('Review findings', hasFindings, 'Preventable or not, the delays and the avoidable factors, ticked so they can be counted across deaths.');
  if (!hasFindings) {
    gaps.push({
      id: 'findings-missing',
      severity: 'info',
      title: 'Review findings are not ticked',
      detail: 'Written notes cannot be counted. AI Analysis needs the preventability, the delays and the avoidable factors as ticks.',
      action: 'In the death certificate review section, tick whether the death was preventable, the delays and the avoidable factors.',
    });
  }

  const reviewClosed = certificate?.reviewStatus === 'Closed';
  addField('Review closure', reviewClosed, 'Close the review only after the action has been assigned and the team has recorded the response.');
  if (!reviewClosed) {
    gaps.push({
      id: 'review-not-closed',
      severity: 'info',
      title: 'Mortality review is not closed',
      detail: `Current review status: ${certificate?.reviewStatus || 'Not started'}.`,
      action: 'Track the action to completion, then mark the review closed after verification.',
    });
  }

  const completeCount = reviewFields.filter((field) => field.complete).length;
  const completionPercentage = reviewFields.length > 0 ? Math.round((completeCount / reviewFields.length) * 100) : 0;
  const criticalGaps = gaps.filter((gap) => gap.severity === 'critical').length;

  return {
    patientId: patient.id,
    status: criticalGaps > 0 ? 'Action required' : gaps.length > 0 ? 'Ready for review' : 'Complete',
    completionPercentage,
    gaps,
    reviewFields,
  };
};
