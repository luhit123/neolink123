/**
 * AI-written summary of an analysis page, through NeoLink's server: OpenAI
 * first (the provider NeoLink's other AI features use), Gemini as a fallback.
 *
 * - Only totals, rates and ranges computed by the statistics engine are sent:
 *   never patient-level records, names or contact details.
 * - The model is told to use only those numbers. Every number in its answer is
 *   then checked against them; anything not found is flagged on screen.
 * - Findings are described as links, not proven causes.
 */
import { doc, getDoc } from 'firebase/firestore';
import { db, auth } from '../../firebaseConfig';
import { callGeminiProxy, callOpenAIProxy } from '../aiProxyClient';

export type SummaryLanguage = 'English' | 'Assamese' | 'Hindi';

export const SUMMARY_LANGUAGES: Array<{ id: SummaryLanguage; label: string }> = [
  { id: 'English', label: 'English' },
  { id: 'Assamese', label: 'অসমীয়া' },
  { id: 'Hindi', label: 'हिन्दी' },
];

/** Aggregate numbers only. Keys are plain-English labels the model can quote. */
export type SummaryFacts = Record<string, unknown>;

export interface AISummary {
  headline: string;
  findings: string[];
  priorities: Array<{ action: string; who: string; why: string }>;
  caution?: string;
  /** Numbers in the text that do not appear in the facts. Empty = all checked. */
  unverifiedNumbers: string[];
  /** Who wrote it, e.g. "OpenAI GPT-4o". */
  provider: string;
  model: string;
  language: SummaryLanguage;
}

const OPENAI_MODEL = 'gpt-4o';
const GEMINI_MODEL = 'gemini-2.5-flash';

// ------------------------------------------------------------------ number checking

const NATIVE_DIGITS = /[০-৯०-९]/g;
const toAsciiDigits = (s: string) =>
  s.replace(NATIVE_DIGITS, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x09e6 && code <= 0x09ef ? code - 0x09e6 : code - 0x0966);
  });

const numbersIn = (text: string): number[] =>
  (toAsciiDigits(text).replace(/(\d),(?=\d{2,3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

const collectNumbers = (value: unknown, out: number[]) => {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  else if (typeof value === 'string') out.push(...numbersIn(value));
  else if (Array.isArray(value)) value.forEach((v) => collectNumbers(v, out));
  // Labels count too ("Deaths within 24 hours", "Under 2.5 kg").
  else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => { out.push(...numbersIn(k)); collectNumbers(v, out); });
};

/**
 * Numbers in `text` that cannot be matched to a number in `facts`, allowing
 * normal rounding (to 0–2 decimals). Small whole numbers (0–10) are allowed,
 * as they are used for counting ("three delays", "two hospitals").
 */
export const findUnverifiedNumbers = (text: string, facts: SummaryFacts): string[] => {
  const known: number[] = [];
  collectNumbers(facts, known);
  const matches = (n: number) =>
    known.some((k) => [0, 1, 2].some((d) => Math.abs(Number(k.toFixed(d)) - n) < 1e-9) || Math.abs(k - n) < 1e-9);
  const bad = numbersIn(text).filter((n) => !(Number.isInteger(n) && n <= 10) && !matches(n));
  return [...new Set(bad.map(String))];
};

// ------------------------------------------------------------------ prompt

const instructions = (language: SummaryLanguage) => `You are a public-health analyst helping district health officers and newborn-unit doctors in Assam reduce newborn and infant deaths.

Write a short summary of the FACTS below.

Rules:
- Use ONLY numbers that appear in FACTS. Never calculate new numbers, never estimate, never round differently from FACTS.
- Describe findings as links ("linked with", "more common among"), never as proven causes.
- Where FACTS marks numbers as small or unreliable, say so.
- Plain words a busy health worker understands. No jargon, no abbreviations without explaining them once.
- Practical priorities: what to do, who should do it (ASHA, ANM, medical officer, facility in-charge, district officer), and why.
- Write in ${language}. Write all numbers with Western digits (0-9).

Reply with JSON only:
{"headline": "one sentence", "findings": ["3 to 5 short sentences"], "priorities": [{"action": "", "who": "", "why": ""}], "caution": "one sentence on data limits"}
Give at most 3 priorities.`;

const parseJson = (text: string): Partial<AISummary> => {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned);
};

/** Has the signed-in user turned on optional AI features (at sign-in)? */
export const hasAIConsent = async (): Promise<boolean> => {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() && snap.data()?.aiConsentAccepted === true;
  } catch {
    return false;
  }
};

const askOpenAI = async (facts: SummaryFacts, language: SummaryLanguage): Promise<string> => {
  const { text } = await callOpenAIProxy({
    model: OPENAI_MODEL,
    messages: [
      { role: 'system', content: instructions(language) },
      { role: 'user', content: `FACTS:\n${JSON.stringify(facts, null, 1)}` },
    ],
    temperature: 0.2,
    maxTokens: 1500,
    jsonMode: true,
  });
  return text ?? '';
};

const askGemini = async (facts: SummaryFacts, language: SummaryLanguage): Promise<string> => {
  const response = await callGeminiProxy({
    model: GEMINI_MODEL,
    contents: [{ role: 'user', parts: [{ text: `${instructions(language)}\n\nFACTS:\n${JSON.stringify(facts, null, 1)}` }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1500, responseMimeType: 'application/json' },
  });
  return response?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') ?? '';
};

export const writeAISummary = async (facts: SummaryFacts, language: SummaryLanguage = 'English'): Promise<AISummary> => {
  let text = '';
  let provider = 'OpenAI GPT-4o';
  let model = OPENAI_MODEL;
  try {
    text = await askOpenAI(facts, language);
  } catch (openAiError) {
    // Fall back to Gemini; if both fail, report the first (main) failure.
    try {
      text = await askGemini(facts, language);
      provider = 'Google Gemini';
      model = GEMINI_MODEL;
    } catch {
      throw openAiError;
    }
  }
  if (!text.trim()) throw new Error('The AI service returned no text.');
  const parsed = parseJson(text);
  const summary: AISummary = {
    headline: String(parsed.headline ?? ''),
    findings: Array.isArray(parsed.findings) ? parsed.findings.map(String).slice(0, 6) : [],
    priorities: Array.isArray(parsed.priorities)
      ? parsed.priorities.slice(0, 3).map((p) => ({ action: String(p?.action ?? ''), who: String(p?.who ?? ''), why: String(p?.why ?? '') }))
      : [],
    caution: parsed.caution ? String(parsed.caution) : undefined,
    unverifiedNumbers: [],
    provider,
    model,
    language,
  };
  const allText = [summary.headline, ...summary.findings, ...summary.priorities.flatMap((p) => [p.action, p.who, p.why]), summary.caution ?? ''].join(' \n ');
  summary.unverifiedNumbers = findUnverifiedNumbers(allText, facts);
  return summary;
};
