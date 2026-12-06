/**
 * Lab results as data.
 *
 * The tests that say most about why newborns die (infection, low sugar,
 * jaundice), each kept in one standard unit so AI Analysis can count them.
 * Results are entered by staff, or read from notes and confirmed by a person:
 * nothing is added on its own.
 *
 * Two readers for notes, same output, as for drug orders:
 * - on the device: rules for the usual ways results are written;
 * - AI (through the NeoLink proxy, only for users who turned AI on): every
 *   answer is checked against the text, and a result whose words or number
 *   are not in the text is dropped. It cannot invent a result.
 */
import type { LabResult, LabTest, Patient } from '../../types';
import { callOpenAIProxy } from '../aiProxyClient';
import { hasAIConsent } from '../aiAnalysis/aiNarrative';
import { redactText } from '../medications/orderExtraction';
import { isMultidrugResistant } from './resistance';

export interface LabTestInfo {
  id: LabTest;
  label: string;
  unit: string;
  /** Plausible range in the standard unit; a value outside it is refused. */
  min: number;
  max: number;
  /** The card marks values below `low` or at or above `high`. */
  low?: number;
  high?: number;
  step: string;
}

export const LAB_TESTS: Record<LabTest, LabTestInfo> = {
  'blood-culture': { id: 'blood-culture', label: 'Blood culture', unit: '', min: 0, max: 0, step: '1' },
  crp: { id: 'crp', label: 'CRP', unit: 'mg/L', min: 0, max: 500, high: 10, step: '0.1' },
  glucose: { id: 'glucose', label: 'Blood sugar', unit: 'mg/dL', min: 5, max: 700, low: 45, high: 150, step: '1' },
  bilirubin: { id: 'bilirubin', label: 'Total bilirubin', unit: 'mg/dL', min: 0.1, max: 50, high: 20, step: '0.1' },
  platelets: { id: 'platelets', label: 'Platelets', unit: '×10³/µL', min: 1, max: 1500, low: 150, step: '1' },
  tlc: { id: 'tlc', label: 'White cell count', unit: '×10³/µL', min: 0.2, max: 150, low: 5, step: '0.1' },
  hb: { id: 'hb', label: 'Haemoglobin', unit: 'g/dL', min: 2, max: 30, step: '0.1' },
};

/** The order the card and the form list tests in. */
export const LAB_ORDER: LabTest[] = ['blood-culture', 'crp', 'glucose', 'bilirubin', 'platelets', 'tlc', 'hb'];

export const GROWTH_LABEL: Record<NonNullable<LabResult['growth']>, string> = {
  grew: 'Grew an organism',
  'no-growth': 'No growth',
  contaminant: 'Contaminant',
};

export const ORGANISMS = [
  'Klebsiella pneumoniae', 'E. coli', 'Staphylococcus aureus', 'MRSA', 'Coagulase-negative staphylococci',
  'Acinetobacter', 'Pseudomonas aeruginosa', 'Enterobacter', 'Citrobacter', 'Serratia', 'Burkholderia',
  'Enterococcus', 'Group B streptococcus', 'Candida',
];

const ORGANISM_RULES: Array<[RegExp, string]> = [
  [/\bklebsiella(?:\s+pneumoniae)?\b|\bk\.\s?pneumoniae\b/i, 'Klebsiella pneumoniae'],
  [/\be\.?\s?coli\b|\bescherichia\s+coli\b/i, 'E. coli'],
  [/\bmrsa\b/i, 'MRSA'],
  [/\bs(?:taph(?:ylococcus)?)?\.?\s?aureus\b/i, 'Staphylococcus aureus'],
  [/\bcons\b|\bcoagulase[-\s]negative\s+staph/i, 'Coagulase-negative staphylococci'],
  [/\bacinetobacter(?:\s+baumannii)?\b/i, 'Acinetobacter'],
  [/\bpseudomonas(?:\s+aeruginosa)?\b/i, 'Pseudomonas aeruginosa'],
  [/\benterobacter\b/i, 'Enterobacter'],
  [/\bcitrobacter\b/i, 'Citrobacter'],
  [/\bserratia\b/i, 'Serratia'],
  [/\bburkholderia\b/i, 'Burkholderia'],
  [/\benterococc(?:us|i)\b/i, 'Enterococcus'],
  [/\bgbs\b|\bgroup\s+b\s+strep(?:tococc(?:us|i))?\b|\bstreptococcus\s+agalactiae\b/i, 'Group B streptococcus'],
  [/\bcandida\b/i, 'Candida'],
];

