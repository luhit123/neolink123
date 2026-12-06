/**
 * Dose arithmetic and safety checks for the medication chart.
 *
 * - parseDose reads "50 mg/kg", "10 mcg/kg/min", "75 mg", "15 ml per kg".
 * - checkDose compares a charted dose with the usual neonatal range for the
 *   drug, converting units, per-kg and per-day where it safely can, and says
 *   what the dose comes to for this baby's weight.
 * - chartAlerts looks across the whole chart: drugs that must not be given
 *   together in newborns, duplicates, doses outside the range, missing
 *   details, and antibiotics due their 48-hour review.
 */
import type { Medication, Patient } from '../../types';
import { AmountUnit, DosePer, DoseSpec, FREQUENCIES, FormularyDrug, lookupDrug, normalizeFrequency } from './formulary';

export interface ParsedDose {
  value: number;
  unit: AmountUnit;
  perKg: boolean;
  per: DosePer;
}

const UNIT_PATTERN = '(mcg|µg|ug|micrograms?|mics?|mg|milligrams?|gm|g|grams?|ml|millilit(?:er|re)s?|cc|units?|iu|u|meq|milliequivalents?)';
const DOSE_RE = new RegExp(
  `(\\d+(?:[.,]\\d+)*|\\.\\d+)\\s*${UNIT_PATTERN}\\b` +
  `(?:\\s*(?:\\/|per|a|each)\\s*(kg|kilo(?:gram)?s?)\\b)?` +
  `(?:\\s*(?:\\/|per|a|each)\\s*(dose|min(?:ute)?s?|h(?:ou)?rs?|h|hour|day|d|24\\s?h(?:ours?|rs?)?)\\b)?`,
  'i',
);

const unitOf = (raw: string): AmountUnit => {
  const u = raw.toLowerCase();
  if (/^(mcg|µg|ug|micrograms?|mics?)$/.test(u)) return 'mcg';
  if (/^(mg|milligrams?)$/.test(u)) return 'mg';
  if (/^(gm|g|grams?)$/.test(u)) return 'g';
  if (/^(ml|millilit(er|re)s?|cc)$/.test(u)) return 'mL';
  if (/^(meq|milliequivalents?)$/.test(u)) return 'mEq';
  return 'units';
};

const perOf = (raw: string | undefined): DosePer => {
  if (!raw) return 'dose';
  const p = raw.toLowerCase();
  if (/^min/.test(p)) return 'min';
  if (/^(h|hr|hrs|hour|hours)$/.test(p)) return 'hour';
  if (/^(day|d|24\s?h)/.test(p)) return 'day';
  return 'dose';
};

export const parseDose = (text: string | undefined): ParsedDose | null => {
  if (!text) return null;
  const m = DOSE_RE.exec(text);
  if (!m) return null;
  const value = Number(m[1].replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, unit: unitOf(m[2]), perKg: !!m[3], per: perOf(m[4]) };
};

const MASS: Partial<Record<AmountUnit, number>> = { g: 1_000_000, mg: 1000, mcg: 1 };

const convertAmount = (value: number, from: AmountUnit, to: AmountUnit): number | null => {
  if (from === to) return value;
  const a = MASS[from];
  const b = MASS[to];
  return a && b ? (value * a) / b : null;
};

const perDayOf = (frequency: string | undefined): number | null =>
  FREQUENCIES.find((f) => f.value === normalizeFrequency(frequency))?.perDay ?? null;

/** Express a parsed dose in a spec's terms, or null if that is not safe to do. */
const comparable = (d: ParsedDose, spec: DoseSpec, weightKg: number | null, frequency?: string): number | null => {
  let v = convertAmount(d.value, d.unit, spec.unit);
  if (v === null) return null;
  if (d.perKg !== spec.perKg) {
    if (!weightKg) return null;
    v = d.perKg ? v * weightKg : v / weightKg;
  }
  if (d.per !== spec.per) {
    const rate = (p: DosePer) => (p === 'min' ? 1440 : p === 'hour' ? 24 : 1);
    if ((d.per === 'min' || d.per === 'hour') && (spec.per === 'min' || spec.per === 'hour')) {
      v = (v * rate(d.per)) / rate(spec.per);
    } else if (d.per === 'dose' && spec.per === 'day') {
      const n = perDayOf(frequency);
      if (!n) return null;
      v *= n;
    } else if (d.per === 'day' && spec.per === 'dose') {
      const n = perDayOf(frequency);
      if (!n) return null;
      v /= n;
    } else {
      return null;
    }
  }
  return v;
};

export const fmt = (n: number): string => {
  if (n >= 1000) return Math.round(n).toLocaleString('en-IN');
  if (n >= 100) return String(Math.round(n));
  if (n >= 10) return String(Math.round(n * 10) / 10);
  if (n >= 1) return String(Math.round(n * 100) / 100);
  return String(Number(n.toPrecision(2)));
};

