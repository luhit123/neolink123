/**
 * Medication-safety wording for clinical notes.
 *
 * Applies The Joint Commission's Official "Do Not Use" List and the ISMP list
 * of error-prone abbreviations to a written note. The AI is told to follow
 * them; this pass makes sure, because a misread "U" or ".5 mg" is a tenfold
 * dosing error. Only unambiguous forms are rewritten; ambiguous ones (D/C) are
 * reported for the author to fix.
 */

export interface StandardsResult {
  text: string;
  /** What was rewritten, one entry per kind, e.g. "U → units". */
  fixes: string[];
  /** Wording the author should change by hand. */
  warnings: string[];
}

/** Units a medication dose is written in. Trailing zeros are dropped only before these. */
const DOSE_UNIT = '(?:mg|mcg|g|mL|ml|units|mEq|mmol)(?:\\/kg)?(?:\\/(?:dose|day|hour|hr|h|min))?';

const RULES: Array<{ label: string; re: RegExp; to: string }> = [
  // The Joint Commission "Do Not Use" list
  // "U/S" (ultrasound) and "u/o" (urine output) are left alone.
  { label: 'U → units', re: /(\d)\s*[Uu]\b(?!\/[SsOo]\b)/g, to: '$1 units' },
  { label: 'IU → units', re: /(\d)\s*IU\b/g, to: '$1 units' },
  { label: 'QOD → every other day', re: /\b[qQ]\.?\s?[oO]\.?\s?[dD]\b/g, to: 'every other day' },
  // Not "qds" / "q.d.s." (four times daily).
  { label: 'QD → daily', re: /\b[qQ]\.?\s?[dD]\b(?!\.?\s?[sS]\b)/g, to: 'daily' },
  { label: 'MgSO4 → magnesium sulfate', re: /\bMgSO4\b/gi, to: 'magnesium sulfate' },
  { label: 'MSO4 → morphine sulfate', re: /\bMSO4\b/gi, to: 'morphine sulfate' },
  { label: 'MS → morphine sulfate', re: /\bMS\b(?=\s+\d)/g, to: 'morphine sulfate' },
  // Doses only: lab results (mg/dL, g/L) may keep a trailing zero for precision.
  { label: 'trailing zero removed (5.0 mg → 5 mg)', re: new RegExp(`(\\d+)\\.0+(?=\\s*${DOSE_UNIT}\\b(?!\\/d?L\\b))`, 'g'), to: '$1' },
  { label: 'leading zero added (.5 → 0.5)', re: /(^|[^\w.])\.(\d)/g, to: '$10.$2' },
  // ISMP error-prone abbreviations
  { label: 'cc → mL', re: /(\d)\s*cc\b/gi, to: '$1 mL' },
  { label: 'µg → mcg', re: /(\d)\s*(?:µg|μg|ug)\b/g, to: '$1 mcg' },
  {
    label: 'OD → once daily',
    re: new RegExp(`(\\b(?:IV|PO|IM|NG|OG|PR|${DOSE_UNIT}|kg)\\.?\\s+)O\\.?D\\b`, 'g'),
    to: '$1once daily',
  },
  { label: 'SQ → subcut', re: /\bSQ\b|\b[Ss]ub\s?[qQ]\b/g, to: 'subcut' },
];

export const applyNoteStandards = (input: string): StandardsResult => {
  let text = input;
  const fixes: string[] = [];
  for (const rule of RULES) {
    const next = text.replace(rule.re, rule.to);
    if (next !== text) {
      fixes.push(rule.label);
      text = next;
    }
  }
  const warnings: string[] = [];
  if (/\bD\s?\/\s?C\b/i.test(text)) warnings.push('"D/C" can mean discharge or discontinue: write the word.');
  return { text, fixes, warnings };
};
