import { describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ note: '', calls: [] as Array<Record<string, unknown>>, fail: false }));
vi.mock('../aiProxyClient', () => ({
  callFastClinicalNote: async (payload: Record<string, unknown>) => {
    server.calls.push(payload);
    if (server.fail) throw new Error('functions/unavailable');
    return { note: server.note, model: 'test-model', durationMs: 1 };
  },
  warmFastClinicalNote: async () => undefined,
  callOpenAIProxy: async () => ({ text: '' }),
}));
vi.mock('../aiAnalysis/aiNarrative', () => ({ hasAIConsent: async () => true }));

import { applyNoteStandards } from '../clinicalNote/noteStandards';
import { checkNoteAgainstDictation, noteBody } from '../clinicalNote/noteCheck';
import { parseNoteExamination, parseNoteVitals } from '../clinicalNote/noteParse';
import { draftNoteFromDictation, knownFacts, progressNoteFrom, recheckEditedNote } from '../clinicalNote/voiceNote';

const NOTE = `CLINICAL PROGRESS NOTE
Patient: Baby of Rina Das | NICU | Day of life 5 | GA at birth 32+3 weeks | PMA 33+1 weeks
Date and time: 06 Dec 2026, 14:30 IST

SUBJECTIVE
Two apnoea episodes overnight, both self-resolving.

OBJECTIVE
Vitals
Temp 36.8 °C; HR 152/min; RR 56/min; SpO2 94%; BP 58/34 mmHg; CRT <3 s; Weight 1.52 kg
Respiratory support
CPAP, PEEP 6 cmH2O, FiO2 30%.
Feeds and fluids
EBM 8 mL every 2 hours via OG.
Examination
CNS: Active, good tone.
CVS: S1 S2 normal, no murmur.
Chest: Mild subcostal retractions.
Abdomen: Soft, not distended.
Skin: Icteric to the abdomen.
Investigations
CRP 18 mg/L.

ASSESSMENT
Impression: Preterm with apnoea of prematurity and possible sepsis.
Problems:
1. Apnoea of prematurity, worsening
2. Possible late-onset sepsis

PLAN
1. Apnoea of prematurity: caffeine citrate 5 mg/kg PO once daily.
2. Possible late-onset sepsis: start meropenem 20 mg/kg IV every 8 hours. Blood culture sent.
Family: parents updated.

Author: Dr Test
Written from voice dictation with AI assistance.`;

const DICTATION = `Day 5 baby, two apneas overnight self resolving. Temp thirty six point eight, heart rate 152, resp rate 56, sats 94 percent,
BP 58 by 34, CRT less than 3 seconds, weight 1.52 kg. On CPAP PEEP 6 FiO2 30 percent. EBM 8 ml two hourly OG.
Active good tone, S1 S2 normal no murmur, mild subcostal retractions, abdomen soft not distended, icteric to abdomen.
CRP 18. Apnea of prematurity worsening, possible late onset sepsis. Caffeine 5 mg per kg PO OD. Start Mira penem 20 mg per kg IV 8 hourly,
blood culture sent. Parents updated.`;

describe('medication-safety wording (Joint Commission / ISMP)', () => {
  it('rewrites do-not-use abbreviations', () => {
    const r = applyNoteStandards('Insulin 0.1 U/kg/hour. Vitamin D 400 IU PO QD. Digoxin 5.0 mcg/kg. Morphine .5 mg. MgSO4 and MSO4. 2 cc NS. 10 µg. Iron q.o.d. Zinc QD.');
    expect(r.text).toBe('Insulin 0.1 units/kg/hour. Vitamin D 400 units PO daily. Digoxin 5 mcg/kg. Morphine 0.5 mg. magnesium sulfate and morphine sulfate. 2 mL NS. 10 mcg. Iron every other day. Zinc daily.');
    expect(r.fixes).toEqual(expect.arrayContaining(['U → units', 'IU → units', 'QD → daily', 'trailing zero removed (5.0 mg → 5 mg)', 'leading zero added (.5 → 0.5)']));
  });

  it('leaves look-alikes alone', () => {
    const text = 'Cranial U/S day 3 normal. U/O 3 mL/kg/hour. Weight 2.0 kg. Hb 10.0 g/dL. Paracetamol 15 mg/kg q.d.s. NICU day 4. HS normal. Temp 36.5.';
    const r = applyNoteStandards(text);
    expect(r.text).toBe(text);
    expect(r.fixes).toEqual([]);
  });

  it('writes OD as once daily only in a dose, and flags D/C', () => {
    const r = applyNoteStandards('Caffeine 5 mg/kg PO OD. ROP screen: OD stage 1. D/C ampicillin.');
    expect(r.text).toContain('PO once daily');
    expect(r.text).toContain('ROP screen: OD stage 1');
    expect(r.warnings[0]).toMatch(/D\/C/);
  });
});