const PER_TEXT: Record<DosePer, string> = { dose: '/dose', min: '/min', hour: '/h', day: '/day' };
const unitText = (unit: AmountUnit, perKg: boolean, per: DosePer) => `${unit}${perKg ? '/kg' : ''}${PER_TEXT[per]}`;
export const rangeText = (s: DoseSpec): string =>
  `${s.min === s.max ? fmt(s.min) : `${fmt(s.min)}–${fmt(s.max)}`} ${unitText(s.unit, s.perKg, s.per)}`;

export type DoseStatus = 'ok' | 'low' | 'high' | 'very-low' | 'very-high' | 'unchecked';

export interface DoseCheck {
  status: DoseStatus;
  /** What the dose comes to for this baby, e.g. "71 mg per dose for 1.42 kg". */
  forBaby?: string;
  /** The range the dose was checked against. */
  range?: string;
  usual?: string;
  message?: string;
  drug?: FormularyDrug;
}

export interface DoseContext {
  weightKg: number | null;
  /** Ranges are neonatal: only check for babies in a newborn unit. */
  newborn: boolean;
}

export const checkDose = (med: Pick<Medication, 'name' | 'dose' | 'route' | 'frequency'>, ctx: DoseContext): DoseCheck => {
  const drug = lookupDrug(med.name);
  const parsed = parseDose(med.dose);
  const out: DoseCheck = { status: 'unchecked', drug, usual: drug?.usual };

  if (parsed && ctx.weightKg) {
    const w = fmt(ctx.weightKg);
    if (parsed.perKg) {
      out.forBaby = `${fmt(parsed.value * ctx.weightKg)} ${unitText(parsed.unit, false, parsed.per).replace('/dose', ' per dose').replace('/', ' per ')} for ${w} kg`;
    } else if (parsed.unit !== 'units' || drug?.doses.some((s) => s.unit === 'units')) {
      out.forBaby = `${fmt(parsed.value / ctx.weightKg)} ${unitText(parsed.unit, true, parsed.per)} at ${w} kg`;
    }
  }
  if (!drug || !parsed || !ctx.newborn) return out;

  const route = (med.route || '').toUpperCase();
  const specs = drug.doses.filter((s) => !s.routes || !route || s.routes.includes(route));
  const scored = specs
    .map((spec) => ({ spec, v: comparable(parsed, spec, ctx.weightKg, med.frequency) }))
    .filter((x): x is { spec: DoseSpec; v: number } => x.v !== null);
  if (!scored.length) return out;

  const within = scored.find(({ spec, v }) => v >= spec.min * 0.9 && v <= spec.max * 1.1);
  if (within) return { ...out, status: 'ok', range: rangeText(within.spec) };

  // Nearest range by ratio, so a bolus is judged against the bolus range.
  const nearest = scored
    .map((x) => ({ ...x, off: x.v > x.spec.max ? x.v / x.spec.max : x.spec.min / x.v }))
    .sort((a, b) => a.off - b.off)[0];
  const high = nearest.v > nearest.spec.max;
  const severe = nearest.off >= 2;
  const as = `${fmt(nearest.v)} ${unitText(nearest.spec.unit, nearest.spec.perKg, nearest.spec.per)}`;
  return {
    ...out,
    status: high ? (severe ? 'very-high' : 'high') : (severe ? 'very-low' : 'low'),
    range: rangeText(nearest.spec),
    message: `${as} is ${severe ? `${fmt(nearest.off)} times ${high ? 'above' : 'below'}` : high ? 'above' : 'below'} the usual ${rangeText(nearest.spec)}${severe ? '. Check for a decimal or unit slip.' : '. Check the dose.'}`,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// Weight
// ─────────────────────────────────────────────────────────────────────────────

export interface WeightUsed { kg: number; source: string }

const parseWeightKg = (raw: string | number | undefined): number | null => {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') return raw > 20 ? raw / 1000 : raw;
  const m = String(raw).match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|grams?)?/i);
  if (!m) return null;
  const v = Number(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit.startsWith('g') || (!unit && v > 20)) return v / 1000;
  return v;
};

