/**
 * Turns dictated orders and clinical notes into structured medication orders.
 *
 * Two readers, same output:
 * - AI (OpenAI through the NeoLink proxy, only for users who turned AI on):
 *   best with free speech. Its answer is checked against the text: an order
 *   whose words or drug are not in the text is dropped, and a dose whose
 *   number is not in the text is cleared. It cannot invent an order.
 * - On-device reader: rules and the built-in formulary. Used when AI is off,
 *   offline or fails, so the feature always works.
 *
 * Nothing here changes the chart: the clinician reviews every order first.
 */
import type { Patient } from '../../types';
import { callOpenAIProxy } from '../aiProxyClient';
import { hasAIConsent } from '../aiAnalysis/aiNarrative';
import { fmt, parseDose } from './doseCheck';
import { ALIAS_INDEX, FormularyDrug, lookupDrug, normalizeFrequency } from './formulary';

export type OrderAction = 'start' | 'change' | 'stop' | 'continue';

export interface ExtractedOrder {
  /** Name to chart: the formulary name when the drug is known. */
  drugName: string;
  drugId?: string;
  action: OrderAction;
  dose?: string;
  /** "to 10" with no unit: the number, to combine with the charted unit. */
  doseNumber?: number;
  route?: string;
  frequency?: string;
  indication?: string;
  /** The words the order was read from. */
  evidence: string;
  confidence: 'high' | 'medium' | 'low';
  /** Why confidence is not high, for the reviewer. */
  caveat?: string;
}

export interface ExtractionResult {
  orders: ExtractedOrder[];
  method: 'ai' | 'on-device';
  /** Shown to the user when AI was not used, or something was dropped. */
  note?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Text helpers
// ─────────────────────────────────────────────────────────────────────────────

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "fifty", "one hundred and twenty", "zero point five", "half" → digits. */
export const wordsToDigits = (text: string): string => {
  const word = `(?:${[...Object.keys(SMALL), ...Object.keys(TENS)].join('|')})`;
  const run = new RegExp(`\\b(?:a\\s+)?(?:${word}|hundred|thousand)(?:[\\s-]+(?:and\\s+)?(?:${word}|hundred|thousand))*(?:\\s+point(?:\\s+${word})+)?\\b`, 'gi');
  let out = text.replace(run, (m) => {
    const [whole, frac] = m.toLowerCase().split(/\s+point\s+/);
    let total = 0;
    let current = 0;
    let any = false;
    for (const w of whole.split(/[\s-]+/)) {
      if (w === 'and') continue;
      if (w === 'a') { current = current || 1; continue; }
      if (w in SMALL) { current += SMALL[w]; any = true; } else if (w in TENS) { current += TENS[w]; any = true; } else if (w === 'hundred') { current = (current || 1) * 100; any = true; } else if (w === 'thousand') { total += (current || 1) * 1000; current = 0; any = true; }
    }
    if (!any) return m;
    let value = String(total + current);
    if (frac) value += `.${frac.split(/\s+/).map((w) => SMALL[w] ?? '').join('')}`;
    return value;
  });
  out = out.replace(/(\d)\s+point\s+(\d)/gi, '$1.$2').replace(/\bpoint\s+(\d)/gi, '0.$1');
  return out;
};

const squash = (s: string) => wordsToDigits(s).toLowerCase().replace(/[^a-z0-9%./]+/g, ' ').replace(/\s+/g, ' ').trim();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const ALIAS_RES = ALIAS_INDEX.map(({ alias, drug }) => ({
  drug,
  re: new RegExp(`(^|[^a-z0-9])(${escapeRe(alias).replace(/ /g, '[\\s\\-]+')})(?=[^a-z0-9]|$)`, 'gi'),
}));

const ROUTE_RES: Array<[string, RegExp]> = [
  ['IV', /\b(iv|i\.v\.?|intravenous(?:ly)?|intra venous(?:ly)?)\b/i],
  ['IM', /\b(im|i\.m\.?|intramuscular(?:ly)?)\b/i],
  ['ETT', /\b(ett|endotracheal(?:ly)?|intratracheal(?:ly)?|via (?:the )?(?:et |endotracheal )?tube|lisa|insure)\b/i],
  ['OG', /\b(og|orogastric)\b/i],
  ['NG', /\b(ng|nasogastric|ryles?)\b/i],
  ['INH', /\b(neb|nebs|nebuli[sz]ed|nebuli[sz]ation|inhaled|inhalation|mdi)\b/i],
  ['SC', /\b(sc|s\.c\.|subcut(?:aneous)?(?:ly)?)\b/i],
  ['PR', /\b(pr|rectal(?:ly)?|per rectum|suppository)\b/i],
  ['TOP', /\b(topical(?:ly)?|local application)\b/i],
  ['PO', /\b(po|p\.o\.|oral(?:ly)?|by mouth|per oral)\b/i],
];

export const normalizeRoute = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const hit = ROUTE_RES.find(([, re]) => re.test(raw));
  return hit ? hit[0] : raw.trim().toUpperCase() || undefined;
};

