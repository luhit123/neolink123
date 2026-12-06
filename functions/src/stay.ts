/**
 * The `stay` field of a patient record: a small summary the app can query on,
 * so a screen can ask for "babies in care, plus those whose stay ended since X"
 * instead of downloading every record the hospital has ever kept.
 *
 *   stay.active  true while the baby is In Progress or in Step Down
 *   stay.endKey  ISO time (UTC) on or after every date the app uses to place the
 *                stay in a period; STAY_OPEN_END while the stay has no end yet
 *
 * A screen showing the period [start, end] loads
 *   institutionId == X && stay.endKey >= isoKey(start - STAY_QUERY_SLACK_MS)
 * and then applies its usual exact filters. The key only has to be late enough
 * never to leave out a record the old full-list code would have shown.
 *
 * The same file is used by the app (to set the field straight away, offline too)
 * and by the Cloud Function `syncPatientStay` (the authority, which corrects any
 * record whose field is missing or wrong). Keep it free of imports.
 *
 * The outcome rules copy utils/analytics.ts (getCanonicalOutcome and
 * getPatientOutcomeDate). services/__tests__/patientStay.test.ts checks the two
 * agree; change both together.
 */

export const STAY_VERSION = 1;
/** endKey of a stay that has not ended (sorts after every real date). */
export const STAY_OPEN_END = '9999-12-31T23:59:59.999Z';
const STAY_MIN_KEY = '0000-01-01T00:00:00.000Z';
/**
 * Margin for queries. Dates saved without a time zone ("2026-12-06T10:30") are
 * read as UTC here but as local time on the phone, up to 14 hours apart, and
 * date-only values are compared by calendar day in some reports.
 */
export const STAY_QUERY_SLACK_MS = 2 * 24 * 60 * 60 * 1000;

export interface PatientStay {
  v: number;
  active: boolean;
  endKey: string;
}

type AnyRecord = Record<string, any>;
type Outcome = 'In Progress' | 'Discharged' | 'Referred' | 'Deceased' | 'Step Down';

// ------------------------------------------------------------------ dates

// Date and time with no zone: read as UTC so every device and the server agree.
const NAIVE_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)$/;

const validDate = (d: unknown): Date | null => (d instanceof Date && !Number.isNaN(d.getTime()) ? d : null);

/**
 * A date read the way the app's analytics read it (utils/analytics.ts
 * parseAnalyticsDate), except that a date-time with no zone is read as UTC.
 */
export const parseStayDate = (value: unknown): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return validDate(value);
  if (typeof value === 'object' && typeof (value as any).toDate === 'function') return validDate((value as any).toDate());
  if (typeof value === 'string') {
    const naive = NAIVE_DATE_TIME.exec(value.trim());
    return validDate(naive ? new Date(`${naive[1]}T${naive[2]}Z`) : new Date(value));
  }
  return validDate(new Date(value as any));
};