/** The most recent weight on record, which dose checks use. */
export const latestWeight = (patient: Partial<Patient> | undefined): WeightUsed | null => {
  if (!patient) return null;
  const notes = [...(patient.progressNotes || [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  for (const n of notes) {
    const kg = parseWeightKg(n.vitals?.weight);
    if (kg && kg > 0.2 && kg < 150) {
      return { kg, source: `weight in note of ${new Date(n.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` };
    }
  }
  const options: Array<[number | undefined, string]> = [
    [patient.currentWeight, 'current weight'],
    [patient.weightOnAdmission, 'weight on admission'],
    [patient.birthWeight, 'birth weight'],
  ];
  for (const [v, source] of options) {
    const kg = parseWeightKg(v);
    if (kg && kg > 0.2 && kg < 150) return { kg, source };
  }
  return null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Whole-chart alerts
// ─────────────────────────────────────────────────────────────────────────────

export type AlertTone = 'critical' | 'warning' | 'info';
export interface ChartAlert { id: string; tone: AlertTone; title: string; detail: string }

const HOUR = 3_600_000;
const isActive = (m: Medication) => m.isActive !== false;

export const dayOfTherapy = (m: Medication, now = Date.now()): number | null => {
  const start = m.startDate ? new Date(m.startDate).getTime() : NaN;
  if (!Number.isFinite(start)) return null;
  const end = m.isActive === false && m.stopDate ? new Date(m.stopDate).getTime() : now;
  return Math.max(1, Math.floor((end - start) / (24 * HOUR)) + 1);
};

const AMINOGLYCOSIDES = new Set(['gentamicin', 'amikacin']);

export const chartAlerts = (
  meds: Medication[],
  opts: { newborn: boolean; weightKg: number | null; jaundice?: boolean; now?: number },
): ChartAlert[] => {
  const now = opts.now ?? Date.now();
  const active = meds.filter(isActive);
  const ids = active.map((m) => lookupDrug(m.name)?.id);
  const has = (id: string) => ids.includes(id);
  const alerts: ChartAlert[] = [];

  if (opts.newborn && has('ceftriaxone') && has('calcium-gluconate')) {
    alerts.push({ id: 'ceftriaxone-calcium', tone: 'critical', title: 'Ceftriaxone with IV calcium', detail: 'Do not give together in newborns: they can form deposits in the lungs and kidneys. Use cefotaxime instead.' });
  }
  const phototherapy = active.some((m) => lookupDrug(m.name)?.cls === 'phototherapy');
  if (opts.newborn && has('ceftriaxone') && (phototherapy || opts.jaundice)) {
    alerts.push({ id: 'ceftriaxone-jaundice', tone: 'warning', title: 'Ceftriaxone in a jaundiced baby', detail: 'Ceftriaxone can raise free bilirubin. Cefotaxime is usually preferred.' });
  }
  const aminos = [...new Set(ids.filter((id): id is string => !!id && AMINOGLYCOSIDES.has(id)))];
  if (aminos.length > 1) {
    alerts.push({ id: 'two-aminoglycosides', tone: 'warning', title: 'Two aminoglycosides', detail: 'Gentamicin and amikacin are both charted. Usually only one is needed.' });
  }
  if (aminos.length && has('vancomycin')) {
    alerts.push({ id: 'amino-vanco', tone: 'warning', title: 'Aminoglycoside with vancomycin', detail: 'Both can harm the kidneys and hearing. Check levels, creatinine and urine output.' });
  }
  if (aminos.length && has('furosemide')) {
    alerts.push({ id: 'amino-furosemide', tone: 'warning', title: 'Aminoglycoside with furosemide', detail: 'Together they raise the risk of hearing and kidney damage. Monitor levels and urine output.' });
  }

  const seen = new Map<string, string>();
  active.forEach((m) => {
    const key = lookupDrug(m.name)?.id ?? m.name.trim().toLowerCase();
    if (seen.has(key)) {
      alerts.push({ id: `duplicate-${key}`, tone: 'warning', title: `${m.name} is charted twice`, detail: 'Stop one of the two entries, or check that both are meant.' });
    }
    seen.set(key, m.name);
  });

  const off = active
    .map((m) => ({ m, c: checkDose(m, { weightKg: opts.weightKg, newborn: opts.newborn }) }))
    .filter(({ c }) => c.status !== 'ok' && c.status !== 'unchecked');
  if (off.length) {
    const severe = off.some(({ c }) => c.status === 'very-high' || c.status === 'very-low');
    alerts.push({
      id: 'dose-range',
      tone: severe ? 'critical' : 'warning',
      title: off.length === 1 ? `${off[0].m.name}: dose outside the usual range` : `${off.length} doses outside the usual range`,
      detail: off.map(({ m, c }) => (off.length === 1 ? c.message : `${m.name}: ${c.message}`)).join(' '),
    });
  }

  const missing = active.filter((m) => !lookupDrug(m.name)?.noDose && (!m.dose?.trim() || /as prescribed/i.test(m.dose) || !m.frequency));
  if (missing.length) {
    alerts.push({ id: 'missing-details', tone: 'info', title: 'Dose or frequency not written', detail: `${missing.map((m) => m.name).join(', ')}. Complete the order so the nurse can give it safely.` });
  }

  if (opts.newborn) {
    const abx = active.filter((m) => lookupDrug(m.name)?.cls === 'antimicrobial' || (!lookupDrug(m.name) && /cillin|cef|penem|mycin|micin/i.test(m.name)));
    const due = abx.filter((m) => (dayOfTherapy(m, now) ?? 0) >= 3);
    if (due.length) {
      const day = Math.max(...due.map((m) => dayOfTherapy(m, now) ?? 0));
      alerts.push({
        id: 'antibiotic-review',
        tone: 'info',
        title: `Antibiotics on day ${day}: review`,
        detail: `${due.map((m) => m.name).join(', ')}. Check the blood culture and the baby: stop if the culture is negative and the baby is well, or set the planned duration.`,
      });
    }
  }

  const order: Record<AlertTone, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.tone] - order[b.tone]);
};