const FREQ_RE = new RegExp([
  'q\\s?\\d+\\s?h(?:rs?|ourly)?\\b',
  'every\\s+\\d+\\s*h(?:ours?|rs?)?\\b',
  '\\d+\\s?-?\\s?hourly\\b',
  '\\b(?:od|bd|bid|tds|tid|qid|qds|stat|prn|sos)\\b',
  'once (?:a day|daily)', 'twice (?:a day|daily)', 'three times (?:a day|daily)', 'four times (?:a day|daily)',
  'thrice daily', 'every day', '\\bdaily\\b', 'alternate days?', 'twice (?:a )?week(?:ly)?',
  'continuous(?:ly)?(?: infusion)?', '\\binfusion\\b', '\\bdrip\\b', 'as needed', 'when needed', 'single dose', '\\bonce\\b',
].join('|'), 'i');

const findFrequency = (s: string): string | undefined => {
  const m = FREQ_RE.exec(s);
  if (!m) return undefined;
  const f = m[0].toLowerCase().replace(/\s+/g, ' ').trim();
  if (/alternate/.test(f)) return 'q48h';
  if (/^every (\d+)/.test(f)) return normalizeFrequency(`q${f.match(/\d+/)![0]}h`);
  if (/^(\d+) ?-? ?hourly$/.test(f)) return normalizeFrequency(`q${f.match(/\d+/)![0]}h`);
  if (/^q ?(\d+) ?h/.test(f)) return normalizeFrequency(`q${f.match(/\d+/)![0]}h`);
  if (/continuous|infusion|drip/.test(f)) return 'Continuous';
  if (/once$|single dose/.test(f)) return 'STAT';
  if (/when needed/.test(f)) return 'PRN';
  if (/week/.test(f)) return 'Twice weekly';
  return normalizeFrequency(f);
};

const doseString = (text: string): { dose?: string; number?: number } => {
  const d = parseDose(text);
  if (d) {
    const per = d.per === 'dose' ? '' : d.per === 'hour' ? '/h' : `/${d.per}`;
    return { dose: `${fmt(d.value)} ${d.unit}${d.perKg ? '/kg' : ''}${per}` };
  }
  const bare = text.match(/\bto\s+(\d+(?:\.\d+)?)\b/i);
  return bare ? { number: Number(bare[1]) } : {};
};

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

// ─────────────────────────────────────────────────────────────────────────────
// On-device reader
// ─────────────────────────────────────────────────────────────────────────────

