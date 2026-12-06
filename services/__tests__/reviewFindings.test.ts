import { describe, expect, it } from 'vitest';
import type { AnalysisCase } from '../aiAnalysis/types';
import { reviewInsight, reviewSummary } from '../aiAnalysis/reviewFindings';

const death = (review?: NonNullable<AnalysisCase['death']>['review']): AnalysisCase => ({
  id: Math.random().toString(36),
  dataset: 'live',
  reportingInstitutionId: 'h',
  pregnancyId: 'x',
  stateId: 's',
  districtId: 'd',
  blockId: '',
  villageId: '',
  status: 'delivered',
  outcome: 'died',
  mother: {},
  unitStay: { facilityId: 'h', admittedAt: '2026-09-01T00:00:00.000Z', diagnoses: [], outcome: 'died' },
  death: { diedAt: '2026-09-02T00:00:00.000Z', ageHours: 30, place: 'facility', mainCause: 'sepsis', contributingCauses: [], verbalAutopsyDone: false, review },
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
});

describe('death reviews across deaths', () => {
  it('counts preventable deaths, delays and the factors named most', () => {
    const s = reviewSummary([
      death({ preventable: 'yes', delays: ['reaching'], factors: ['no-ambulance', 'cold-in-transit'] }),
      death({ preventable: 'possibly', delays: ['reaching', 'receiving'], factors: ['no-ambulance'] }),
      death({ preventable: 'no', delays: [], factors: [] }),
      death({ delays: ['seeking'], factors: ['care-sought-late'] }),
      death(),
    ]);
    expect(s).toMatchObject({ deaths: 5, reviewed: 4, preventable: 2, judged: 3 });
    expect(s.delays.map((d) => d.deaths)).toEqual([1, 2, 1]);
    expect(s.factors[0]).toMatchObject({ id: 'no-ambulance', deaths: 2, level: 'transport' });
    const insight = reviewInsight(s)!;
    expect(insight.headline).toBe('67% of reviewed deaths could have been prevented; most named: ambulance not available or late');
    expect(insight.action).toContain('Start with "Ambulance not available or late" (2 deaths)');
    expect(insight.caution).toBe('Too few reviewed deaths to see a pattern yet.');
  });

  it('asks for reviews when none has findings', () => {
    const insight = reviewInsight(reviewSummary([death(), death()]))!;
    expect(insight.headline).toBe('No death has review findings yet');
    expect(insight.action).toContain('Tick the review findings');
  });
});
