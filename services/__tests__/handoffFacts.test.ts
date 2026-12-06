import { describe, expect, it } from 'vitest';
import { Patient, Unit } from '../../types';
import {
  handoffFacts, handoffPrompt, nameRoundsLabels, roundsLine, roundsPrompt, tidyAIText,
} from '../handoff/handoffFacts';

const NOW = Date.parse('2026-12-06T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const preterm = (over: Partial<Patient> = {}): Patient => ({
  id: 'p1',
  name: 'Rina Das',
  motherName: 'Mousumi Das',
  age: 1,
  ageUnit: 'days' as Patient['ageUnit'],
  gender: 'Female',
  unit: Unit.SNCU,
  admissionDate: hoursAgo(132),
  admissionDateTime: hoursAgo(132),
  dateOfBirth: hoursAgo(6 * 24 + 3),
  gestationalAgeWeeks: 31,
  gestationalAgeDays: 2,
  birthWeight: 1.42,
  currentWeight: 1.38,
  diagnosis: 'Preterm, RDS',
  indicationsForAdmission: ['Preterm', 'Respiratory distress'],
  outcome: 'In Progress',
  institutionId: 'inst-1',
  medications: [
    { name: 'Ampicillin', dose: '50 mg/kg', route: 'IV', frequency: 'BD', startDate: hoursAgo(3.2 * 24), isActive: true },
    { name: 'Gentamicin', dose: '5 mg/kg', route: 'IV', frequency: 'OD', startDate: hoursAgo(3.2 * 24), isActive: true },
    { name: 'Caffeine citrate', dose: '5 mg/kg', route: 'PO', frequency: 'OD', startDate: hoursAgo(100), isActive: true },
    { name: 'Phenobarbitone', dose: '5 mg/kg', route: 'IV', frequency: 'OD', startDate: hoursAgo(120), stopDate: hoursAgo(90), isActive: false },
  ],
  progressNotes: [
    { date: hoursAgo(72), note: 'Old note: admitted with grunting.' },
    { date: hoursAgo(20), note: 'Baby of Mousumi on CPAP, FiO2 40%.' },
    { date: hoursAgo(2), note: 'Rina Das on CPAP 6, FiO2 35%. Plan: CRP at 6 pm.', vitals: { temperature: '36.4', hr: '168', spo2: '91' } },
  ],
  ...over,
} as Patient);

describe('handoff facts', () => {
  it('keeps who, why, drugs running, latest vitals and the last day of notes', () => {
    const facts = handoffFacts(preterm(), NOW);
    expect(facts).toContain('Age 6 days, born at 31+2 weeks (now 32+1), birth weight 1.42 kg, now 1.38 kg, female, SNCU');
    expect(facts).toContain('Day 6 in hospital');
    expect(facts).toContain('Problems: Preterm, RDS; Respiratory distress');
    expect(facts).toContain('Ampicillin 50 mg/kg IV BD (day 4)');
    expect(facts).toContain('Caffeine citrate 5 mg/kg PO OD');
    expect(facts).not.toContain('Caffeine citrate 5 mg/kg PO OD (day');
    expect(facts).not.toContain('Phenobarbitone');
    expect(facts).toContain('Latest vitals (2 h ago): T 36.4, HR 168, SpO2 91%');
    expect(facts).toContain('20 h ago');
    expect(facts).not.toContain('Old note');
  });

  it('never shows the baby’s or parents’ names', () => {
    const facts = handoffFacts(preterm(), NOW);
    expect(facts).not.toMatch(/Rina|Mousumi|Das\b/);
    expect(facts).toContain('- 2 h ago: [name] on CPAP 6');
    expect(handoffPrompt(preterm(), 'night', NOW)).not.toMatch(/Rina|Mousumi/);
  });

  it('uses the latest note when none is from the last 24 hours', () => {
    const facts = handoffFacts(preterm({
      progressNotes: [
        { date: hoursAgo(80), note: 'First note.' },
        { date: hoursAgo(50), note: 'Second note: feeds 15 mL 2-hourly.' },
      ],
    }), NOW);
    expect(facts).toContain('2 days ago: Second note');
    expect(facts).not.toContain('First note');
  });

  it('describes an older child without newborn details', () => {
    const facts = handoffFacts({
      ...preterm(),
      unit: Unit.PICU,
      dateOfBirth: undefined,
      age: 2,
      ageUnit: 'years' as Patient['ageUnit'],
      gestationalAgeWeeks: undefined,
      birthWeight: undefined,
      currentWeight: 12,
      gender: 'Male',
      medications: [],
      progressNotes: [],
    } as Patient, NOW);
    expect(facts.split('\n')[0]).toBe('Age 2 years, weight 12 kg, male, PICU');
    expect(facts).not.toContain('born at');
    expect(facts).not.toContain('Drugs running');
  });

  it('asks for a short S/B/A/R note', () => {
    const prompt = handoffPrompt(preterm(), 'night', NOW);
    expect(prompt).toContain('night shift handoff for this baby in at most 60 words');
    expect(prompt).toContain('Facts:\nAge 6 days');
  });
});

describe('tidying the AI reply', () => {
  it('strips markdown, blank lines and extra lines', () => {
    const raw = '**Situation**: Day 6, 31-week preterm on CPAP\n\n**Background**: RDS\n- **Assessment**: FiO2 down to 35%\n**Recommendation**: CRP at 6 pm; watch SpO2 below 90\nExtra line\nAnother';
    expect(tidyAIText(raw, 5, 240)).toBe('S: Day 6, 31-week preterm on CPAP\nB: RDS\nA: FiO2 down to 35%\nR: CRP at 6 pm; watch SpO2 below 90\nExtra line');
  });

  it('cuts a runaway line at a word', () => {
    const out = tidyAIText(`A: ${'stable on CPAP '.repeat(40)}`, 5, 60);
    expect(out.length).toBeLessThanOrEqual(61);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('rounds list', () => {
  it('labels patients instead of naming them, then puts the names back', () => {
    const second = preterm({
      id: 'p2', name: 'Baby of Anjali', motherName: 'Anjali Bora', diagnosis: 'Neonatal jaundice',
      progressNotes: [{ date: hoursAgo(3), note: 'Baby of Anjali: bilirubin 16, on phototherapy.' }],
    });
    const { prompt, labels } = roundsPrompt([preterm(), second], Unit.SNCU, NOW);
    expect(prompt).toContain('rounds for the SNCU team');
    expect(prompt).toContain('[P1] Age 6 days');
    expect(prompt).toContain('[P2] Age 6 days');
    expect(prompt).not.toMatch(/Rina|Mousumi|Anjali/);
    const names: Record<string, string> = { p1: 'Rina Das', p2: 'Baby of Anjali' };
    expect(nameRoundsLabels('1. [P2] jaundice: phototherapy\n2. [P1] CPAP: wean', labels, (id) => names[id]))
      .toBe('1. Baby of Anjali jaundice: phototherapy\n2. Rina Das CPAP: wean');
  });

  it('keeps each patient to one line', () => {
    const line = roundsLine(preterm(), NOW);
    expect(line).not.toContain('\n');
    expect(line).toContain('antibiotics: Ampicillin 50 mg/kg IV BD (day 4), Gentamicin 5 mg/kg IV OD (day 4)');
  });
});