const STOP_PRE = /\b(stop|stopped|stopping|discontinue|discontinued|d\/c|dc|hold|held|omit|omitted|cease|withhold|withheld|remove|off)\b/gi;
const CHANGE_PRE = /\b(increase|increased|increasing|decrease|decreased|reduce|reduced|change|changed|titrate|titrated|hike|hiked|escalate|escalated|taper|tapered|wean|weaned|step up|step down|revise|revised)\b/gi;
const CONTINUE_PRE = /\b(continue|continued|continuing|cont\.?|same|maintain)\b|(?<!\bput )\bon\b/gi;
const START_PRE = /\b(start|started|starting|begin|give|given|add|added|commence|commenced|initiate|initiated|load|loading|bolus|prescribe|prescribed|plan|planned|transfuse|transfused|put on)\b/gi;
const NEGATED = /\b(no|not|nil|without|avoid|avoiding|allergic to|instead of)(\s+on)?\s*$/i;
const POST_STOP = /^\W*(?:to be\s+|is\s+|was\s+|has been\s+|being\s+)?(stopped|discontinued|held|omitted|withheld|off|dc'?d|ceased)\b/i;
const POST_CHANGE = /^\W*(?:to be\s+|is\s+|was\s+|has been\s+)?(increased|decreased|reduced|changed|hiked|escalated|tapered|weaned)\b/i;
const POST_CONTINUE = /^\W*(?:to\s+)?(continue|continued|continues)\b/i;
const NEGATED_POST = /^\W*(?:is\s+|was\s+)?(not (?:given|needed|required|started)|withheld due)/i;
const CONNECTOR_ONLY = /^[\s,&/+]*(and|or|plus|with|&|,)?[\s,&/+]*$/i;
/** "...12 hourly and gentamicin": the order before carries on. */
const ENDS_WITH_CONNECTOR = /(?:^|[\s,])(and|plus|also|&)\s*$|,\s*$/i;

interface Mention { start: number; end: number; drug?: FormularyDrug; name: string }

const UNKNOWN_RE = /\b(?:inj|injection|tab|tablet|syp|syrup|cap|capsule|drops?|neb)\.?\s+([a-z][a-z-]{2,})(?:\s+([a-z][a-z-]{2,}))?/gi;
const NOT_A_NAME = /^(iv|im|po|mg|mcg|ml|kg|stat|once|daily|every|for|to|and|with|the|in|at|per|via|dose|doses|bolus|infusion)$/i;

const findMentions = (clause: string): Mention[] => {
  const found: Mention[] = [];
  for (const { drug, re } of ALIAS_RES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(clause))) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      if (!found.some((f) => start < f.end && end > f.start)) found.push({ start, end, drug, name: drug.name });
    }
  }
  UNKNOWN_RE.lastIndex = 0;
  let u: RegExpExecArray | null;
  while ((u = UNKNOWN_RE.exec(clause))) {
    const first = u[1];
    if (NOT_A_NAME.test(first) || lookupDrug(first)) continue;
    const start = u.index + u[0].indexOf(first);
    const words = [first, u[2] && !NOT_A_NAME.test(u[2]) && !/^\d/.test(u[2]) ? u[2] : ''].filter(Boolean);
    const end = start + words.join(' ').length;
    if (!found.some((f) => start < f.end && end > f.start)) found.push({ start, end, name: words.map(capitalise).join(' ') });
  }
  return found.sort((a, b) => a.start - b.start);
};

const lastMatch = (re: RegExp, s: string): number => {
  re.lastIndex = 0;
  let last = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) last = m.index;
  return last;
};

const ACTION_RANK: Record<OrderAction, number> = { stop: 4, change: 3, start: 2, continue: 1 };