describe('checking the note against the dictation', () => {
  it('passes a faithful note, including a corrected drug name', () => {
    const issues = checkNoteAgainstDictation(NOTE, DICTATION, { knownFacts: knownFacts({ dateOfBirth: new Date(Date.now() - 4 * 86_400_000).toISOString() } as never) });
    expect(issues.filter((i) => i.kind !== 'heard-as')).toEqual([]);
    const heard = issues.find((i) => i.kind === 'heard-as');
    expect(heard?.text).toBe('Meropenem');
    expect(heard?.message).toMatch(/Mira penem/);
  });

  it('flags numbers and drugs that were not said', () => {
    const changed = NOTE.replace('HR 152/min', 'HR 125/min').replace('Blood culture sent.', 'Blood culture sent. Add vancomycin 15 mg/kg IV every 12 hours.');
    const issues = checkNoteAgainstDictation(changed, DICTATION);
    expect(issues.map((i) => i.text)).toEqual(expect.arrayContaining(['125', 'Vancomycin', '15']));
    expect(issues.find((i) => i.text === 'Vancomycin')?.kind).toBe('drug');
  });

  it('catches a misheard number and a corrected drug name', () => {
    const dictation = 'Temp thirty six point nine, heart rate 184, resp rate 52, sats 96 percent. EBM 20 ml two hourly. Continue Mira penem 20 mg per kg IV 8 hourly, repeat CRP after 48 hours.';
    const note = 'OBJECTIVE\nVitals\nTemp 36.9 °C; HR 148/min; RR 52/min; SpO2 96%\nFeeds and fluids\nEBM 20 mL every 2 hours.\nPLAN\n1. Sepsis: continue meropenem 20 mg/kg IV every 8 hours. Repeat CRP after 48 hours.';
    expect(checkNoteAgainstDictation(note, dictation).map((i) => `${i.kind}:${i.text}`)).toEqual(['heard-as:Meropenem', 'number:148']);
  });

  it('accepts 1500 g said as 1.5 kg, frequencies said as words, and ignores the header', () => {
    const note = 'CLINICAL PROGRESS NOTE\nDate and time: 06 Dec 2026, 14:30 IST\nOBJECTIVE\nWeight 1.5 kg\nPLAN\n1. Sepsis: ampicillin 50 mg/kg IV every 12 hours.';
    expect(checkNoteAgainstDictation(note, 'weight 1500 grams. ampicillin fifty mg per kg IV BD')).toEqual([]);
    expect(noteBody(note)).not.toMatch(/2026/);
  });
});

describe('reading vitals and examination', () => {
  it('reads the standard layout', () => {
    expect(parseNoteVitals(NOTE)).toEqual({ temperature: '36.8 °C', hr: '152', rr: '56', spo2: '94', bp: '58/34', crt: '<3 s', weight: '1.52 kg' });
    const exam = parseNoteExamination(NOTE);
    expect(exam.cns).toBe('Active, good tone.');
    expect(exam.perAbdomen).toBe('Soft, not distended.');
    expect(exam.skin).toBe('Icteric to the abdomen.');
  });

  it('reads the older layout and does not take targets from the plan', () => {
    const older = 'VITALS\n----------\nTemp: 37.1\nHR: 140\nSpO2: 97%\n----------\nSYSTEMIC EXAMINATION\n----------\nCNS: Normal\nP/A: Soft\n----------\nPLAN\nKeep SpO2 90-95%';
    expect(parseNoteVitals(older)).toEqual({ temperature: '37.1', hr: '140', spo2: '97' });
    expect(parseNoteExamination(older)).toEqual({ cns: 'Normal', perAbdomen: 'Soft' });
  });
});

describe('writing a note from a dictation', () => {
  const patient = { id: 'p1', name: 'Baby of Rina Das', medications: [{ name: 'Caffeine citrate', dose: '5 mg/kg' }] } as never;

  it('sends the drug names to spell, applies standards and keeps the dictation', async () => {
    server.note = NOTE.replace('PO once daily', 'PO QD');
    const drafted = await draftNoteFromDictation(patient, DICTATION);
    expect(server.calls[0].vocabulary).toEqual(expect.arrayContaining(['Meropenem', 'Caffeine citrate']));
    expect(drafted.text).toContain('PO daily');
    expect(drafted.voice.fixes).toContain('QD → daily');
    expect(drafted.voice.dictation).toBe(DICTATION);
    expect(drafted.voice.model).toBe('test-model');
    const saved = progressNoteFrom(drafted.text, drafted.voice, { name: 'Dr Test', email: 't@example.org' });
    expect(saved.vitals?.hr).toBe('152');
    expect(JSON.stringify(saved)).not.toMatch(/undefined/);
  });

  it('re-checks a note the author edited', () => {
    const voice = { dictation: 'HR 150', draftedAt: '2026-12-06T09:00:00Z', issues: [], fixes: [] };
    const r = recheckEditedNote('OBJECTIVE\nVitals\nHR 160/min', voice, undefined);
    expect(r.voice?.issues.map((i) => i.text)).toEqual(['160']);
    expect(r.voice?.draftedAt).toBe('2026-12-06T09:00:00Z');
  });
});
