/**
 * Voice dictation → standard progress note.
 *
 * 1. The server writes the note (problem-oriented SOAP) from the dictation.
 * 2. Medication-safety wording is enforced (Joint Commission / ISMP).
 * 3. The note is checked against the dictation: numbers or drugs that were not
 *    said are listed on the note for the author to verify.
 * 4. Vitals and examination are read into data fields.
 * The dictation is kept with the note, so anyone can compare.
 */
import type { Patient, ProgressNote, VoiceNoteSource } from '../../types';
import { callFastClinicalNote, warmFastClinicalNote } from '../aiProxyClient';
import { FORMULARY } from '../medications/formulary';
import { applyNoteStandards } from './noteStandards';
import { checkNoteAgainstDictation } from './noteCheck';
import { parseNoteExamination, parseNoteVitals } from './noteParse';

/** Longest dictation kept on the note (about 10 minutes of speech). */
export const MAX_KEPT_DICTATION = 8_000;

const DAY_MS = 86_400_000;

const toDate = (value: unknown): Date | null => {
  if (!value) return null;
  const d = value instanceof Date ? value : typeof (value as { toDate?: () => Date }).toDate === 'function' ? (value as { toDate: () => Date }).toDate() : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Facts from the record the note may state without them being said (day of life, gestation). */
export const knownFacts = (patient: Partial<Patient> | undefined, now = Date.now()): string => {
  if (!patient) return '';
  const facts: string[] = [];
  const dob = toDate(patient.dateOfBirth);
  if (dob) {
    const days = Math.floor((now - dob.getTime()) / DAY_MS);
    facts.push(`day of life ${days + 1} (${days})`);
    if (patient.gestationalAgeWeeks) {
      const totalDays = patient.gestationalAgeWeeks * 7 + (patient.gestationalAgeDays || 0) + days;
      facts.push(`postmenstrual age ${Math.floor(totalDays / 7)}+${totalDays % 7}`);
    }
  }
  if (patient.gestationalAgeWeeks) facts.push(`gestation ${patient.gestationalAgeWeeks}+${patient.gestationalAgeDays || 0}`);
  if (patient.age !== undefined && patient.age !== null) facts.push(`age ${patient.age}`);
  return facts.join('; ');
};

/** Drug names the note writer should spell correctly (it adds none of them by itself). */
export const noteVocabulary = (patient: Partial<Patient> | undefined): string[] => {
  const names = new Set(FORMULARY.map((d) => d.name));
  for (const m of patient?.medications || []) if (m?.name) names.add(m.name.slice(0, 60));
  return [...names].slice(0, 150);
};

export const buildVoiceSource = (
  noteText: string,
  dictation: string,
  patient: Partial<Patient> | undefined,
  extra: { model?: string; fixes?: string[]; warnings?: string[] } = {},
): VoiceNoteSource => {
  const issues = [
    ...checkNoteAgainstDictation(noteText, dictation, { knownFacts: knownFacts(patient) }),
    ...(extra.warnings || []).map((message) => ({ kind: 'wording' as const, text: '', message })),
  ];
  const source: VoiceNoteSource = {
    dictation: dictation.slice(0, MAX_KEPT_DICTATION),
    draftedAt: new Date().toISOString(),
    issues,
    fixes: extra.fixes || [],
  };
  if (extra.model) source.model = extra.model;
  return source;
};

export interface DraftedNote {
  text: string;
  voice: VoiceNoteSource;
}

/** Writes the note from the dictation and checks it. Throws if the AI is unavailable. */
export const draftNoteFromDictation = async (patient: Patient, dictation: string): Promise<DraftedNote> => {
  if (!patient?.id) throw new Error('Patient must be saved before creating a voice note');
  const result = await callFastClinicalNote({
    patientId: patient.id,
    transcript: dictation,
    vocabulary: noteVocabulary(patient),
  });
  const raw = (result.note || '').replace(/```/g, '').replace(/\*\*/g, '').trim();
  if (raw.length < 10) throw new Error('The note came back empty. Please try again.');
  const standards = applyNoteStandards(raw);
  return {
    text: standards.text,
    voice: buildVoiceSource(standards.text, dictation, patient, {
      model: result.model,
      fixes: standards.fixes,
      warnings: standards.warnings,
    }),
  };
};

/** Re-checks a note the author edited before saving. */
export const recheckEditedNote = (text: string, voice: VoiceNoteSource | undefined, patient: Partial<Patient> | undefined): { text: string; voice?: VoiceNoteSource } => {
  if (!voice) return { text };
  const standards = applyNoteStandards(text);
  const fixes = [...new Set([...(voice.fixes || []), ...standards.fixes])];
  return {
    text: standards.text,
    voice: { ...buildVoiceSource(standards.text, voice.dictation, patient, { model: voice.model, fixes, warnings: standards.warnings }), draftedAt: voice.draftedAt },
  };
};

export const createNoteId = (): string =>
  globalThis.crypto?.randomUUID?.() || `note-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/** A progress note ready to save, with vitals and examination read into fields. */
export const progressNoteFrom = (
  text: string,
  voice: VoiceNoteSource | undefined,
  author: { name?: string; email?: string },
  id: string = createNoteId(),
): ProgressNote => {
  const now = new Date().toISOString();
  const note: ProgressNote = {
    id,
    date: now,
    timestamp: now,
    note: text,
    authorEmail: author.email || '',
    authorName: author.name || author.email || '',
    addedBy: author.name || author.email || '',
    vitals: parseNoteVitals(text),
    examination: parseNoteExamination(text),
  };
  if (voice) note.voice = voice;
  return note;
};

let lastWarmAt = 0;

/** Starts the note server early (the voice screen just opened), so Done is fast. At most once a minute. */
export const warmNoteWriter = (): void => {
  if (Date.now() - lastWarmAt < 60_000) return;
  lastWarmAt = Date.now();
  void warmFastClinicalNote().catch(() => undefined);
};