export const extractOrdersOnDevice = (rawText: string): ExtractedOrder[] => {
  const text = wordsToDigits(rawText);
  // Split into sentences, but not at "Inj.", "i.v." or a decimal point.
  const clauses = text
    .split(/(?<!\b(?:inj|tab|syp|cap|dr|vs|approx|no|[a-z]))\.(?=\s|$)|[;\n•]|(?:\s-\s)/i)
    .map((c) => c.trim())
    .filter(Boolean);
  const orders: Array<ExtractedOrder & { explicit: boolean; seq: number }> = [];
  let seq = 0;

  for (const clause of clauses) {
    const mentions = findMentions(clause);
    let prevAction: OrderAction | null = null;
    let prevEvidenceStart = 0;
    mentions.forEach((mention, i) => {
      const prevEnd = i > 0 ? mentions[i - 1].end : 0;
      const nextStart = i < mentions.length - 1 ? mentions[i + 1].start : clause.length;
      const pre = clause.slice(prevEnd, mention.start);
      const post = clause.slice(mention.end, nextStart);
      if (NEGATED.test(pre) || NEGATED_POST.test(post)) return;

      const verbs: Array<[OrderAction, number]> = [
        ['stop', lastMatch(STOP_PRE, pre)],
        ['change', lastMatch(CHANGE_PRE, pre)],
        ['continue', lastMatch(CONTINUE_PRE, pre)],
        ['start', lastMatch(START_PRE, pre)],
      ];
      const best = verbs.filter(([, at]) => at >= 0).sort((a, b) => b[1] - a[1])[0];
      let action: OrderAction | null = best ? best[0] : null;
      let evidenceStart = best ? prevEnd + best[1] : mention.start;
      if (POST_STOP.test(post)) action = 'stop';
      else if (POST_CHANGE.test(post)) action = 'change';
      else if (!action && POST_CONTINUE.test(post)) action = 'continue';
      if (!action && i > 0 && prevAction && (CONNECTOR_ONLY.test(pre) || ENDS_WITH_CONNECTOR.test(pre))) {
        action = prevAction;
        evidenceStart = CONNECTOR_ONLY.test(pre) ? prevEvidenceStart : mention.start;
      }
      const explicit = !!action;
      action = action ?? 'start';
      prevAction = action;
      prevEvidenceStart = evidenceStart;

      const afterVerb = best ? pre.slice(best[1]) : '';
      const doseSource = action === 'change' && /\bto\s+\d/i.test(post) ? post.slice(post.search(/\bto\s+\d/i)) : post;
      const { dose, number } = action === 'stop' ? {} : (() => {
        const fromPost = doseString(doseSource);
        return fromPost.dose || fromPost.number !== undefined ? fromPost : doseString(afterVerb);
      })();
      const routeHit = action === 'stop' ? undefined : ROUTE_RES.find(([, re]) => re.test(post) || re.test(afterVerb));
      let frequency = action === 'stop' ? undefined : findFrequency(post) ?? findFrequency(afterVerb);
      if (!frequency && action !== 'stop') {
        if (dose && /\/(min|h)$/.test(dose)) frequency = 'Continuous';
        else if (mention.drug?.frequencies.length === 1) frequency = mention.drug.frequencies[0];
      }
      const route = routeHit?.[0] ?? (action !== 'stop' && mention.drug?.routes.length === 1 ? mention.drug.routes[0] : undefined);

      const evidence = clause.slice(Math.max(0, evidenceStart), nextStart)
        .replace(/^[\s,&/+-]*(and|or|then)?\s*/i, '')
        .replace(/[\s,&/+-]*\b(and|or|then|also|plus)?[\s,&/+-]*$/i, '')
        .trim()
        .slice(0, 180);
      const needsDose = action === 'start' && !mention.drug?.noDose && !dose;
      orders.push({
        drugName: mention.drug?.name ?? mention.name,
        drugId: mention.drug?.id,
        action,
        dose,
        doseNumber: number,
        route,
        frequency,
        evidence: evidence || clause.slice(0, 180),
        confidence: !mention.drug ? 'low' : explicit && !needsDose ? 'high' : 'medium',
        caveat: !mention.drug ? 'Not in the built-in drug list: check the name.' : needsDose ? 'No dose was said.' : undefined,
        explicit,
        seq: seq++,
      });
    });
  }

  // One order per drug: the clearest one wins (stop beats change beats start).
  const best = new Map<string, (typeof orders)[number]>();
  for (const o of orders) {
    const key = o.drugId ?? o.drugName.toLowerCase();
    const cur = best.get(key);
    const score = (x: typeof o) => (x.explicit ? 10 : 0) + ACTION_RANK[x.action] + (x.dose ? 0.5 : 0) + (x.route ? 0.2 : 0) + (x.frequency ? 0.2 : 0);
    if (!cur || score(o) >= score(cur)) best.set(key, o);
  }
  return [...best.values()].sort((a, b) => a.seq - b.seq).map(({ explicit: _e, seq: _s, ...o }) => o);
};

