import { describe, expect, it } from 'vitest';
import { Patient, Unit } from '../../types';
import { getDeathReviewReadiness } from '../deathReviewService';

const basePatient = (certificate?: Record<string, unknown>): Patient => ({
  id: 'deceased-1',
  name: 'Deceased test patient',
  age: 2,
  ageUnit: 'days' as Patient['ageUnit'],
  gender: 'Male',
  admissionDate: '2026-08-08T08:00:00.000Z',
  dateOfDeath: '2026-08-10T08:00:00.000Z',
  timeOfDeath: '08:00',
  diagnosis: 'Respiratory failure',
  progressNotes: [
    { date: '2026-08-08T09:00:00.000Z', note: 'Admitted' },
    { date: '2026-08-10T07:00:00.000Z', note: 'Terminal event documented' },
  ],
  outcome: 'Deceased',
  unit: Unit.NICU,
  institutionId: 'institution-1',
  institutionName: 'Test institution',
  savedDeathCertificate: certificate as unknown as Patient['savedDeathCertificate'],
});

const completeCertificate = {
  dateOfDeath: '2026-08-10',
  timeOfDeath: '08:00',
  deathClassification: 'Expected death',
  nhmDeathCategory: 'Other',
  causeOfDeathPartI: { immediateCause: 'Respiratory failure', underlyingCause: 'Sepsis' },
  clinicalCourseSummary: 'Admitted, deteriorated, escalated, and resuscitation outcome documented.',
  terminalEvents: 'Cardiorespiratory arrest; resuscitation response documented.',
  resuscitationAttempted: false,
  nhmCDRFormCompleted: true,
  deathNotifiedToCMO: true,
  qualityImprovementAction: 'Introduce a senior review checklist for deterioration handover.',
  modifiableFactors: ['Handover documentation'],
  reviewFindings: { preventable: 'possibly', delays: ['receiving'], factors: ['monitoring-gap'] },
  reviewStatus: 'Closed',
  reviewOwner: 'Quality lead',
  reviewDueDate: '2026-08-17',
};

describe('death review readiness', () => {
  it('does not treat an AI summary as a completed review', () => {
    const readiness = getDeathReviewReadiness(basePatient({
      aiDeathSummary: 'Generated summary',
      aiCauseOfDeathAnalysis: 'Generated analysis',
    }), new Date('2026-08-10T12:00:00.000Z'));

    expect(readiness?.status).toBe('Action required');
    expect(readiness?.gaps.map((gap) => gap.id)).toEqual(expect.arrayContaining([
      'learning-action-missing',
      'findings-missing',
      'review-not-closed',
    ]));
  });

  it('marks a record complete only after the structured learning loop is closed', () => {
    const readiness = getDeathReviewReadiness(basePatient(completeCertificate), new Date('2026-08-10T12:00:00.000Z'));

    expect(readiness?.status).toBe('Complete');
    expect(readiness?.completionPercentage).toBe(100);
    expect(readiness?.gaps).toHaveLength(0);
  });
});
