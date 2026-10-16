import { describe, expect, it, vi } from 'vitest';

vi.mock('../aiProxyClient', () => ({ callGeminiProxy: vi.fn(), callOpenAIProxy: vi.fn() }));

import { callGeminiProxy, callOpenAIProxy } from '../aiProxyClient';
import { findUnverifiedNumbers, writeAISummary } from '../aiAnalysis/aiNarrative';
import { hospitalFacts } from '../aiAnalysis/summaryFacts';
import { hospitalRates, weightBandMortality, monthlyUnitTrend, factorCompleteness } from '../aiAnalysis/hospitalMetrics';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import type { AnalysisCase } from '../aiAnalysis/types';

const facts = {
  'Deaths in the unit': { value: 12.4, range_95: [9.1, 16.7], events: 31, out_of: 250 },
  'Deaths within 24 hours of admission': { value: 41.9 },
  period: 'Jan 2026 – Sep 2026',
};

describe('checking the numbers an AI summary writes', () => {
  it('accepts numbers from the facts, with normal rounding', () => {
    expect(findUnverifiedNumbers('12.4% of 250 babies died (31 deaths); 42% within 24 hours', facts)).toEqual([]);
    expect(findUnverifiedNumbers('About 12% died', facts)).toEqual([]);
    expect(findUnverifiedNumbers('From Jan 2026 to Sep 2026', facts)).toEqual([]);
  });

  it('flags numbers that are not in the facts', () => {
    expect(findUnverifiedNumbers('18.2% of babies died', facts)).toEqual(['18.2']);
    expect(findUnverifiedNumbers('Deaths rose to 57', facts)).toEqual(['57']);
  });

  it('reads Assamese and Hindi digits', () => {
    expect(findUnverifiedNumbers('মৃত্যুৰ হাৰ ১২.৪%', facts)).toEqual([]);
    expect(findUnverifiedNumbers('मृत्यु दर ९९%', facts)).toEqual(['99']);
  });

  it('allows small counting numbers', () => {
    expect(findUnverifiedNumbers('three priorities, step 2 and 3 hospitals', facts)).toEqual([]);
  });
});

describe('writing the summary', () => {
  const reply = JSON.stringify({
    headline: '12.4% of admitted babies died; 42% of deaths came within a day.',
    findings: ['Deaths reached 31 of 250.', 'A made-up figure of 77 appears here.'],
    priorities: [{ action: 'Stabilise before transfer', who: 'Facility in-charge', why: 'Early deaths' }],
    caution: 'Small numbers.',
  });

  it('uses OpenAI, parses the reply and checks every number', async () => {
    vi.mocked(callOpenAIProxy).mockResolvedValueOnce({ text: reply });
    const s = await writeAISummary(facts, 'English');
    expect(s.provider).toBe('OpenAI GPT-4o');
    expect(s.headline).toContain('12.4%');
    expect(s.priorities).toHaveLength(1);
    expect(s.unverifiedNumbers).toEqual(['77']);
    const sent = JSON.stringify(vi.mocked(callOpenAIProxy).mock.calls[0][0]);
    expect(sent).toContain('Use ONLY numbers that appear in FACTS');
    expect(sent).toContain('"jsonMode":true');
  });

  it('falls back to Gemini when OpenAI fails', async () => {
    vi.mocked(callOpenAIProxy).mockRejectedValueOnce(new Error('down'));
    vi.mocked(callGeminiProxy).mockResolvedValueOnce({ candidates: [{ content: { parts: [{ text: reply }] } }] });
    const s = await writeAISummary(facts, 'Hindi');
    expect(s.provider).toBe('Google Gemini');
    expect(s.language).toBe('Hindi');
  });

  it('reports the failure when both providers fail', async () => {
    vi.mocked(callOpenAIProxy).mockRejectedValueOnce(new Error('openai down'));
    vi.mocked(callGeminiProxy).mockRejectedValueOnce(new Error('402'));
    await expect(writeAISummary(facts)).rejects.toThrow('openai down');
  });
});

describe('what is sent to the AI', () => {
  it('contains totals and rates only, no patient records', () => {
    const cases = Array.from({ length: 40 }, (_, i): AnalysisCase => ({
      id: `neolink-p${i}`, dataset: 'live', origin: 'neolink-admission', reportingInstitutionId: 'h', pregnancyId: `x${i}`,
      stateId: 's', districtId: 'd', blockId: '', villageId: '', status: 'delivered', outcome: i < 5 ? 'died' : 'alive',
      mother: {}, delivery: { birthAt: '2026-01-01T00:00:00Z', birthWeightG: i < 10 ? 1400 : 3000 },
      unitStay: { facilityId: 'h', admittedAt: `2026-0${1 + (i % 6)}-02T00:00:00Z`, diagnoses: ['secret diagnosis text'], outcome: i < 5 ? 'died' : 'discharged', inborn: i % 2 === 0 },
      neolinkPatientId: `patient-${i}`, createdAt: '', updatedAt: '',
    }));
    const f = hospitalFacts({
      period: 'Jan – Jun 2026', place: 'Hospital', rates: hospitalRates(cases), bands: weightBandMortality(cases),
      trend: monthlyUnitTrend(cases), causes: [], hospitals: [], linked: [], completeness: factorCompleteness(cases, makeContext([])),
      factorsChecked: 62,
    });
    const json = JSON.stringify(f);
    expect(json).toContain('"finished_stays":40');
    expect(json).not.toContain('patient-');
    expect(json).not.toContain('secret diagnosis');
    expect(json).not.toContain('neolink-p');
  });
});