/** Antibiotic names as written in Indian newborn units, to one name each. */
const ANTIBIOTIC_ALIASES: Array<[string, string[]]> = [
  ['Ampicillin', ['ampicillin']],
  ['Amoxicillin–clavulanate', ['amoxiclav', 'amoxyclav', 'co-amoxiclav', 'amoxicillin clavulanate', 'amoxicillin-clavulanate', 'augmentin']],
  ['Cloxacillin', ['cloxacillin']],
  ['Gentamicin', ['gentamicin', 'gentamycin', 'genta']],
  ['Amikacin', ['amikacin', 'amika']],
  ['Netilmicin', ['netilmicin']],
  ['Cefotaxime', ['cefotaxime', 'taxim']],
  ['Ceftriaxone', ['ceftriaxone']],
  ['Ceftazidime', ['ceftazidime']],
  ['Cefoperazone–sulbactam', ['cefoperazone sulbactam', 'cefoperazone-sulbactam', 'cefoperazone', 'magnex']],
  ['Cefepime', ['cefepime']],
  ['Piperacillin–tazobactam', ['piperacillin tazobactam', 'piperacillin-tazobactam', 'piptaz', 'pip-taz', 'pip taz', 'piperacillin']],
  ['Meropenem', ['meropenem', 'mero']],
  ['Imipenem', ['imipenem']],
  ['Vancomycin', ['vancomycin', 'vanco']],
  ['Linezolid', ['linezolid']],
  ['Teicoplanin', ['teicoplanin']],
  ['Colistin', ['colistin', 'polymyxin e']],
  ['Polymyxin B', ['polymyxin b']],
  ['Ciprofloxacin', ['ciprofloxacin', 'cipro']],
  ['Levofloxacin', ['levofloxacin']],
  ['Tigecycline', ['tigecycline']],
  ['Cotrimoxazole', ['cotrimoxazole', 'co-trimoxazole', 'septran']],
  ['Fosfomycin', ['fosfomycin']],
];

export const ANTIBIOTICS = ANTIBIOTIC_ALIASES.map(([name]) => name);

export { AMINOGLYCOSIDES, CARBAPENEMS, THIRD_GEN_CEPHALOSPORINS, isMultidrugResistant } from './resistance';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ALIAS_RE = ANTIBIOTIC_ALIASES
  .flatMap(([name, aliases]) => aliases.map((a) => ({ name, re: new RegExp(`\\b${escapeRe(a).replace(/[\s-]+/g, '[\\s-]*')}\\b`, 'i') })))
  // Longer aliases first, so "cefoperazone sulbactam" wins over "cefoperazone".
  .sort((a, b) => b.re.source.length - a.re.source.length);

/** Antibiotic names in a piece of text, in one spelling each. */
export const antibioticsIn = (text: string): string[] => {
  const found: string[] = [];
  let rest = text;
  for (const { name, re } of ALIAS_RE) {
    if (re.test(rest)) {
      if (!found.includes(name)) found.push(name);
      rest = rest.replace(new RegExp(re.source, 'gi'), ' ');
    }
  }
  return found;
};

export const organismIn = (text: string): string | undefined => ORGANISM_RULES.find(([re]) => re.test(text))?.[1];

// ─────────────────────────────────────────────────────────────────────────────
// Values and units
// ─────────────────────────────────────────────────────────────────────────────

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

/**
 * A number as written ("1,20,000", "1.2", "45k") with the unit after it, in
 * the test's standard unit; null when it cannot be read safely.
 */