// ─────────────────────────────────────────────────────────────────────────────
// AI reader
// ─────────────────────────────────────────────────────────────────────────────

const AI_MODEL = 'gpt-4o';

const SYSTEM_PROMPT = `You are a careful neonatal clinical pharmacist. You read clinical notes and dictated orders from a newborn or children's unit and list every medication or treatment ORDER in them. You reply with JSON only.`;

const buildPrompt = (text: string, ctx: OrderContext) => `Patient: ${ctx.unitLabel}${ctx.ageText ? `, ${ctx.ageText}` : ''}.
Drugs already on the chart: ${ctx.charted.length ? ctx.charted.join(', ') : 'none'}.

Text:
"""
${text}
"""

Return {"orders":[{"drug":"","action":"","dose":"","route":"","frequency":"","indication":"","evidence":""}]}.

Rules:
- Only orders the text actually states. Never add a drug that is not in the text. Never guess a dose, route or frequency that is not stated: leave it "".
- Count drugs and treatments: antibiotics, IV fluids, feeds, blood products, phototherapy, surfactant, vitamins. Do not count oxygen, CPAP or ventilator settings, tests, or plans to "consider" something.
- action: "start" (new, or given now), "change" (dose, route or frequency changed), "stop" (stopped, discontinued, held), "continue" (already running, continued).
- drug: the generic name (e.g. "Amikacin", "Caffeine citrate", "Packed red cells", "Double surface phototherapy").
- dose: digits and unit as stated, per kg when stated: "50 mg/kg", "10 mcg/kg/min", "15 mL/kg", "60 mL/kg/day", "1 mg". For a change, the new dose.
- route: one of IV, IM, PO, NG, OG, ETT, INH, SC, PR, TOP, or "".
- frequency: one of q2h, q3h, q4h, q6h, q8h, q12h, q24h, q36h, q48h, STAT, Continuous, PRN, or "".
- evidence: copy the exact words from the text that give this order (at most 25 words).
- If there are no orders, return {"orders":[]}.`;

export interface OrderContext {
  unitLabel: string;
  ageText?: string;
  charted: string[];
  /** Words to blank out before text leaves the device (names). */
  redact: string[];
}

