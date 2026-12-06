/**
 * Reads vital signs and examination findings out of a written progress note,
 * so they are saved as data (trends, weight for dose checks, summaries).
 *
 * Reads the current layout (a "Vitals" heading, then "Temp 36.8 °C; HR 150/min")
 * and the older one ("VITALS ----", "HR: 150").
 */
import type { ClinicalExamination, VitalSigns } from '../../types';

/** Sub-headings of OBJECTIVE and the SOAP headings: a block ends at any of them. */
const HEADING_LINE = /^\s*(?:SUBJECTIVE|OBJECTIVE|ASSESSMENT|PLAN|VITALS?|VITAL SIGNS|RESPIRATORY(?: AND OTHER)? SUPPORT|FEEDS?(?: AND FLUIDS)?|(?:SYSTEMIC |PHYSICAL )?EXAMINATION|INVESTIGATIONS?|LABS?(?:\s*\/\s*IMAGING)?|OTHER FINDINGS|TREATMENT|AUTHOR)\b\s*(?:-{3,}|:)?\s*$/i;

/** Lines under a heading line matching `heading`, up to the next heading. */
const block = (note: string, heading: RegExp): string => {
  const lines = note.split('\n');
  const start = lines.findIndex((l) => heading.test(l.trim()));
  if (start === -1) return '';
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*-{3,}\s*$/.test(line)) continue;
    if (HEADING_LINE.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
};

const num = '(\\d+(?:\\.\\d+)?)';

export const parseNoteVitals = (note: string): VitalSigns => {
  const text = block(note, /^(?:VITALS?|VITAL SIGNS)\s*(?:-{3,}|:)?\s*$/i);
  if (!text.trim()) return {};
  const vitals: VitalSigns = {};
  const grab = (re: RegExp) => text.match(re)?.[1]?.replace(/\s+/g, ' ').trim();

  const temp = text.match(new RegExp(`\\bTemp(?:erature)?\\s*:?\\s*${num}\\s*°?\\s*([CF])?\\b`, 'i'));
  if (temp) vitals.temperature = temp[2] ? `${temp[1]} °${temp[2].toUpperCase()}` : temp[1];
  const hr = grab(/\bHR\s*:?\s*(\d{2,3})\b/i);
  if (hr) vitals.hr = hr;
  const rr = grab(/\bRR\s*:?\s*(\d{1,3})\b/i);
  if (rr) vitals.rr = rr;
  const spo2 = grab(/\bSpO2\s*:?\s*(\d{2,3})\b/i);
  if (spo2) vitals.spo2 = spo2;
  const bp = grab(/\bBP\s*:?\s*(\d{2,3}\s*\/\s*\d{2,3})/i);
  if (bp) vitals.bp = bp.replace(/\s+/g, '');
  const crt = grab(/\bCRT\s*:?\s*((?:[<>]\s*)?\d+(?:\.\d+)?\s*(?:s|sec|secs|seconds)\b)/i);
  if (crt) vitals.crt = crt;
  const weight = text.match(new RegExp(`\\bWeight\\s*:?\\s*${num}\\s*(kg|g|grams?)?\\b`, 'i'));
  if (weight) vitals.weight = weight[2] ? `${weight[1]} ${weight[2].toLowerCase().startsWith('g') ? 'g' : 'kg'}` : weight[1];
  return vitals;
};

const EXAM_LABELS: Array<[keyof ClinicalExamination, RegExp]> = [
  ['general', /^(?:General|GA|General appearance)\s*:\s*(.+)$/i],
  ['cns', /^CNS\s*:\s*(.+)$/i],
  ['cvs', /^(?:CVS|Cardiovascular)\s*:\s*(.+)$/i],
  ['chest', /^(?:Chest|RS|Respiratory)\s*:\s*(.+)$/i],
  ['perAbdomen', /^(?:Abdomen|P\/A|PA|Per abdomen)\s*:\s*(.+)$/i],
  ['skin', /^Skin\s*:\s*(.+)$/i],
];

export const parseNoteExamination = (note: string): ClinicalExamination => {
  const text = block(note, /^(?:(?:SYSTEMIC |PHYSICAL )?EXAMINATION)\s*(?:-{3,}|:)?\s*$/i);
  const exam: ClinicalExamination = {};
  const other: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^[-•]\s*/, '');
    if (!line) continue;
    const hit = EXAM_LABELS.find(([, re]) => re.test(line));
    if (hit) exam[hit[0]] = line.match(hit[1])![1].trim();
    else if (/^Other\s*:/i.test(line)) other.push(line.replace(/^Other\s*:\s*/i, ''));
  }
  const older = block(note, /^OTHER FINDINGS\s*(?:-{3,}|:)?\s*$/i).trim();
  if (older && !/not documented/i.test(older)) other.push(older);
  if (other.length) exam.otherFindings = other.join('\n');
  return exam;
};