export const toStandardUnit = (test: LabTest, raw: string, unitText = ''): number | null => {
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const unit = unitText.toLowerCase().replace(/\s+/g, '');
  let v: number | null = n;
  switch (test) {
    case 'crp':
      v = /mg\/dl/.test(unit) ? n * 10 : n;
      break;
    case 'glucose':
      if (/mmol/.test(unit)) v = n * 18;
      else if (!unit && n < 10) v = null; // "RBS 4" is more likely mmol/L or a time; ask a person
      break;
    case 'bilirubin':
      v = /mol/.test(unit) ? n / 17.1 : n;
      break;
    case 'platelets':
    case 'tlc':
      if (/lakh|lac/.test(unit)) v = n * 100;
      else if (n >= 1000) v = n / 1000;
      else if (/k|10\^?3|10³|thousand/.test(unit)) v = n;
      else if (test === 'platelets' && n < 10) v = null; // "1.5" alone: lakh or thousand? ask a person
      break;
    default:
      break;
  }
  if (v === null) return null;
  const info = LAB_TESTS[test];
  const value = round(v, test === 'glucose' || test === 'platelets' ? 0 : 1);
  return value >= info.min && value <= info.max ? value : null;
};

/** Value with its unit, for lists: "24 mg/L", "Klebsiella pneumoniae". */
export const labValueText = (r: Pick<LabResult, 'test' | 'value' | 'growth' | 'organism'>): string => {
  if (r.test === 'blood-culture') {
    if (r.growth === 'grew') return r.organism || 'Grew an organism';
    return r.growth ? GROWTH_LABEL[r.growth] : 'Result not entered';
  }
  if (r.value === undefined) return '—';
  const info = LAB_TESTS[r.test];
  return `${r.value.toLocaleString('en-IN')} ${info.unit}`;
};