export const orderContextFor = (patient: Partial<Patient> | undefined, charted: string[]): OrderContext => {
  const names = [patient?.name, patient?.motherName, (patient as { fatherName?: string } | undefined)?.fatherName]
    .filter((n): n is string => !!n)
    .flatMap((n) => n.split(/\s+/))
    .map((w) => w.replace(/[^\p{L}'-]/gu, ''))
    .filter((w) => w.length >= 3 && !/^(baby|of|b\/o|male|female|twin|boy|girl)$/i.test(w));
  return {
    unitLabel: patient?.unit ? `${patient.unit} patient` : 'patient',
    ageText: patient?.age !== undefined && patient?.ageUnit ? `${patient.age} ${String(patient.ageUnit).toLowerCase()} old` : undefined,
    charted,
    redact: [...new Set(names)],
  };
};

export const redactText = (text: string, words: string[]): string =>
  words.reduce((t, w) => t.replace(new RegExp(`\\b${escapeRe(w)}\\b`, 'gi'), '[name]'), text);

interface RawAIOrder { drug?: string; action?: string; dose?: string; route?: string; frequency?: string; indication?: string; evidence?: string }

/** Check every AI order against the text it came from. Exported for tests. */
export const validateAIOrders = (raw: RawAIOrder[], source: string): { orders: ExtractedOrder[]; dropped: number } => {
  const src = squash(source);
  const digits = new Set((wordsToDigits(source).match(/\d+(?:\.\d+)?/g) || []).map((n) => String(Number(n))));
  let dropped = 0;
  const orders: ExtractedOrder[] = [];
  for (const r of raw) {
    const name = (r.drug || '').trim();
    if (!name) { dropped++; continue; }
    const drug = lookupDrug(name);
    const evidence = (r.evidence || '').trim();
    const evidenceFound = !!evidence && src.includes(squash(evidence));
    const drugFound = drug
      ? [drug.name, ...drug.aliases].some((a) => ` ${src} `.includes(` ${squash(a)} `))
      : ` ${src} `.includes(` ${squash(name)} `);
    if (!evidenceFound && !drugFound) { dropped++; continue; }

    const action = (['start', 'change', 'stop', 'continue'] as const).find((a) => a === (r.action || '').toLowerCase()) ?? 'start';
    let dose = action === 'stop' ? undefined : (r.dose || '').trim() || undefined;
    let caveat: string | undefined;
    if (dose) {
      const nums = (dose.match(/\d+(?:\.\d+)?/g) || []).map((n) => String(Number(n)));
      if (!nums.length || nums.some((n) => !digits.has(n))) {
        dose = undefined;
        caveat = 'The dose could not be matched to the words: enter it.';
      } else {
        const tidy = doseString(dose).dose;
        if (tidy) dose = tidy;
      }
    }
    const frequency = action === 'stop' ? undefined : normalizeFrequency((r.frequency || '').trim() || undefined);
    const route = action === 'stop' ? undefined : normalizeRoute((r.route || '').trim() || undefined);
    const needsDose = action === 'start' && !drug?.noDose && !dose;
    orders.push({
      drugName: drug?.name ?? name.replace(/\b\w/g, (c) => c.toUpperCase()),
      drugId: drug?.id,
      action,
      dose,
      route,
      frequency,
      indication: (r.indication || '').trim() || undefined,
      evidence: evidenceFound ? evidence : evidence || name,
      confidence: !evidenceFound || caveat || !drug ? (drugFound ? 'medium' : 'low') : needsDose ? 'medium' : 'high',
      caveat: caveat ?? (!drug ? 'Not in the built-in drug list: check the name.' : needsDose ? 'No dose was said.' : undefined),
    });
  }
  return { orders, dropped };
};

const parseJson = (text: string): { orders?: RawAIOrder[] } => {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned);
};

export const extractOrders = async (
  text: string,
  ctx: OrderContext,
  opts: { allowAI?: boolean } = {},
): Promise<ExtractionResult> => {
  const source = text.trim();
  if (!source) return { orders: [], method: 'on-device' };
  const local = (note?: string): ExtractionResult => ({ orders: extractOrdersOnDevice(source), method: 'on-device', note });

  if (opts.allowAI === false) return local();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return local('Offline: read on this device.');
  if (!(await hasAIConsent())) return local('AI is off for your account, so the orders were read on this device.');

  try {
    const safe = redactText(source, ctx.redact);
    const { text: reply } = await callOpenAIProxy({
      model: AI_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildPrompt(safe, ctx) },
      ],
      temperature: 0,
      maxTokens: 1200,
      jsonMode: true,
    });
    const parsed = parseJson(reply);
    const { orders, dropped } = validateAIOrders(Array.isArray(parsed.orders) ? parsed.orders : [], safe);
    // The AI may miss a plainly written order; add any the on-device reader is sure of.
    const sure = extractOrdersOnDevice(source).filter((o) => o.confidence === 'high');
    const merged = [...orders];
    for (const o of sure) {
      if (!merged.some((m) => (m.drugId ?? m.drugName.toLowerCase()) === (o.drugId ?? o.drugName.toLowerCase()))) merged.push(o);
    }
    return {
      orders: merged,
      method: 'ai',
      note: dropped ? `${dropped} suggestion${dropped === 1 ? ' was' : 's were'} left out because ${dropped === 1 ? 'it was' : 'they were'} not in the text.` : undefined,
    };
  } catch {
    return local('AI could not be reached, so the orders were read on this device.');
  }
};
