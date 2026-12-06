/**
 * Background for the mortality review: the facts AI Analysis needs to find
 * gaps in care beyond the clinical record (the mother, the birth, the journey
 * here, the home). One list drives the form, the progress shown on the
 * patient page and what AI Analysis can use.
 *
 * Each question is asked only when it applies (the journey only for babies
 * born elsewhere, KMC only for small babies...), and counts as answered when
 * the record already holds the answer: a NeoLink referral, the admission
 * vitals, the first notes, the lab results.
 */
import { AdmissionType, ModeOfDelivery } from '../../types';
import type { LabResult, MaternalHistory, Patient, VitalSigns } from '../../types';
import { getPatientAdmissionDate, parseAnalyticsDate } from '../../utils/analytics';

// ─────────────────────────────────────────────────────────────────────────────
// Who the baby is
// ─────────────────────────────────────────────────────────────────────────────

/** Born elsewhere and brought here (any outborn admission). */
export const isOutborn = (p: Partial<Patient>): boolean =>
  p.admissionType ? p.admissionType !== AdmissionType.Inborn : /outborn/i.test(p.birthType ?? '');

/** Sent by a health facility (not brought from home). */
export const isFacilityReferral = (p: Partial<Patient>): boolean =>
  p.admissionType === AdmissionType.OutbornHealthFacility
  || (p.admissionType === AdmissionType.Outborn && !!(p.referringHospital || p.referredFrom))
  || typeof p.metadata?.referralId === 'string';

/** Birth weight in grams (records hold kg; a few legacy imports hold grams). */
export const birthWeightGrams = (p: Partial<Patient>): number | null => {
  const w = p.birthWeight ?? p.weight;
  if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) return null;
  return w > 20 ? w : Math.round(w * 1000);
};

const gestationWeeks = (p: Partial<Patient>): number | null => {
  const ga = p.gestationalAgeWeeks ?? p.gestationalAge;
  return typeof ga === 'number' && ga >= 20 && ga <= 45 ? ga : null;
};

/** Lowest Hb recorded in pregnancy, g/dL. */
export const lowestMaternalHb = (mh?: MaternalHistory): number | null => {
  const values = (mh?.hbReadings ?? []).map((r) => r.value).filter((v) => Number.isFinite(v));
  return values.length ? Math.min(...values) : null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Measures on arrival, from wherever the record holds them
// ─────────────────────────────────────────────────────────────────────────────

export type MeasureSource = 'entered' | 'admission' | 'note' | 'lab';
export interface Measure {
  value: number;
  from: MeasureSource;
}

export const MEASURE_SOURCE_LABEL: Record<MeasureSource, string> = {
  entered: 'entered',
  admission: 'from the admission vitals',
  note: 'from the first note',
  lab: 'from the lab results',
};

const HOUR = 3_600_000;

/** Temperature as written ("36.2", "97.5 F") in °C; null if not a body temperature. */
export const celsius = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const c = n > 45 ? ((n - 32) * 5) / 9 : n;
  return c >= 30 && c <= 43 ? Math.round(c * 10) / 10 : null;
};

const percent = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
  return Number.isFinite(n) && n >= 40 && n <= 100 ? Math.round(n) : null;
};

const firstNoteVital = (p: Partial<Patient>, admittedAt: number, read: (v: VitalSigns) => number | null): number | null => {
  const notes = (p.progressNotes ?? [])
    .map((n) => ({ t: parseAnalyticsDate(n.date ?? n.timestamp)?.getTime() ?? null, v: n.vitals ? read(n.vitals) : null }))
    .filter((n): n is { t: number; v: number } => n.t !== null && n.v !== null && n.t >= admittedAt - HOUR && n.t - admittedAt <= 6 * HOUR)
    .sort((a, b) => a.t - b.t);
  return notes[0]?.v ?? null;
};