// The Dashboard reads records through convertPatientDates (components/Dashboard.tsx),
// which turns these fields into ISO text; other screens read records as stored.
const toIsoLikeDashboard = (value: any): string | undefined => {
  if (!value) return undefined;
  try {
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    if (typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  } catch {
    return undefined;
  }
  return undefined;
};

const dashboardView = (p: AnyRecord): AnyRecord => ({
  ...p,
  admissionDate: toIsoLikeDashboard(p.admissionDate) || p.admissionDate,
  admissionDateTime: toIsoLikeDashboard(p.admissionDateTime) || p.admissionDateTime,
  releaseDate: toIsoLikeDashboard(p.releaseDate),
  dischargeDateTime: toIsoLikeDashboard(p.dischargeDateTime),
  dateOfBirth: toIsoLikeDashboard(p.dateOfBirth),
  stepDownDate: toIsoLikeDashboard(p.stepDownDate),
  finalDischargeDate: toIsoLikeDashboard(p.finalDischargeDate),
  createdAt: toIsoLikeDashboard(p.createdAt),
  lastEditedAt: toIsoLikeDashboard(p.lastEditedAt),
});

/** The query key for a time: fixed-width ISO so text order is time order. */
export const stayKeyFor = (time: Date | number): string => {
  const ms = typeof time === 'number' ? time : time.getTime();
  if (!Number.isFinite(ms)) return STAY_OPEN_END;
  const d = new Date(ms);
  if (d.getUTCFullYear() > 9999) return STAY_OPEN_END;
  if (d.getUTCFullYear() < 0) return STAY_MIN_KEY;
  return d.toISOString();
};

/** The lowest endKey a screen showing records from `start` onwards must load. */
export const stayQueryStartKey = (start: Date | number): string =>
  stayKeyFor((typeof start === 'number' ? start : start.getTime()) - STAY_QUERY_SLACK_MS);

// ------------------------------------------------------------------ outcome (copy of utils/analytics.ts)

const OUTCOME_MAP: Record<string, Outcome> = {
  'in progress': 'In Progress', inprogress: 'In Progress', admitted: 'In Progress', active: 'In Progress', ongoing: 'In Progress',
  discharged: 'Discharged', discharge: 'Discharged', 'normal discharge': 'Discharged', lama: 'Discharged', dama: 'Discharged', dor: 'Discharged',
  referred: 'Referred', referral: 'Referred', transferred: 'Referred', transfer: 'Referred',
  deceased: 'Deceased', death: 'Deceased', dead: 'Deceased', expired: 'Deceased',
  'step down': 'Step Down', stepdown: 'Step Down', 'step-down': 'Step Down', step_down: 'Step Down',
};

const normalizeText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';

export const stayOutcome = (p: AnyRecord): Outcome => {
  const raw = normalizeText(p.outcome);
  const compact = raw.replace(/[\s_-]/g, '');
  const mapped = raw && OUTCOME_MAP[raw] ? OUTCOME_MAP[raw] : compact && OUTCOME_MAP[compact] ? OUTCOME_MAP[compact] : null;
  const inferred: Outcome | null = (() => {
    if (mapped) return mapped;
    if (raw.includes('deceas') || raw.includes('death') || raw.includes('died') || raw.includes('expire') || raw.includes('succumb')) return 'Deceased';
    if (raw.includes('step') && raw.includes('down')) return 'Step Down';
    if (raw.includes('refer') || raw.includes('transfer')) return 'Referred';
    if (raw.includes('discharg') || raw.includes('lama') || raw.includes('dama') || raw.includes('dor')) return 'Discharged';
    if (raw.includes('progress') || raw.includes('active') || raw.includes('admit') || raw.includes('ongoing')) return 'In Progress';
    return null;
  })();

  const stepDownDate = parseStayDate(p.stepDownDate);
  const releaseDate = parseStayDate(p.releaseDate);
  const dischargeDate = parseStayDate(p.finalDischargeDate || p.dischargeDateTime);
  const hasDeathEvidence = !!(p.dateOfDeath || p.savedDeathCertificate || p.diagnosisAtDeath || p.aiInterpretedDeathDiagnosis);
  const hasReferralEvidence = !!(p.referredTo || p.referralReason);
  const hasDischargeEvidence = !!(p.finalDischargeDate || p.dischargeDateTime || p.savedDischargeSummary || p.dischargeSavedAt);
  const hasStepDownEvidence = !!(p.isStepDown || (p.stepDownDate && !p.readmissionFromStepDown));
  const hasPostStepDownDischargeEvidence = !!(
    stepDownDate && ((dischargeDate && dischargeDate >= stepDownDate) || (releaseDate && releaseDate >= stepDownDate))
  );

  if (inferred === 'Deceased' || hasDeathEvidence) return 'Deceased';
  if (p.readmissionFromStepDown) return inferred === 'Discharged' || hasDischargeEvidence ? 'Discharged' : 'In Progress';
  if (inferred === 'Step Down' || (!inferred && hasStepDownEvidence)) {
    return hasDischargeEvidence || hasPostStepDownDischargeEvidence ? 'Discharged' : 'Step Down';
  }
  if (inferred === 'Discharged') return 'Discharged';
  if (inferred === 'Referred') return 'Referred';
  if (inferred === 'In Progress') return 'In Progress';
  if (hasDischargeEvidence) return 'Discharged';
  if (hasReferralEvidence) return 'Referred';
  return 'In Progress';
};

/** The date the app's dashboard uses as the end of a finished stay (null keeps the stay open). */
const outcomeDate = (p: AnyRecord, outcome: Outcome): Date | null => {
  if (outcome === 'Deceased') {
    return parseStayDate(p.dateOfDeath || p.savedDeathCertificate?.dateOfDeath || p.releaseDate || p.dischargeDateTime || p.finalDischargeDate);
  }
  if (outcome === 'Discharged') return parseStayDate(p.finalDischargeDate || p.dischargeDateTime || p.releaseDate);
  if (outcome === 'Referred') return parseStayDate(p.releaseDate || p.dischargeDateTime);
  return null;
};

// Every date any screen uses to place a stay in a period (admission, death,
// discharge, referral, step down). The key is the latest of them.
const placingDates = (p: AnyRecord): unknown[] => [
  p.admissionDateTime, p.admissionDate, p.dateOfDeath, p.savedDeathCertificate?.dateOfDeath,
  p.releaseDate, p.dischargeDateTime, p.finalDischargeDate, p.stepDownDate,
];

// ------------------------------------------------------------------ the field

const isOpen = (outcome: Outcome) => outcome === 'In Progress' || outcome === 'Step Down';

export const computeStay = (record: AnyRecord): PatientStay => {
  // Work out the stay as the Dashboard sees the record and as the other
  // screens see it; it counts as finished only if both agree it finished.
  const views = [dashboardView(record), record];
  const outcomes = views.map(stayOutcome);
  const active = outcomes.some(isOpen);
  const finishedInBoth = outcomes.every((o, i) => !isOpen(o) && !!outcomeDate(views[i], o));
  if (!finishedInBoth) {
    // Still in care, or finished without a usable date: the dashboard counts
    // such a stay in every period, so it must always be loaded.
    return { v: STAY_VERSION, active, endKey: STAY_OPEN_END };
  }
  let latest = -Infinity;
  for (const view of views) {
    for (const value of placingDates(view)) {
      const d = parseStayDate(value);
      if (d && d.getTime() > latest) latest = d.getTime();
    }
  }
  return { v: STAY_VERSION, active, endKey: stayKeyFor(latest) };
};

export const sameStay = (stored: unknown, next: PatientStay): boolean => {
  if (!stored || typeof stored !== 'object') return false;
  const s = stored as AnyRecord;
  return s.v === next.v && s.active === next.active && s.endKey === next.endKey && Object.keys(s).length === 3;
};
