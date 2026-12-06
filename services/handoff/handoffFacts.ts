/**
 * Shift handoff and rounds list: the few facts the next shift needs about each
 * baby or child, taken from the record. Only these facts go to the AI, never
 * the name and never the whole record, so what comes back is short and about
 * this case.
 */
import type { Medication, Patient, ProgressNote, VitalSigns } from '../../types';
import { Unit } from '../../types';
import { classOf } from '../medications/formulary';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const UNIT_SHORT: Record<string, string> = {
  [Unit.NICU]: 'NICU', [Unit.SNCU]: 'SNCU', [Unit.PICU]: 'PICU', [Unit.HDU]: 'HDU', [Unit.GENERAL_WARD]: 'ward',
};
const NEWBORN_UNITS: string[] = [Unit.NICU, Unit.SNCU];
const HOURS_PER_UNIT: Record<string, number> = { hours: 1, days: 24, weeks: 168, months: 730.5, years: 8766 };

const ms = (v?: string): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** Collapse whitespace and cut at a word boundary. */
export const clip = (text: string, max: number): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
};

const ago = (t: number, now: number): string => {
  const h = Math.max(0, (now - t) / HOUR);
  if (h < 1) return 'under 1 h ago';
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.floor(h / 24)} days ago`;
};

/** Some records hold grams, most hold kg. */
const kg = (w?: number): number | null => {
  if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) return null;
  return w > 20 ? w / 1000 : w;
};
const kgText = (w: number) => `${Number(w.toFixed(w < 10 ? 2 : 1))} kg`;

const admittedAt = (p: Patient): number | null => ms(p.admissionDateTime) ?? ms(p.admissionDate);

/** Current age in hours: from the date of birth, else the age on admission plus the time since. */
const ageHours = (p: Patient, now: number): number | null => {
  const dob = ms(p.dateOfBirth);
  if (dob !== null && dob <= now) return (now - dob) / HOUR;
  const per = HOURS_PER_UNIT[String(p.ageUnit ?? '').toLowerCase()];
  if (typeof p.age !== 'number' || !Number.isFinite(p.age) || !per) return null;
  const adm = admittedAt(p);
  return p.age * per + (adm !== null && adm <= now ? (now - adm) / HOUR : 0);
};

const ageText = (h: number): string =>
  h < 48 ? `${Math.floor(h)} hours`
    : h < 60 * 24 ? `${Math.floor(h / 24)} days`
      : h < 24 * 730.5 ? `${Math.floor(h / 730.5)} months`
        : `${Math.floor(h / 8766)} years`;

export const isNewbornCase = (p: Patient, now = Date.now()): boolean => {
  if (NEWBORN_UNITS.includes(p.currentUnit ?? p.unit) || NEWBORN_UNITS.includes(p.unit)) return true;
  const h = ageHours(p, now);
  return h !== null && h < 28 * 24;
};

/** Gestation at birth in days, when recorded. */
const gestationDays = (p: Patient): number | null => {
  if (typeof p.gestationalAgeWeeks === 'number' && p.gestationalAgeWeeks > 0) return p.gestationalAgeWeeks * 7 + (p.gestationalAgeDays ?? 0);
  if (typeof p.gestationalAge === 'number' && p.gestationalAge > 0) return Math.round(p.gestationalAge * 7);
  return null;
};
const weeksText = (days: number) => `${Math.floor(days / 7)}+${days % 7}`;

/** Words of the baby's and parents' names, to keep them out of what the AI sees. */
const nameWords = (p: Patient): string[] => {
  const names = [p.name, p.motherName, (p as { fatherName?: string }).fatherName]
    .filter((n): n is string => typeof n === 'string' && !!n.trim())
    .flatMap((n) => n.split(/\s+/))
    .map((w) => w.replace(/[^\p{L}'-]/gu, ''))
    .filter((w) => w.length >= 3 && !/^(baby|of|b\/o|male|female|twin|boy|girl)$/i.test(w));
  return [...new Set(names)];
};
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole words only. No lookbehind: older iPhones (before iOS 16.4) cannot parse it. */
const redact = (text: string, words: string[]): string =>
  words
    .reduce((t, w) => t.replace(new RegExp(`(^|[^\\p{L}])${escapeRe(w)}(?=$|[^\\p{L}])`, 'giu'), '$1[name]'), text)
    .replace(/\[name\](?:\s+\[name\])+/g, '[name]');

const notesOf = (p: Patient): ProgressNote[] =>
  (p.progressNotes ?? [])
    .filter((n) => ms(n.date) !== null)
    .sort((a, b) => ms(a.date)! - ms(b.date)!);

/** Plain values of a small structured field ("CPAP, fio2 40"). */
const flat = (r?: Record<string, unknown>): string | null => {
  if (!r) return null;
  const parts = Object.entries(r)
    .filter(([, v]) => (typeof v === 'string' && v.trim()) || (typeof v === 'number' && Number.isFinite(v)) || v === true)
    .map(([k, v]) => (v === true ? k : k === 'type' || k === 'mode' ? String(v) : `${k} ${v}`));
  return parts.length ? clip(parts.join(', '), 100) : null;
};

const VITAL_LABELS: Array<[keyof VitalSigns, string, string]> = [
  ['temperature', 'T', ''], ['hr', 'HR', ''], ['rr', 'RR', ''], ['spo2', 'SpO2', '%'], ['bp', 'BP', ''], ['crt', 'CRT', ' s'],
];
const vitalsText = (v?: VitalSigns): string | null => {
  if (!v) return null;
  const parts = VITAL_LABELS
    .map(([key, label, unit]) => {
      const raw = String(v[key] ?? '').trim();
      if (!raw) return null;
      return `${label} ${raw}${unit && !raw.endsWith(unit.trim()) ? unit : ''}`;
    })
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
};

const noteText = (n: ProgressNote): string => {
  if (n.note?.trim()) return n.note;
  const e = n.examination;
  return e ? [e.chest && `Chest: ${e.chest}`, e.cvs && `CVS: ${e.cvs}`, e.cns && `CNS: ${e.cns}`, e.perAbdomen && `Abdomen: ${e.perAbdomen}`, e.otherFindings]
    .filter(Boolean).join('. ') : '';
};

/** Drugs running now: the medication chart, else the latest note that lists drugs. */
const runningDrugs = (p: Patient): Medication[] => {
  const running = (list?: Medication[]) => (list ?? []).filter((m) => m?.name?.trim() && m.isActive !== false && !m.stopDate);
  if (p.medications?.length) return running(p.medications);
  const latest = [...notesOf(p)].reverse().find((n) => n.medications?.length);
  return running(latest?.medications);
};

const drugText = (m: Medication, now: number): string => {
  const start = ms(m.startDate);
  const day = classOf(m.name) === 'antimicrobial' && start !== null && start <= now ? ` (day ${Math.floor((now - start) / DAY) + 1})` : '';
  return clip(`${[m.name, m.dose, m.route, m.frequency].filter((x) => x && String(x).trim()).join(' ')}${day}`, 70);
};

const problemsText = (p: Patient, max: number): string | null => {
  const dx = (p.diagnosis ?? '').trim();
  const extra = [...(p.indicationsForAdmission ?? []), p.customIndication]
    .filter((x): x is string => !!x && !!x.trim() && !dx.toLowerCase().includes(x.trim().toLowerCase()));
  const all = [dx, ...extra].filter(Boolean).join('; ');
  return all ? clip(all, max) : null;
};

/** "Age 6 days, born 31+2 weeks (now 32+1), birth weight 1.42 kg, now 1.38 kg, female, SNCU" */
const whoText = (p: Patient, now: number): string => {
  const parts: string[] = [];
  const h = ageHours(p, now);
  if (h !== null) parts.push(`age ${ageText(h)}`);
  const newborn = isNewbornCase(p, now);
  const ga = gestationDays(p);
  if (newborn && ga !== null) {
    const corrected = ga < 259 && h !== null && h < 120 * 24 ? ` (now ${weeksText(ga + Math.floor(h / 24))})` : '';
    parts.push(`born at ${weeksText(ga)} weeks${corrected}`);
  }
  const birth = kg(p.birthWeight);
  const current = kg(p.currentWeight) ?? kg(p.weight);
  if (newborn && birth !== null) parts.push(`birth weight ${kgText(birth)}`);
  if (current !== null && (birth === null || Math.abs(current - birth) >= 0.005 || !newborn)) parts.push(`${newborn ? 'now ' : 'weight '}${kgText(current)}`);
  if (p.gender === 'Male' || p.gender === 'Female') parts.push(p.gender.toLowerCase());
  parts.push(UNIT_SHORT[p.currentUnit ?? p.unit] ?? String(p.currentUnit ?? p.unit ?? ''));
  return parts.filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
};

const stayText = (p: Patient, now: number): string | null => {
  const adm = admittedAt(p);
  if (adm === null || adm > now) return null;
  const day = Math.floor((now - adm) / DAY) + 1;
  const stepDown = p.isStepDown ? `, stepped down${p.stepDownLocation ? ` to ${p.stepDownLocation}` : ''}` : '';
  return `Day ${day} in hospital${stepDown}`;
};

/**
 * Everything the AI sees for one handoff: who, why here, support, drugs
 * running, the latest vitals and the notes of the last 24 hours (the latest
 * note only, if none is that recent). Names are replaced with [name].
 */
export const handoffFacts = (p: Patient, now = Date.now()): string => {
  const lines: string[] = [whoText(p, now)];
  const stay = stayText(p, now);
  if (stay) lines.push(stay);
  const problems = problemsText(p, 240);
  if (problems) lines.push(`Problems: ${problems}`);

  const notes = notesOf(p);
  const latest = notes[notes.length - 1];
  const support = flat(latest?.respiratorySupport);
  if (support) lines.push(`Breathing support: ${support}`);
  const feeding = flat(latest?.feeding);
  if (feeding) lines.push(`Feeding: ${feeding}`);

  const drugs = runningDrugs(p);
  if (drugs.length) {
    const shown = drugs.slice(0, 10).map((m) => drugText(m, now));
    lines.push(`Drugs running: ${shown.join('; ')}${drugs.length > 10 ? `; and ${drugs.length - 10} more` : ''}`);
  }

  const withVitals = [...notes].reverse().find((n) => vitalsText(n.vitals));
  if (withVitals) lines.push(`Latest vitals (${ago(ms(withVitals.date)!, now)}): ${vitalsText(withVitals.vitals)}`);

  const recent = notes.filter((n) => ms(n.date)! >= now - DAY && noteText(n).trim());
  const chosen = (recent.length ? recent : notes.filter((n) => noteText(n).trim()).slice(-1)).slice(-3);
  if (chosen.length) {
    lines.push('Notes:');
    chosen.forEach((n, i) => {
      const newest = i === chosen.length - 1;
      lines.push(`- ${ago(ms(n.date)!, now)}: ${clip(noteText(n), newest ? 900 : 350)}`);
    });
  }
  return redact(lines.join('\n'), nameWords(p));
};

/** One line per patient for the rounds list. */
export const roundsLine = (p: Patient, now = Date.now()): string => {
  const notes = notesOf(p);
  const latest = notes[notes.length - 1];
  const antimicrobials = runningDrugs(p).filter((m) => classOf(m.name) === 'antimicrobial').map((m) => drugText(m, now));
  const withVitals = [...notes].reverse().find((n) => vitalsText(n.vitals));
  const parts = [
    whoText(p, now),
    stayText(p, now),
    problemsText(p, 120),
    flat(latest?.respiratorySupport) && `support: ${flat(latest?.respiratorySupport)}`,
    antimicrobials.length ? `antibiotics: ${antimicrobials.join(', ')}` : null,
    withVitals ? `vitals ${ago(ms(withVitals.date)!, now)}: ${vitalsText(withVitals.vitals)}` : null,
    latest && noteText(latest).trim() ? `last note ${ago(ms(latest.date)!, now)}: ${clip(noteText(latest), 180)}` : null,
  ].filter(Boolean);
  return redact(parts.join(' | '), nameWords(p));
};

// ─────────────────────────────────────────────────────────────────────────────
// Prompts
// ─────────────────────────────────────────────────────────────────────────────

export const HANDOFF_SYSTEM_PROMPT = `You write bedside shift handoffs for a newborn or children's unit. The next nurse or doctor must take each one in within 20 seconds.
- Use only the facts given. Never add a finding, number, drug or plan that is not in them.
- Keep only what changes care in the next shift: active problems, abnormal or changing values, support and drugs that matter, tasks that are due, what to watch for.
- Leave out normal findings, history that does not matter now, and anything not recorded. Never write "not documented" or "not available".
- Short clinical phrases. Standard abbreviations are fine (CPAP, FiO2, SpO2, HR, RR, IV, NG, CRP, Hb).
- Plain text only: no title, no name, no markdown, no disclaimer.`;

export const handoffPrompt = (p: Patient, shift: 'day' | 'night', now = Date.now()): string =>
  `Write the ${shift} shift handoff for this ${isNewbornCase(p, now) ? 'baby' : 'child'} in at most 60 words, in exactly these lines:
