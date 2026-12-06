/**
 * Checks an AI-written note against what the clinician actually said.
 *
 * Every number and every known drug in the note must come from the dictation.
 * Anything else is listed for the author to check: a number the AI added or
 * changed, a drug that was never said, or a drug name the AI corrected from
 * what speech-to-text heard. It runs on the device, in milliseconds, and never
 * changes the note.
 */
import { ALIAS_INDEX, FormularyDrug } from '../medications/formulary';
import { wordsToDigits } from '../medications/orderExtraction';

export type NoteCheckKind = 'number' | 'drug' | 'heard-as' | 'wording';

export interface NoteCheckIssue {
  kind: NoteCheckKind;
  /** The words in the note this is about. */
  text: string;
  message: string;
}

const MAX_ISSUES = 8;
const SOAP_HEADING = /^(SUBJECTIVE|OBJECTIVE|ASSESSMENT|PLAN)\b/i;

/** The part of the note the AI wrote from the dictation: no header, no signature. */
export const noteBody = (note: string): string => {
  const lines = note.split('\n');
  const start = lines.findIndex((l) => SOAP_HEADING.test(l.trim()));
  const end = lines.findIndex((l, i) => i > start && /^(Author|Signed|Drafted)\b/i.test(l.trim()));
  const body = lines.slice(Math.max(start, 0), end === -1 ? undefined : end);
  return body.filter((l) => !/^(Patient|Date and time|Date|Time)\s*:/i.test(l.trim())).join('\n');
};

// ── Numbers ─────────────────────────────────────────────────────────────────

/** Digits not glued to letters before them (SpO2, D10, q8h) and not ordinals (1st). */
const NUMBER_RE = /(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)(?!\d|\.\d|(?:st|nd|rd|th)\b)/g;

const numbersIn = (text: string): number[] =>
  [...text.matchAll(NUMBER_RE)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n));

/** Numbers implied by spoken frequencies ("BD" may be written "every 12 hours"). */
const IMPLIED: Array<[RegExp, number[]]> = [
  [/\b(od|once a day|once daily|daily|q\.?d)\b/i, [24, 1]],
  [/\b(bd|bid|twice)\b/i, [12, 2]],
  [/\b(tds|tid|thrice|three times)\b/i, [8, 3]],
  [/\b(qid|qds|four times)\b/i, [6, 4]],
  [/\b(stat|once)\b/i, [1]],
];

const sourceNumbers = (source: string): Set<number> => {
  const set = new Set(numbersIn(source));
  // "q8h", "D10", "1st": digits glued to letters still count as said.
  for (const m of source.matchAll(/\d+(?:\.\d+)?/g)) set.add(Number(m[0]));
  for (const [re, nums] of IMPLIED) if (re.test(source)) nums.forEach((n) => set.add(n));
  return set;
};

const MASS_UNIT_AFTER = /^\s*(?:kg|g|grams?|mg|mcg)\b/i;

const numberIssues = (body: string, said: Set<number>): NoteCheckIssue[] => {
  const text = body.replace(/^\s*\d+[.)]\s+/gm, ''); // numbered problem list
  const seen = new Set<string>();
  const issues: NoteCheckIssue[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    const raw = m[1];
    const n = Number(raw);
    if (seen.has(raw) || said.has(n)) continue;
    // 1.5 kg said as 1500 grams, 500 mcg as 0.5 mg.
    const after = text.slice((m.index ?? 0) + raw.length);
    if (MASS_UNIT_AFTER.test(after) && (said.has(Math.round(n * 1000 * 1e6) / 1e6) || said.has(Math.round((n / 1000) * 1e6) / 1e6))) continue;
    seen.add(raw);
    issues.push({ kind: 'number', text: raw, message: `"${raw}" is in the note but was not said.` });
  }
  return issues;
};

// ── Drugs ───────────────────────────────────────────────────────────────────

/** Generic entries that notes name in many ways; not checked. */
const NOT_CHECKED = new Set(['iv-fluids', 'tpn', 'phototherapy', 'phototherapy-single', 'phototherapy-double']);

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9%.]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

const drugsIn = (text: string): Array<{ drug: FormularyDrug; said: string }> => {
  let t = norm(text);
  const found = new Map<string, { drug: FormularyDrug; said: string }>();
  for (const { alias, drug } of ALIAS_INDEX) {
    if (alias.length < 3 || NOT_CHECKED.has(drug.id)) continue;
    const needle = ` ${alias} `;
    const at = t.indexOf(needle);
    if (at === -1) continue;
    if (!found.has(drug.id)) found.set(drug.id, { drug, said: alias });
    t = t.slice(0, at) + ' '.repeat(needle.length) + t.slice(at + needle.length); // longer alias wins
  }
  return [...found.values()];
};

const levenshtein = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
};

/** Words in the dictation that sound like the drug (what speech-to-text heard). */
const heardAs = (drug: FormularyDrug, dictationWords: string[]): string | null => {
  const targets = [drug.name, ...drug.aliases].map(letters).filter((t) => t.length >= 5);
  let best: { words: string; d: number } | null = null;
  for (let i = 0; i < dictationWords.length; i++) {
    for (let k = 1; k <= 3 && i + k <= dictationWords.length; k++) {
      const words = dictationWords.slice(i, i + k).join(' ');
      const joined = letters(words);
      if (joined.length < 4) continue;
      for (const t of targets) {
        const limit = t.length <= 6 ? 1 : t.length <= 9 ? 2 : 3;
        if (Math.abs(joined.length - t.length) > limit) continue;
        const d = levenshtein(joined, t);
        if (d <= limit && (!best || d < best.d)) best = { words, d };
      }
    }
  }
  return best?.words ?? null;
};

const drugIssues = (body: string, dictation: string): NoteCheckIssue[] => {
  const said = norm(dictation);
  const words = dictation.split(/\s+/).filter(Boolean);
  const issues: NoteCheckIssue[] = [];
  for (const { drug } of drugsIn(body)) {
    const aliases = [drug.name, ...drug.aliases].map((a) => norm(a)).filter((a) => a.trim().length >= 3);
    if (aliases.some((a) => said.includes(a))) continue;
    const heard = heardAs(drug, words);
    issues.push(heard
      ? { kind: 'heard-as', text: drug.name, message: `Heard "${heard}", written as ${drug.name}.` }
      : { kind: 'drug', text: drug.name, message: `${drug.name} is in the note but was not said.` });
  }
  return issues;
};

// ── Entry point ─────────────────────────────────────────────────────────────

export interface CheckOptions {
  /** Facts the note may state without them being said, e.g. "Day of life 5". */
  knownFacts?: string;
}

export const checkNoteAgainstDictation = (note: string, dictation: string, options: CheckOptions = {}): NoteCheckIssue[] => {
  const body = noteBody(note);
  const source = wordsToDigits(`${dictation}\n${options.knownFacts || ''}`);
  const issues = [
    ...drugIssues(body, wordsToDigits(dictation)),
    ...numberIssues(body, sourceNumbers(source)),
  ];
  return issues.slice(0, MAX_ISSUES);
};