const firstLab = (labs: LabResult[] | undefined, test: LabResult['test'], admittedAt: number): number | null => {
  const hits = (labs ?? [])
    .filter((r) => r.test === test && r.value !== undefined)
    .map((r) => ({ t: Date.parse(r.takenAt), v: r.value! }))
    .filter((r) => Number.isFinite(r.t) && r.t >= admittedAt - HOUR && r.t - admittedAt <= 2 * HOUR)
    .sort((a, b) => a.t - b.t);
  return hits[0]?.v ?? null;
};

/**
 * First temperature, blood sugar and SpO₂ here: as entered, else the
 * admission vitals, else the first note within 6 hours (sugar: a lab result
 * within 2 hours of arrival).
 */
export const arrivalMeasures = (p: Partial<Patient>): { tempC?: Measure; glucoseMgDl?: Measure; spo2?: Measure } => {
  const out: { tempC?: Measure; glucoseMgDl?: Measure; spo2?: Measure } = {};
  const a = p.arrival;
  const admittedAt = getPatientAdmissionDate(p)?.getTime() ?? null;

  if (typeof a?.tempC === 'number') out.tempC = { value: a.tempC, from: 'entered' };
  else {
    const snap = celsius(p.vitalSigns?.temperature ?? p.vitalSigns?.temp);
    if (snap !== null) out.tempC = { value: snap, from: 'admission' };
    else if (admittedAt !== null) {
      const note = firstNoteVital(p, admittedAt, (v) => celsius(v.temperature));
      if (note !== null) out.tempC = { value: note, from: 'note' };
    }
  }

  if (typeof a?.spo2 === 'number') out.spo2 = { value: a.spo2, from: 'entered' };
  else {
    const snap = percent(p.vitalSigns?.spo2);
    if (snap !== null) out.spo2 = { value: snap, from: 'admission' };
    else if (admittedAt !== null) {
      const note = firstNoteVital(p, admittedAt, (v) => percent(v.spo2));
      if (note !== null) out.spo2 = { value: note, from: 'note' };
    }
  }

  if (typeof a?.glucoseMgDl === 'number') out.glucoseMgDl = { value: a.glucoseMgDl, from: 'entered' };
  else if (admittedAt !== null) {
    const lab = firstLab(p.labResults, 'glucose', admittedAt);
    if (lab !== null) out.glucoseMgDl = { value: lab, from: 'lab' };
  }
  return out;
};

/** The unit was told in advance: as entered, or the baby came through a NeoLink referral. */
export const informedBeforehand = (p: Partial<Patient>): boolean | undefined =>
  typeof p.arrival?.informedBeforehand === 'boolean' ? p.arrival.informedBeforehand
    : typeof p.metadata?.referralId === 'string' ? true : undefined;

// ─────────────────────────────────────────────────────────────────────────────
// The questions
// ─────────────────────────────────────────────────────────────────────────────

export type SectionId = 'home' | 'mother' | 'pregnancy' | 'birth' | 'journey' | 'unit';

export const SECTIONS: Array<{ id: SectionId; label: string; hint: string }> = [
  { id: 'home', label: 'Home', hint: 'Where the family lives, for the block-wise picture.' },
  { id: 'mother', label: 'Mother', hint: 'Ask the mother or check the MCP card.' },
  { id: 'pregnancy', label: 'Pregnancy care', hint: 'From the MCP card: visits, tablets, vaccines, Hb.' },
  { id: 'birth', label: 'Birth', hint: 'Who delivered the baby, and care in the first hour.' },
  { id: 'journey', label: 'Journey here', hint: 'How the baby reached this unit, and the condition on arrival.' },
  { id: 'unit', label: 'In the unit', hint: 'Care in this unit that the record does not show yet.' },
];

interface Question {
  id: string;
  section: SectionId;
  label: string;
  applies?: (p: Patient) => boolean;
  answered: (p: Patient) => boolean;
}