S: who and why here
B: background that matters this shift (leave this line out if there is none)
A: current state and trend
R: one to three actions or watch-points for the next 12 hours, separated by "; ", with times or limits where the facts give them

Facts:
${handoffFacts(p, now)}`;

export interface RoundsLabel { label: string; patientId: string }

/** Patients are labelled [P1], [P2]… so no name goes to the AI; the labels are swapped back afterwards. */
export const roundsPrompt = (patients: Patient[], unit: string, now = Date.now()): { prompt: string; labels: RoundsLabel[] } => {
  const labels = patients.map((p, i) => ({ label: `[P${i + 1}]`, patientId: p.id }));
  const prompt = `Order today's rounds for the ${UNIT_SHORT[unit] ?? unit} team: sickest or most time-critical first.
One numbered line per patient, at most 15 words: the label exactly as given, the main problem, and the one decision for today.
No headings, no time estimates, no general advice. Use only the facts given.

Patients:
${patients.map((p, i) => `${labels[i].label} ${roundsLine(p, now)}`).join('\n')}`;
  return { prompt, labels };
};

/** Put the patients' names back in place of [P1], [P2]… */
export const nameRoundsLabels = (text: string, labels: RoundsLabel[], nameOf: (patientId: string) => string): string =>
  text.replace(/\[P(\d+)\]/g, (match, n: string) => {
    const l = labels[Number(n) - 1];
    return l ? nameOf(l.patientId) : match;
  });

/**
 * Plain, short text whatever the model sends: no markdown, no blank lines, at
 * most `maxLines` lines of at most `maxLineChars` characters.
 */
export const tidyAIText = (text: string, maxLines: number, maxLineChars: number): string =>
  text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l
      .replace(/^\s*#+\s*/, '')
      .replace(/\*\*|__/g, '')
      .replace(/^\s*[-•*]\s+/, '')
      .replace(/^(situation|background|assessment|recommendations?)\s*:/i, (_m, w: string) => `${w[0].toUpperCase()}:`)
      .trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .map((l) => clip(l, maxLineChars))
    .join('\n');