/** 'low' / 'high' when a value is outside the usual newborn range. */
export const labFlag = (r: Pick<LabResult, 'test' | 'value' | 'growth' | 'resistantTo'>): 'low' | 'high' | 'grew' | 'resistant' | null => {
  if (r.test === 'blood-culture') {
    if (r.growth !== 'grew') return null;
    return isMultidrugResistant(r.resistantTo) ? 'resistant' : 'grew';
  }
  if (r.value === undefined) return null;
  const info = LAB_TESTS[r.test];
  if (info.low !== undefined && r.value < info.low) return 'low';
  if (info.high !== undefined && r.value >= info.high) return 'high';
  return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Reading results from notes, on the device
// ─────────────────────────────────────────────────────────────────────────────

export interface FoundLab {
  test: LabTest;
  value?: number;
  growth?: LabResult['growth'];
  organism?: string;
  resistantTo?: string[];
  sensitiveTo?: string[];
  /** The note's time: the best guess for when the sample was taken. */
  takenAt: string;
  /** The words the result was read from. */
  evidence: string;
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)`;
const UNIT = String.raw`(mg\s*\/\s*dl|mg\s*\/\s*l|g\s*\/\s*dl|gm\s*\/\s*dl|gm?%|mmol\s*\/\s*l|[µu]mol\s*\/\s*l|micromol\s*\/\s*l|lakhs?|lacs?|thousand|k\b|\/\s*cumm|\/\s*mm3|\/\s*[µu]l|x\s*10\s*\^?\s*3|×\s*10\s*\^?\s*3|×10³)?`;
/** Numbers that are times or counts, not results ("GRBS 6 hourly"). */
const NOT_A_RESULT = /^\s*(?:hourly|hrly|hrs?\b|hours?|h\b|times|x\b|days?|min|minutes?|ly\b|th\b)/i;
const MATERNAL = /(?:mother|maternal|mat\.|mom|antenatal|anc)\W{0,3}(?:\w+\W{1,3}){0,2}$/i;

const LABELS: Array<{ test: LabTest; re: RegExp; skipBefore?: RegExp }> = [
  { test: 'crp', re: /\bCRP\b/gi },
  { test: 'glucose', re: /\b(?:GRBS|RBS|CBG|blood\s+sugar|blood\s+glucose|plasma\s+glucose|sugar|glucose)\b/gi },
  {
    test: 'bilirubin',
    re: /\b(?:TSB|SBR|S\.?\s?bil(?:irubin)?|serum\s+bilirubin|total\s+(?:serum\s+)?bilirubin|T\.?\s?bil(?:irubin)?|bilirubin)\b/gi,
    skipBefore: /(?:direct|conjugated|\bD\.?|\btc)\s*$/i,
  },
  { test: 'platelets', re: /\b(?:platelets?(?:\s+count)?|plt)\b/gi },
  { test: 'tlc', re: /\b(?:TLC|WBC|TC|total\s+(?:leu[ck]ocyte|white\s+(?:blood\s+)?cell)\s+count)\b/gi },
  { test: 'hb', re: /\b(?:Hb|Hgb|ha?emoglobin)\b/gi },
];

const VALUE_AFTER = new RegExp(String.raw`^(?:\s*(?:was|is|of|value|level|count|report(?:ed)?))?\s*[:=\-–]?\s*([<>≤≥])?\s*${NUMBER}\s*${UNIT}`, 'i');

const readNumbers = (line: string, takenAt: string): FoundLab[] => {
  const found: FoundLab[] = [];
  for (const { test, re, skipBefore } of LABELS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const before = line.slice(Math.max(0, m.index - 30), m.index);
      if (MATERNAL.test(before)) continue;
      if (skipBefore?.test(before)) continue;
      const after = line.slice(m.index + m[0].length);
      const v = VALUE_AFTER.exec(after);
      if (!v || v[1]) continue; // no number, or "< 6": not an exact value
      const tail = after.slice(v.index + v[0].length);
      if (!v[3] && NOT_A_RESULT.test(tail)) continue;
      // "TC" alone is a total count only when written as an absolute number.
      if (test === 'tlc' && /^tc$/i.test(m[0]) && Number(v[2].replace(/,/g, '')) < 1000) continue;
      const value = toStandardUnit(test, v[2], v[3] || '');
      if (value === null) continue;
      const evidence = line.slice(m.index, m.index + m[0].length + v.index + v[0].length).trim();
      if (!found.some((f) => f.test === test && f.value === value)) found.push({ test, value, takenAt, evidence });
    }
  }
  return found;
};

const SAMPLE_NOT_BLOOD = /\b(?:urine|csf|et|endotracheal|tracheal|swab|pus|stool|catheter tip|tip)\s+(?:c\/s|culture)/i;

const readCulture = (line: string, takenAt: string): FoundLab | null => {
  if (!/\bculture\b|\bc\s?\/\s?s\b|\bc\s?&\s?s\b/i.test(line)) return null;
  if (SAMPLE_NOT_BLOOD.test(line)) return null;
  if (/\b(?:sent|pending|awaited|to be sent|send)\b/i.test(line) && !/\b(?:grew|growth|sterile|isolated|positive)\b/i.test(line)) return null;
  const evidence = line.trim().slice(0, 240);
  if (/\bcontaminant|contamination\b/i.test(line)) return { test: 'blood-culture', growth: 'contaminant', organism: organismIn(line), takenAt, evidence };
  if (/\bno\s+growth\b|\bsterile\b|\bno\s+organism|\bculture\s*(?:[:\-–]|\bis\b|\bwas\b)?\s*negative\b/i.test(line)) {
    return { test: 'blood-culture', growth: 'no-growth', takenAt, evidence };
  }
  const organism = organismIn(line);
  if (!organism) return null;
  const listAfter = (re: RegExp) => {
    const m = re.exec(line);
    if (!m) return [];
    const rest = line.slice(m.index + m[0].length);
    const end = rest.search(/[.;]|\b(?:sensitive|susceptible|resistant|resistance)\b|\bS\s*[:\-]|\bR\s*[:\-]/i);
    return antibioticsIn(end === -1 ? rest : rest.slice(0, end));
  };
  return {
    test: 'blood-culture',
    growth: 'grew',
    organism,
    resistantTo: listAfter(/\bresistan(?:t|ce)\s+(?:to\s+)?|\bR\s*[:\-]\s*/i),
    sensitiveTo: listAfter(/\b(?:sensitive|susceptible)\s+(?:only\s+)?(?:to\s+)?|\bS\s*[:\-]\s*/i),
    takenAt,
    evidence,
  };
};

/** Every lab result written in a piece of text. */
export const readLabsOnDevice = (text: string, takenAt: string): FoundLab[] => {
  const out: FoundLab[] = [];
  for (const line of text.split(/\n+/)) {
    out.push(...readNumbers(line, takenAt));
    const culture = readCulture(line, takenAt);
    if (culture) out.push(culture);
  }
  return out;
};

// ─────────────────────────────────────────────────────────────────────────────
// What the notes hold that the lab list does not
// ─────────────────────────────────────────────────────────────────────────────

const sameDay = (a: string, b: string) => {
  const x = new Date(a);
  const y = new Date(b);
  return Math.abs(x.getTime() - y.getTime()) < 36 * 3_600_000;
};

/** True when the lab list already has this result (same test and value, about the same day). */
export const alreadyListed = (found: FoundLab, results: LabResult[] = []): boolean =>
  results.some((r) => r.test === found.test && sameDay(r.takenAt, found.takenAt) && (
    found.test === 'blood-culture'
      ? r.growth === found.growth && (r.organism ?? '') === (found.organism ?? '')
      : r.value !== undefined && found.value !== undefined && Math.abs(r.value - found.value) < 0.05
  ));

export interface NoteText {
  text: string;
  takenAt: string;
}

/** Notes newer than the last review, oldest first. */
export const notesSince = (patient: Partial<Patient> | undefined, reviewedAt: string): NoteText[] =>
  (patient?.progressNotes ?? [])
    .filter((n) => n.note && n.date && (!reviewedAt || n.date > reviewedAt))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    .map((n) => ({ text: n.note!, takenAt: n.date }));

/** Results written in notes since the last review that the lab list does not show. */
export const pendingNoteLabs = (patient: Partial<Patient> | undefined, reviewedAt: string): FoundLab[] => {
  const found: FoundLab[] = [];
  for (const note of notesSince(patient, reviewedAt)) {
    for (const f of readLabsOnDevice(note.text, note.takenAt)) {
      if (alreadyListed(f, patient?.labResults)) continue;
      if (found.some((x) => x.test === f.test && x.value === f.value && x.organism === f.organism && x.growth === f.growth)) continue;
      found.push(f);
    }
  }
  return found;
};

// When the notes were last reviewed for lab results, per patient, on this device.
const key = (id: string) => `neolink.labs.notesReviewed.${id}`;
const EVENT = 'neolink:labs-notes-reviewed';

export const readLabNotesReviewedAt = (patientId?: string): string => {
  if (!patientId) return '';
  try { return localStorage.getItem(key(patientId)) || ''; } catch { return ''; }
};

export const markLabNotesReviewed = (patientId: string | undefined, at: string | undefined) => {
  if (!patientId || !at) return;
  try { localStorage.setItem(key(patientId), at); } catch { /* private mode: the prompt just returns */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: patientId }));
};

export const subscribeLabNotesReviewed = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// Reading with AI
// ─────────────────────────────────────────────────────────────────────────────

const AI_MODEL = 'gpt-4o';
const SYSTEM_PROMPT = 'You are a careful neonatal clinician. You read clinical notes from a newborn or children\'s unit and list the baby\'s LAB RESULTS in them. You reply with JSON only.';

const buildPrompt = (notes: NoteText[]) => `List the baby's lab results written in these notes.
Only these tests: blood culture, CRP, blood sugar (glucose, GRBS, RBS), total serum bilirubin, platelets, white cell count (TLC, WBC, TC), haemoglobin.
Leave out: the mother's results, tests that were only sent or are pending, transcutaneous bilirubin, direct bilirubin, and values written as "<" or ">".
Each note starts with its number in square brackets.

Reply as {"results":[{"note":1,"test":"crp|glucose|bilirubin|platelets|tlc|hb|blood-culture","value":"the number exactly as written, or null","unit":"the unit exactly as written, or null","growth":"grew|no-growth|contaminant|null","organism":"organism name or null","resistantTo":["antibiotic"],"sensitiveTo":["antibiotic"],"evidence":"the exact words of the result"}]}
If there are none, reply {"results":[]}.

${notes.map((n, i) => `[${i + 1}]\n${n.text}`).join('\n\n')}`;

interface RawAILab {
  note?: number;
  test?: string;
  value?: string | number | null;
  unit?: string | null;
  growth?: string | null;
  organism?: string | null;
  resistantTo?: string[];
  sensitiveTo?: string[];
  evidence?: string;
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();

/** Check every AI result against the notes it came from. Exported for tests. */
export const validateAILabs = (raw: RawAILab[], notes: NoteText[]): { results: FoundLab[]; dropped: number } => {
  let dropped = 0;
  const results: FoundLab[] = [];
  for (const r of raw) {
    const test = LAB_ORDER.find((t) => t === r.test);
    const note = notes[(Number(r.note) || 0) - 1];
    const evidence = (r.evidence || '').trim();
    if (!test || !note || !evidence || !squash(note.text).includes(squash(evidence))) { dropped++; continue; }
    if (test === 'blood-culture') {
      const growth = (['grew', 'no-growth', 'contaminant'] as const).find((g) => g === r.growth);
      if (!growth) { dropped++; continue; }
      const organism = r.organism ? organismIn(r.organism) ?? organismIn(evidence) : undefined;
      if (growth === 'grew' && !organism) { dropped++; continue; }
      // Only antibiotics that are in the note's words.
      const inNote = antibioticsIn(note.text);
      const keep = (list?: string[]) => antibioticsIn((list ?? []).join(', ')).filter((d) => inNote.includes(d));
      results.push({
        test, growth, organism: growth === 'no-growth' ? undefined : organism,
        resistantTo: keep(r.resistantTo), sensitiveTo: keep(r.sensitiveTo),
        takenAt: note.takenAt, evidence,
      });
      continue;
    }
    const written = String(r.value ?? '').trim();
    if (!written || !evidence.replace(/,/g, '').includes(written.replace(/,/g, ''))) { dropped++; continue; }
    const value = toStandardUnit(test, written, r.unit || '');
    if (value === null) { dropped++; continue; }
    results.push({ test, value, takenAt: note.takenAt, evidence });
  }
  return { results, dropped };
};

const parseJson = (text: string): { results?: RawAILab[] } => {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned);
};

export interface LabReading {
  results: FoundLab[];
  method: 'ai' | 'on-device';
  note?: string;
}

/** Read lab results from notes: with AI when allowed, on the device otherwise. */
export const readLabsFromNotes = async (
  notes: NoteText[],
  redact: string[],
  existing: LabResult[] = [],
): Promise<LabReading> => {
  const local = (note?: string): LabReading => ({
    results: notes.flatMap((n) => readLabsOnDevice(n.text, n.takenAt)).filter((f) => !alreadyListed(f, existing)),
    method: 'on-device',
    note,
  });
  if (!notes.length) return { results: [], method: 'on-device' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return local('Offline: read on this device.');
  if (!(await hasAIConsent())) return local('AI is off for your account, so the notes were read on this device.');
  try {
    const safe = notes.map((n) => ({ ...n, text: redactText(n.text, redact) }));
    const { text: reply } = await callOpenAIProxy({
      model: AI_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildPrompt(safe) },
      ],
      temperature: 0,
      maxTokens: 1200,
      jsonMode: true,
    });
    const parsed = parseJson(reply);
    const { results, dropped } = validateAILabs(Array.isArray(parsed.results) ? parsed.results : [], safe);
    // The AI may miss a plainly written result; add what the device reader found.
    const merged = [...results];
    for (const f of local().results) {
      if (!merged.some((m) => m.test === f.test && m.value === f.value && m.growth === f.growth && m.organism === f.organism)) merged.push(f);
    }
    return {
      results: merged.filter((f) => !alreadyListed(f, existing)),
      method: 'ai',
      note: dropped ? `${dropped} suggestion${dropped === 1 ? ' was' : 's were'} left out because ${dropped === 1 ? 'it was' : 'they were'} not in the notes.` : undefined,
    };
  } catch {
    return local('AI could not be reached, so the notes were read on this device.');
  }
};

/** A confirmed suggestion as a lab result. */
export const foundToResult = (f: FoundLab, by: string, now = new Date()): LabResult => {
  const r: LabResult = {
    id: `lab-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    test: f.test,
    takenAt: f.takenAt,
    source: 'note',
    sourceText: f.evidence,
    addedBy: by,
    addedAt: now.toISOString(),
  };
  if (f.value !== undefined) r.value = f.value;
  if (f.growth) r.growth = f.growth;
  if (f.organism) r.organism = f.organism;
  if (f.resistantTo?.length) r.resistantTo = f.resistantTo;
  if (f.sensitiveTo?.length) r.sensitiveTo = f.sensitiveTo;
  return r;
};
