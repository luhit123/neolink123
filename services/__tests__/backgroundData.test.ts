import { describe, expect, it, vi } from 'vitest';

vi.mock('../aiProxyClient', () => ({ callOpenAIProxy: vi.fn() }));
vi.mock('../aiAnalysis/aiNarrative', () => ({ hasAIConsent: vi.fn(async () => false) }));

import { AdmissionType, ModeOfDelivery } from '../../types';
import type { LabResult, Patient } from '../../types';
import { callOpenAIProxy } from '../aiProxyClient';
import {
  foundToResult, labFlag, pendingNoteLabs, readLabsFromNotes, readLabsOnDevice, toStandardUnit, validateAILabs,
} from '../background/labs';
import {
  arrivalMeasures, backgroundProgress, celsius, informedBeforehand, isAsked, QUESTIONS,
} from '../background/questions';
import { hasFindings, suggestedFindings } from '../background/deathReview';
import { levelFromName, transferCareFromText } from '../background/labels';

const NOW = Date.parse('2026-12-06T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const T = hoursAgo(2);

describe('lab results read from notes', () => {
  it('reads the usual ways results are written, each in one unit', () => {
    const note = 'Reports: CRP 38 mg/L. Platelets 92,000. TSB 13.8 mg/dL.\n'
      + 'Blood culture: grew Klebsiella pneumoniae, resistant to ampicillin, gentamicin and cefotaxime, sensitive to meropenem.\n'
      + 'Plan: change antibiotics as per sensitivity.';
    const found = readLabsOnDevice(note, T);
    expect(found.map((f) => [f.test, f.value ?? f.organism])).toEqual([
      ['crp', 38], ['bilirubin', 13.8], ['platelets', 92], ['blood-culture', 'Klebsiella pneumoniae'],
    ]);
    const culture = found[3];
    expect([...culture.resistantTo!].sort()).toEqual(['Ampicillin', 'Cefotaxime', 'Gentamicin']);
    expect(culture.sensitiveTo).toEqual(['Meropenem']);
    expect(labFlag(culture)).toBe('resistant');
    expect(labFlag({ test: 'platelets', value: 92 })).toBe('low');
    expect(labFlag({ test: 'crp', value: 38 })).toBe('high');
  });

  it('converts units and refuses a number it cannot read safely', () => {
    expect(toStandardUnit('crp', '2.4', 'mg/dl')).toBe(24);
    expect(toStandardUnit('glucose', '2.2', 'mmol/L')).toBe(40);
    expect(toStandardUnit('glucose', '4')).toBeNull();
    expect(toStandardUnit('bilirubin', '220', 'µmol/L')).toBe(12.9);
    expect(toStandardUnit('platelets', '1.2', 'lakh')).toBe(120);
    expect(toStandardUnit('platelets', '1,50,000')).toBe(150);
    expect(toStandardUnit('platelets', '1.5')).toBeNull();
    expect(toStandardUnit('tlc', '12000')).toBe(12);
    expect(toStandardUnit('crp', '900', 'mg/L')).toBeNull();
  });

  it('leaves out the mother’s results, tests still pending, "<" values and times', () => {
    const text = [
      'Mother’s Hb 9.2 g/dl.',
      'GRBS 6 hourly.',
      'CRP <6 mg/L.',
      'Direct bilirubin 1.2 mg/dl.',
      'Blood culture sent.',
      'Urine culture: grew E. coli.',
      'RBS 4.',
    ].join('\n');
    expect(readLabsOnDevice(text, T)).toEqual([]);
  });

  it('keeps an AI suggestion only when its words and number are in the note', () => {
    const notes = [{ text: 'Day 2. CRP 24 mg/L. Blood culture grew Klebsiella, resistant to gentamicin and cefotaxime.', takenAt: T }];
    const { results, dropped } = validateAILabs([
      { note: 1, test: 'crp', value: '24', unit: 'mg/L', evidence: 'CRP 24 mg/L' },
      { note: 1, test: 'crp', value: '48', unit: 'mg/L', evidence: 'CRP 48 mg/L' },
      { note: 1, test: 'glucose', value: '30', unit: 'mg/dL', evidence: 'CRP 24 mg/L' },
      { note: 2, test: 'crp', value: '24', evidence: 'CRP 24 mg/L' },
      {
        note: 1, test: 'blood-culture', growth: 'grew', organism: 'Klebsiella',
        resistantTo: ['gentamicin', 'cefotaxime', 'meropenem'], evidence: 'Blood culture grew Klebsiella',
      },
    ], notes);
    expect(dropped).toBe(3);
    expect(results[0]).toMatchObject({ test: 'crp', value: 24, takenAt: T });
    expect(results[1]).toMatchObject({ test: 'blood-culture', growth: 'grew', organism: 'Klebsiella pneumoniae' });
    // Meropenem is not in the note, so it is not kept.
    expect([...results[1].resistantTo!].sort()).toEqual(['Cefotaxime', 'Gentamicin']);
  });

  it('suggests only results the lab list does not have yet', () => {
    const listed: LabResult = { id: 'l1', test: 'crp', value: 38, takenAt: hoursAgo(3), source: 'entered' };
    const patient: Partial<Patient> = {
      progressNotes: [
        { date: hoursAgo(30), note: 'CRP 12 mg/L.' },
        { date: hoursAgo(2), note: 'CRP 38 mg/L. Platelets 92,000.' },
      ],
      labResults: [listed],
    };
    expect(pendingNoteLabs(patient, hoursAgo(10)).map((f) => [f.test, f.value])).toEqual([['platelets', 92]]);
    expect(pendingNoteLabs(patient, '').map((f) => [f.test, f.value])).toEqual([['crp', 12], ['platelets', 92]]);
  });

  it('reads on the device when AI is off for the account', async () => {
    const reading = await readLabsFromNotes([{ text: 'CRP 38 mg/L', takenAt: T }], ['Rina']);
    expect(reading.method).toBe('on-device');
    expect(reading.results.map((f) => [f.test, f.value])).toEqual([['crp', 38]]);
    expect(callOpenAIProxy).not.toHaveBeenCalled();
  });

  it('keeps the words a confirmed result came from', () => {
    const r = foundToResult({ test: 'crp', value: 38, takenAt: T, evidence: 'CRP 38 mg/L' }, 'Dr. A', new Date(NOW));
    expect(r).toMatchObject({ test: 'crp', value: 38, takenAt: T, source: 'note', sourceText: 'CRP 38 mg/L', addedBy: 'Dr. A' });
    expect(r).not.toHaveProperty('growth');
    expect(r).not.toHaveProperty('resistantTo');
  });
});

describe('measures on arrival', () => {
  const base = { admissionDate: hoursAgo(10), admissionDateTime: hoursAgo(10) } as Partial<Patient>;

  it('reads a temperature in °C or °F', () => {
    expect(celsius('36.2')).toBe(36.2);
    expect(celsius('97.5')).toBe(36.4);
    expect(celsius('35,5')).toBe(35.5);
    expect(celsius('120')).toBeNull();
    expect(celsius('')).toBeNull();
  });

  it('takes what was entered, then the admission vitals, then the first note within 6 hours', () => {
    expect(arrivalMeasures({ ...base, arrival: { tempC: 35.1 }, vitalSigns: { temperature: '36.5' } }).tempC)
      .toEqual({ value: 35.1, from: 'entered' });
    expect(arrivalMeasures({ ...base, vitalSigns: { temperature: '95', spo2: '88' } }))
      .toMatchObject({ tempC: { value: 35, from: 'admission' }, spo2: { value: 88, from: 'admission' } });
    expect(arrivalMeasures({
      ...base,
      progressNotes: [
        { date: hoursAgo(1), note: 'Later.', vitals: { temperature: '36.9', spo2: '97' } },
        { date: hoursAgo(9.5), note: 'On arrival.', vitals: { temperature: '35.8', spo2: '91' } },
      ],
    })).toMatchObject({ tempC: { value: 35.8, from: 'note' }, spo2: { value: 91, from: 'note' } });
    expect(arrivalMeasures({ ...base, progressNotes: [{ date: hoursAgo(1), note: 'Later.', vitals: { temperature: '36.9' } }] }).tempC)
      .toBeUndefined();
  });

  it('takes blood sugar from a lab result within 2 hours of arrival', () => {
    const lab = (h: number, value: number): LabResult => ({ id: `g${h}`, test: 'glucose', value, takenAt: hoursAgo(h), source: 'entered' });
    expect(arrivalMeasures({ ...base, labResults: [lab(4, 70), lab(9, 38)] }).glucoseMgDl).toEqual({ value: 38, from: 'lab' });
    expect(arrivalMeasures({ ...base, labResults: [lab(4, 70)] }).glucoseMgDl).toBeUndefined();
  });

  it('counts a NeoLink referral as the unit told beforehand, unless entered otherwise', () => {
    expect(informedBeforehand({ metadata: { referralId: 'r1' } } as Partial<Patient>)).toBe(true);
    expect(informedBeforehand({ metadata: { referralId: 'r1' }, arrival: { informedBeforehand: false } } as Partial<Patient>)).toBe(false);
    expect(informedBeforehand({})).toBeUndefined();
  });
});

describe('background questions', () => {
  const asked = (p: Patient) => QUESTIONS.filter((q) => isAsked(p, q.id)).map((q) => q.id);

  it('asks only what applies to an inborn, term baby', () => {
    const inborn = {
      id: 'a', admissionType: AdmissionType.Inborn, birthWeight: 3.1, gestationalAgeWeeks: 39,
      modeOfDelivery: ModeOfDelivery.Cesarean, maternalHistory: { gravida: 1 },
    } as Patient;
    const ids = asked(inborn);
    for (const id of ['temp', 'from-level', 'place', 'kmc', 'interval', 'labour', 'steroids', 'anemia-treatment']) expect(ids).not.toContain(id);
    expect(backgroundProgress(inborn).sections.map((s) => s.id)).toEqual(['home', 'mother', 'pregnancy', 'birth']);
  });

  it('asks about the journey, KMC and steroids for a small preterm baby sent by a facility, and fills what the record holds', () => {
    const outborn = {
      id: 'b', admissionType: AdmissionType.OutbornHealthFacility, referringHospital: 'Dergaon PHC',
      birthWeight: 1.6, gestationalAgeWeeks: 32, district: 'Golaghat',
      maternalHistory: { gravida: 2, hbReadings: [{ value: 9.1 }] },
      arrival: { tempC: 35.2 }, metadata: { referralId: 'r1' },
    } as unknown as Patient;
    expect(asked(outborn)).toEqual(expect.arrayContaining(['temp', 'from-level', 'place', 'kmc', 'interval', 'steroids', 'anemia-treatment']));
    const progress = backgroundProgress(outborn);
    const journey = progress.sections.find((s) => s.id === 'journey')!;
    expect(journey.missing).not.toContain('Temperature on arrival');
    expect(journey.missing).not.toContain('Told before arrival');
    expect(journey.missing).toContain('Blood sugar on arrival');
    expect(progress.sections.find((s) => s.id === 'home')!.answered).toBe(1);
    // District, pregnancies, Hb, temperature (entered), told beforehand (NeoLink referral).
    expect(progress.answered).toBe(5);
  });
});

describe('death review suggestions', () => {
  it('maps risk factors to findings, and leaves journey findings out for an inborn baby', () => {
    expect(suggestedFindings(['arrived-cold', 'long-travel-to-sncu', 'delay-reaching', 'unknown'], false))
      .toEqual({ factors: ['long-distance'], delays: ['reaching'] });
    expect(suggestedFindings(['arrived-cold', 'long-travel-to-sncu'], true).factors).toEqual(['cold-in-transit', 'long-distance']);
  });

  it('counts a review as done only when something is ticked', () => {
    expect(hasFindings(undefined)).toBe(false);
    expect(hasFindings({ delays: [], factors: [] })).toBe(false);
    expect(hasFindings({ preventable: 'no' })).toBe(true);
    expect(hasFindings({ factors: ['few-anc'] })).toBe(true);
  });
});

describe('referring facility', () => {
  it('reads the level from a facility name only when the name says it', () => {
    expect(levelFromName('Dergaon PHC')).toBe('PHC');
    expect(levelFromName('UPHC Jalukbari')).toBe('PHC');
    expect(levelFromName('Titabar BPHC')).toBeUndefined();
    expect(levelFromName('Block Primary Health Centre, Titabar')).toBeUndefined();
    expect(levelFromName('Bokakhat FRU')).toBe('CHC');
    expect(levelFromName('Sub-divisional Civil Hospital, Majuli')).toBe('SDH');
    expect(levelFromName('Golaghat Civil Hospital')).toBe('DH');
    expect(levelFromName('Jorhat Medical College')).toBe('MC');
    expect(levelFromName('Ramesh')).toBeUndefined();
  });

  it('reads care on the way from the referral’s treatment list', () => {
    expect(transferCareFromText(['Kept under radiant warmer', 'IV fluids D10', 'O2 by nasal prong', 'Inj ampicillin']))
      .toEqual(['warmth', 'feeds-or-glucose', 'oxygen', 'antibiotic']);
    expect(transferCareFromText([])).toEqual([]);
  });
});