const has = (v: unknown) => v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v));
const text = (v?: string) => !!v && v.trim().length > 0;
const mh = (p: Patient): MaternalHistory => p.maternalHistory ?? {};
const firstBaby = (p: Patient) => mh(p).gravida === 1 || mh(p).para === 0;
const noAnc = (p: Patient) => mh(p).ancVisits === 0 || mh(p).ancReceived === false;
const caesarean = (p: Patient) => p.modeOfDelivery === ModeOfDelivery.Cesarean;

export const QUESTIONS: Question[] = [
  { id: 'district', section: 'home', label: 'Home district', answered: (p) => text(p.district) },
  { id: 'block', section: 'home', label: 'Block', answered: (p) => text(p.block) },
  { id: 'village', section: 'home', label: 'Village or ward', answered: (p) => text(p.village) },
  { id: 'travel', section: 'home', label: 'Time to the nearest SNCU', answered: (p) => has(p.travelToSncuMinutes) },

  { id: 'mother-age', section: 'mother', label: 'Mother’s age', answered: (p) => has(mh(p).maternalAge) },
  { id: 'schooling', section: 'mother', label: 'Schooling', answered: (p) => has(mh(p).education) },
  { id: 'bpl', section: 'mother', label: 'BPL card', answered: (p) => typeof mh(p).bplCard === 'boolean' },
  { id: 'height', section: 'mother', label: 'Height', answered: (p) => has(mh(p).heightCm) },
  { id: 'muac', section: 'mother', label: 'MUAC', answered: (p) => has(mh(p).muacCm) },
  { id: 'gravida', section: 'mother', label: 'Pregnancies', answered: (p) => has(mh(p).gravida) },
  { id: 'interval', section: 'mother', label: 'Gap since the last birth', applies: (p) => !firstBaby(p), answered: (p) => has(mh(p).birthIntervalMonths) },

  { id: 'anc', section: 'pregnancy', label: 'Antenatal visits', answered: (p) => has(mh(p).ancVisits) || mh(p).ancReceived === false },
  { id: 'first-anc', section: 'pregnancy', label: 'Week of the first visit', applies: (p) => !noAnc(p), answered: (p) => has(mh(p).firstAncWeek) },
  { id: 'ifa', section: 'pregnancy', label: 'IFA tablets', answered: (p) => has(mh(p).ifaTablets) },
  { id: 'calcium', section: 'pregnancy', label: 'Calcium', answered: (p) => typeof mh(p).calciumGiven === 'boolean' },
  { id: 'td', section: 'pregnancy', label: 'Td vaccine', answered: (p) => has(mh(p).tdDoses) },
  { id: 'hb', section: 'pregnancy', label: 'Hb in pregnancy', answered: (p) => (mh(p).hbReadings?.length ?? 0) > 0 },
  {
    id: 'anemia-treatment', section: 'pregnancy', label: 'Anaemia treatment',
    applies: (p) => (lowestMaternalHb(mh(p)) ?? 99) < 11,
    answered: (p) => Array.isArray(mh(p).anemiaTreatment),
  },
  {
    id: 'steroids', section: 'pregnancy', label: 'Antenatal steroids',
    applies: (p) => (gestationWeeks(p) ?? 99) < 34,
    answered: (p) => typeof mh(p).antenatalSteroidsGiven === 'boolean',
  },
  { id: 'hiv', section: 'pregnancy', label: 'HIV test', answered: (p) => has(mh(p).hiv) },
  { id: 'malaria', section: 'pregnancy', label: 'Malaria', answered: (p) => typeof mh(p).malaria === 'boolean' },

  { id: 'place', section: 'birth', label: 'Place of birth', applies: isOutborn, answered: (p) => has(p.placeOfDelivery) },
  { id: 'attendant', section: 'birth', label: 'Who delivered the baby', answered: (p) => has(p.birthCare?.attendant) },
  { id: 'labour', section: 'birth', label: 'Length of labour', applies: (p) => !caesarean(p), answered: (p) => has(p.birthCare?.labourHours) },
  { id: 'warm', section: 'birth', label: 'Kept warm', answered: (p) => typeof p.birthCare?.keptWarm === 'boolean' },
  { id: 'skin', section: 'birth', label: 'Skin-to-skin', answered: (p) => typeof p.birthCare?.skinToSkin === 'boolean' },
  { id: 'breastfed', section: 'birth', label: 'Breastfed in the first hour', answered: (p) => typeof p.birthCare?.breastfedWithin1h === 'boolean' },
  { id: 'vitamin-k', section: 'birth', label: 'Vitamin K', answered: (p) => typeof p.birthCare?.vitaminK === 'boolean' },

  { id: 'from-level', section: 'journey', label: 'Referring facility level', applies: (p) => isOutborn(p) && isFacilityReferral(p), answered: (p) => has(p.arrival?.fromLevel) },
  { id: 'from-block', section: 'journey', label: 'Referring facility block', applies: (p) => isOutborn(p) && isFacilityReferral(p), answered: (p) => text(p.arrival?.fromBlock) },
  { id: 'temp', section: 'journey', label: 'Temperature on arrival', applies: isOutborn, answered: (p) => !!arrivalMeasures(p).tempC },
  { id: 'sugar', section: 'journey', label: 'Blood sugar on arrival', applies: isOutborn, answered: (p) => !!arrivalMeasures(p).glucoseMgDl },
  { id: 'spo2', section: 'journey', label: 'SpO₂ on arrival', applies: isOutborn, answered: (p) => !!arrivalMeasures(p).spo2 },
  { id: 'decide', section: 'journey', label: 'Time to decide', applies: isOutborn, answered: (p) => has(p.arrival?.hoursToDecide) },
  { id: 'reach', section: 'journey', label: 'Time to reach here', applies: isOutborn, answered: (p) => has(p.arrival?.hoursToReach) },
  { id: 'treat', section: 'journey', label: 'Time to first treatment', applies: isOutborn, answered: (p) => has(p.arrival?.minutesToTreatment) },
  { id: 'transport', section: 'journey', label: 'Transport', applies: isOutborn, answered: (p) => has(p.arrival?.transport) || has(p.modeOfTransport) },
  { id: 'informed', section: 'journey', label: 'Told before arrival', applies: isOutborn, answered: (p) => informedBeforehand(p) !== undefined },
  { id: 'passed', section: 'journey', label: 'Passed a nearer unit', applies: isOutborn, answered: (p) => typeof p.arrival?.passedNearerUnit === 'boolean' },
  { id: 'transfer-care', section: 'journey', label: 'Care on the way', applies: isOutborn, answered: (p) => Array.isArray(p.arrival?.careOnTransfer) },

  { id: 'kmc', section: 'unit', label: 'Kangaroo mother care', applies: (p) => (birthWeightGrams(p) ?? 9999) < 2500, answered: (p) => typeof p.kmc?.given === 'boolean' },
];

export interface SectionProgress {
  id: SectionId;
  label: string;
  hint: string;
  asked: number;
  answered: number;
  /** Labels of the questions still open. */
  missing: string[];
}

export interface BackgroundProgress {
  sections: SectionProgress[];
  asked: number;
  answered: number;
}

/** What has been answered for this baby, by section (sections with no question left out). */
export const backgroundProgress = (p: Patient): BackgroundProgress => {
  const sections = SECTIONS.map((s): SectionProgress => {
    const asked = QUESTIONS.filter((q) => q.section === s.id && (q.applies?.(p) ?? true));
    const open = asked.filter((q) => !q.answered(p));
    return { ...s, asked: asked.length, answered: asked.length - open.length, missing: open.map((q) => q.label) };
  }).filter((s) => s.asked > 0);
  return {
    sections,
    asked: sections.reduce((n, s) => n + s.asked, 0),
    answered: sections.reduce((n, s) => n + s.answered, 0),
  };
};

/** True when the question with this id is asked for the baby. */
export const isAsked = (p: Patient, id: string): boolean => {
  const q = QUESTIONS.find((x) => x.id === id);
  return !!q && (q.applies?.(p) ?? true);
};
