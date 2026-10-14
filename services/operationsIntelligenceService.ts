import {
  BedCapacity,
  ObservationOutcome,
  ObservationPatient,
  Patient,
  ProgressNote,
  Unit,
  VitalSigns,
} from '../types';
import {
  getCanonicalOutcome,
  getPatientAdmissionDate,
  getPatientOutcomeDate,
  parseAnalyticsDate,
} from '../utils/analytics';

/**
 * Operations intelligence is deliberately deterministic. It identifies
 * patterns in the recorded data and gives the AI a small, auditable context.
 * It is not a validated PEWS/PRISM score and must not be presented as one.
 */

export type SurveillanceLevel = 'Urgent review' | 'Priority review' | 'Routine' | 'Data gap';
export type SignalSeverity = 'critical' | 'warning' | 'info';

export interface ParsedVitalSigns {
  temperature?: number;
  heartRate?: number;
  respiratoryRate?: number;
  spo2?: number;
  capillaryRefillSeconds?: number;
  systolicBp?: number;
  diastolicBp?: number;
  weight?: number;
}

export interface VitalReading {
  observedAt: string;
  vitals: ParsedVitalSigns;
  noteText: string;
}

export interface ClinicalSignal {
  id: string;
  severity: SignalSeverity;
  title: string;
  detail: string;
  observedAt?: string;
}

export interface PatientSurveillance {
  patientId: string;
  level: SurveillanceLevel;
  priorityScore: number;
  signals: ClinicalSignal[];
  latestReadingAt?: string;
  hoursSinceLastReading?: number;
  latestVitals?: ParsedVitalSigns;
  completeness: number;
}

export interface OccupancySnapshot {
  unit: Unit;
  occupied: number;
  capacity: number | null;
  occupancyRate: number | null;
  available: number | null;
  observationPatients: number;
}

export interface QualityIndicator {
  id: string;
  label: string;
  numerator: number;
  denominator: number;
  unknown: number;
  percentage: number | null;
  description: string;
}

export interface OperationsOverview {
  generatedAt: string;
  activePatients: number;
  admissions24h: number;
  admissions7d: number;
  admissions28d: number;
  deaths28d: number;
  completedOutcomes28d: number;
  caseFatalityRate28d: number | null;
  referrals28d: number;
  discharges28d: number;
  medianLengthOfStayDays: number | null;
  forecastAdmissionsNext24h: number | null;
  forecastBasisDays: number;
  peakAdmissionHour: number | null;
  admissionTrend: Array<{ label: string; date: string; admissions: number }>;
  occupancy: OccupancySnapshot[];
  surveillance: PatientSurveillance[];
  qualityIndicators: QualityIndicator[];
  dataQuality: {
    patientCount: number;
    activeWithoutRecentObservation: number;
    patientsMissingAdmissionDate: number;
    patientsMissingOutcome: number;
    activeWithNoProgressNotes: number;
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const match = value.replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const normalizeVitalKey = (key: string): string => key.toLowerCase().replace(/[\s_-]/g, '');

export const parseBloodPressure = (value: unknown): Pick<ParsedVitalSigns, 'systolicBp' | 'diastolicBp'> => {
  if (typeof value !== 'string') return {};
  const values = value.match(/\d+(?:\.\d+)?/g);
  if (!values || values.length < 2) return {};
  const systolicBp = Number(values[0]);
  const diastolicBp = Number(values[1]);
  return {
    systolicBp: Number.isFinite(systolicBp) ? systolicBp : undefined,
    diastolicBp: Number.isFinite(diastolicBp) ? diastolicBp : undefined,
  };
};

export const parseVitalSigns = (vitals?: VitalSigns | Record<string, unknown>): ParsedVitalSigns => {
  if (!vitals || typeof vitals !== 'object') return {};
  const values = Object.entries(vitals).reduce<Record<string, unknown>>((acc, [key, value]) => {
    acc[normalizeVitalKey(key)] = value;
    return acc;
  }, {});

  const bp = parseBloodPressure(values.bp || values.bloodpressure);
  const parsed: ParsedVitalSigns = {
    temperature: toNumber(values.temperature || values.temp),
    heartRate: toNumber(values.hr || values.heartrate || values.pulse),
    respiratoryRate: toNumber(values.rr || values.respiratoryrate),
    spo2: toNumber(values.spo2 || values.oxygensaturation || values.saturation),
    capillaryRefillSeconds: toNumber(values.crt || values.capillaryrefill || values.capillaryrefilltime),
    weight: toNumber(values.weight),
    ...bp,
  };

  return Object.fromEntries(
    Object.entries(parsed).filter(([, value]) => value !== undefined)
  ) as ParsedVitalSigns;
};

const noteText = (note: ProgressNote): string => {
  const examination = note.examination ? Object.values(note.examination).filter(Boolean).join(' ') : '';
  return [note.note, examination].filter(Boolean).join(' ').trim();
};

export const getVitalReadings = (patient: Patient): VitalReading[] => {
  return (patient.progressNotes || [])
    .map((note) => {
      const date = parseAnalyticsDate(note.date);
      if (!date) return null;
      const vitals = parseVitalSigns(note.vitals);
      return {
        observedAt: date.toISOString(),
        vitals,
        noteText: noteText(note),
      };
    })
    .filter((reading): reading is VitalReading => Boolean(reading))
    .sort((a, b) => a.observedAt.localeCompare(b.observedAt));
};

const hasNegatedTerm = (text: string, term: string): boolean => {
  const index = text.indexOf(term);
  if (index < 0) return false;
  const before = text.slice(Math.max(0, index - 32), index);
  return /\b(no|not|without|denies|negative for|ruled out|absent)\b/i.test(before);
};

const addSignal = (
  signals: ClinicalSignal[],
  signal: ClinicalSignal
): void => {
  if (!signals.some((existing) => existing.id === signal.id)) signals.push(signal);
};

const relativeChange = (current?: number, previous?: number): number | undefined => {
  if (current === undefined || previous === undefined || previous === 0) return undefined;
  return Math.abs(current - previous) / Math.abs(previous);
};

export const calculatePatientSurveillance = (
  patient: Patient,
  now: Date = new Date()
): PatientSurveillance => {
  const readings = getVitalReadings(patient);
  const latest = readings[readings.length - 1];
  const previous = readings[readings.length - 2];
  const signals: ClinicalSignal[] = [];

  if (!latest) {
    addSignal(signals, {
      id: 'no-observation',
      severity: 'warning',
      title: 'No structured observation recorded',
      detail: 'Enter current vital signs and a clinical assessment before relying on surveillance.',
    });
  }

  const latestDate = latest ? parseAnalyticsDate(latest.observedAt) : null;
  const hoursSinceLastReading = latestDate
    ? Math.max(0, (now.getTime() - latestDate.getTime()) / (60 * 60 * 1000))
    : undefined;

  if (hoursSinceLastReading !== undefined && hoursSinceLastReading > 24) {
    addSignal(signals, {
      id: 'stale-observation',
      severity: 'warning',
      title: 'Observation is overdue',
      detail: `The latest structured observation is ${Math.floor(hoursSinceLastReading)} hours old.`,
      observedAt: latest?.observedAt,
    });
  }

  const current = latest?.vitals;
  const prior = previous?.vitals;

  if (current?.spo2 !== undefined) {
    if (current.spo2 < 90) {
      addSignal(signals, {
        id: 'low-oxygen-saturation',
        severity: 'critical',
        title: 'Very low oxygen saturation recorded',
        detail: `Latest recorded SpO₂ is ${current.spo2}%. Verify the probe, oxygen context, and patient immediately.`,
        observedAt: latest?.observedAt,
      });
    } else if (current.spo2 < 94) {
      addSignal(signals, {
        id: 'borderline-oxygen-saturation',
        severity: 'warning',
        title: 'Low oxygen saturation recorded',
        detail: `Latest recorded SpO₂ is ${current.spo2}%. Review against the patient's prescribed target.`,
        observedAt: latest?.observedAt,
      });
    }
  }

  if (current?.capillaryRefillSeconds !== undefined && current.capillaryRefillSeconds >= 3) {
    addSignal(signals, {
      id: 'prolonged-capillary-refill',
      severity: current.capillaryRefillSeconds >= 5 ? 'critical' : 'warning',
      title: 'Prolonged capillary refill recorded',
      detail: `Latest recorded capillary refill is ${current.capillaryRefillSeconds} seconds. Recheck perfusion and the full clinical picture.`,
      observedAt: latest?.observedAt,
    });
  }

  if (current?.temperature !== undefined && (current.temperature < 35 || current.temperature > 39)) {
    addSignal(signals, {
      id: 'extreme-temperature',
      severity: 'warning',
      title: 'Extreme temperature recorded',
      detail: `Latest recorded temperature is ${current.temperature}. Verify measurement and assess the patient.`,
      observedAt: latest?.observedAt,
    });
  }

  const spo2Change = relativeChange(current?.spo2, prior?.spo2);
  if (current?.spo2 !== undefined && prior?.spo2 !== undefined && current.spo2 - prior.spo2 <= -5) {
    addSignal(signals, {
      id: 'falling-oxygen-saturation',
      severity: spo2Change !== undefined && spo2Change >= 0.1 ? 'critical' : 'warning',
      title: 'Oxygen saturation is falling',
      detail: `SpO₂ changed from ${prior.spo2}% to ${current.spo2}% between recorded observations.`,
      observedAt: latest?.observedAt,
    });
  }

  const rrChange = relativeChange(current?.respiratoryRate, prior?.respiratoryRate);
  if (rrChange !== undefined && rrChange >= 0.3) {
    addSignal(signals, {
      id: 'rising-respiratory-rate',
      severity: rrChange >= 0.5 ? 'critical' : 'warning',
      title: 'Respiratory rate is rising',
      detail: `Respiratory rate changed from ${prior?.respiratoryRate} to ${current?.respiratoryRate} per minute.`,
      observedAt: latest?.observedAt,
    });
  }

  const currentText = (latest?.noteText || '').toLowerCase();
  const concerningTerms = [
    ['clinical-deterioration-language', 'deteriorat', 'Deterioration language appears in the latest assessment.'],
    ['critical-respiratory-event', 'intubat', 'A recent note mentions intubation. Verify current respiratory support and escalation plan.'],
    ['critical-resuscitation-event', 'resuscitat', 'A recent note mentions resuscitation. Confirm current status and senior review.'],
    ['critical-circulatory-event', 'shock', 'A recent note mentions shock. Confirm perfusion, access, and the escalation plan.'],
    ['critical-neurologic-event', 'seizure', 'A recent note mentions seizure activity. Confirm current neurologic status and plan.'],
    ['critical-apnea-event', 'apnea', 'A recent note mentions apnea. Confirm current respiratory monitoring and support.'],
  ] as const;

  for (const [id, term, detail] of concerningTerms) {
    if (currentText.includes(term) && !hasNegatedTerm(currentText, term)) {
      addSignal(signals, {
        id,
        severity: id === 'clinical-deterioration-language' ? 'warning' : 'critical',
        title: 'Recent high-concern event documented',
        detail,
        observedAt: latest?.observedAt,
      });
    }
  }

  const completeness = latest
    ? Math.round((['temperature', 'heartRate', 'respiratoryRate', 'spo2', 'capillaryRefillSeconds']
      .filter((key) => current?.[key as keyof ParsedVitalSigns] !== undefined).length / 5) * 100)
    : 0;

  const criticalCount = signals.filter((signal) => signal.severity === 'critical').length;
  const warningCount = signals.filter((signal) => signal.severity === 'warning').length;
  const priorityScore = criticalCount * 10 + warningCount * 4 + (completeness < 40 ? 2 : 0);
  const level: SurveillanceLevel = criticalCount > 0
    ? 'Urgent review'
    : warningCount > 0
      ? 'Priority review'
      : !latest || (hoursSinceLastReading !== undefined && hoursSinceLastReading > 24)
        ? 'Data gap'
        : 'Routine';

  return {
    patientId: patient.id,
    level,
    priorityScore,
    signals,
    latestReadingAt: latest?.observedAt,
    hoursSinceLastReading,
    latestVitals: latest?.vitals,
    completeness,
  };
};

const isWithinDays = (date: Date | null, now: Date, days: number): boolean => {
  if (!date) return false;
  return date.getTime() >= now.getTime() - days * DAY_MS && date.getTime() <= now.getTime();
};

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round(((sorted[middle - 1] + sorted[middle]) / 2) * 10) / 10
    : Math.round(sorted[middle] * 10) / 10;
};

const unitCapacity = (unit: Unit, capacity?: BedCapacity): number | null => {
  if (!capacity) return null;
  if (unit === Unit.NICU) {
    const split = (capacity.NICU_INBORN || 0) + (capacity.NICU_OUTBORN || 0);
    return split > 0 ? split : (capacity.NICU || null);
  }
  const capacityKey: Partial<Record<Unit, keyof BedCapacity>> = {
    [Unit.PICU]: 'PICU',
    [Unit.SNCU]: 'SNCU',
    [Unit.HDU]: 'HDU',
    [Unit.GENERAL_WARD]: 'GENERAL_WARD',
  };
  const key = capacityKey[unit];
  const value = key ? capacity[key] : undefined;
  return typeof value === 'number' && value > 0 ? value : null;
};

const unitObservationCount = (observations: ObservationPatient[], unit: Unit): number => observations.filter(
  (observation) => observation.unit === unit && observation.outcome === ObservationOutcome.InObservation
).length;

const hasMedicationMatching = (patient: Patient, terms: string[]): boolean => {
  const medicationText = (patient.medications || []).map((medication) => medication.name || '').join(' ').toLowerCase();
  const noteTextValue = (patient.progressNotes || []).map(noteText).join(' ').toLowerCase();
  return terms.some((term) => `${medicationText} ${noteTextValue}`.includes(term));
};

const buildQualityIndicators = (patients: Patient[]): QualityIndicator[] => {
  const neonatal = patients.filter((patient) => patient.unit === Unit.NICU || patient.unit === Unit.SNCU);
  const pretermEligible = neonatal.filter((patient) => (patient.gestationalAgeWeeks || 99) < 34);
  const pretermKnown = pretermEligible.filter((patient) => patient.maternalHistory?.antenatalSteroidsGiven !== undefined);
  const steroidsGiven = pretermKnown.filter((patient) => patient.maternalHistory?.antenatalSteroidsGiven === true).length;

  const antibioticKnown = neonatal.filter((patient) => (patient.medications || []).length > 0 || (patient.progressNotes || []).length > 0);
  const antibioticsDocumented = antibioticKnown.filter((patient) => hasMedicationMatching(patient, ['antibiotic', 'ampicillin', 'gentamicin', 'penicillin', 'cefotaxime', 'meropenem'])).length;

  const cpapKnown = neonatal.filter((patient) => (patient.progressNotes || []).length > 0);
  const cpapDocumented = cpapKnown.filter((patient) => hasMedicationMatching(patient, ['cpap', 'bubble cpap', 'ncpap'])).length;

  const sepsisAfter48h = neonatal.filter((patient) => {
    const admission = getPatientAdmissionDate(patient);
    if (!admission) return false;
    return (patient.progressNotes || []).some((note) => {
      const date = parseAnalyticsDate(note.date);
      const text = noteText(note).toLowerCase();
      return Boolean(date && date.getTime() - admission.getTime() > 48 * 60 * 60 * 1000 && text.includes('sepsis'));
    });
  }).length;

  const make = (id: string, label: string, numerator: number, denominator: number, unknown: number, description: string): QualityIndicator => ({
    id,
    label,
    numerator,
    denominator,
    unknown,
    percentage: denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null,
    description,
  });

  return [
    make('antenatal-steroids', 'Antenatal steroid documentation', steroidsGiven, pretermKnown.length, pretermEligible.length - pretermKnown.length, 'Preterm neonates under 34 weeks with documented antenatal steroid exposure.'),
    make('antibiotic-documentation', 'Antibiotic documentation', antibioticsDocumented, antibioticKnown.length, neonatal.length - antibioticKnown.length, 'Neonatal records with a medication or note documenting antibiotic treatment.'),
    make('cpap-documentation', 'CPAP documentation', cpapDocumented, cpapKnown.length, neonatal.length - cpapKnown.length, 'Neonatal records with CPAP mentioned in medication or progress-note data.'),
    make('late-sepsis-signal', 'Sepsis documented after 48 hours', sepsisAfter48h, neonatal.length, 0, 'Count of neonatal records mentioning sepsis more than 48 hours after admission; this is a surveillance signal, not a diagnosis.'),
  ];
};

export const calculateOperationsOverview = (
  patients: Patient[],
  bedCapacity?: BedCapacity,
  observations: ObservationPatient[] = [],
  now: Date = new Date()
): OperationsOverview => {
  const activePatients = patients.filter((patient) => getCanonicalOutcome(patient) === 'In Progress');
  const admissions24h = patients.filter((patient) => isWithinDays(getPatientAdmissionDate(patient), now, 1)).length;
  const admissions7d = patients.filter((patient) => isWithinDays(getPatientAdmissionDate(patient), now, 7)).length;
  const recentAdmissions = patients.filter((patient) => isWithinDays(getPatientAdmissionDate(patient), now, 28));
  const recentDeaths = patients.filter((patient) => getCanonicalOutcome(patient) === 'Deceased' && isWithinDays(getPatientOutcomeDate(patient), now, 28));
  const recentDischarges = patients.filter((patient) => getCanonicalOutcome(patient) === 'Discharged' && isWithinDays(getPatientOutcomeDate(patient), now, 28));
  const recentReferrals = patients.filter((patient) => getCanonicalOutcome(patient) === 'Referred' && isWithinDays(getPatientOutcomeDate(patient), now, 28));
  const completedOutcomes28d = recentDeaths.length + recentDischarges.length + recentReferrals.length;

  const lengthOfStay = patients
    .filter((patient) => getCanonicalOutcome(patient) !== 'In Progress')
    .map((patient) => {
      const admission = getPatientAdmissionDate(patient);
      const outcome = getPatientOutcomeDate(patient);
      return admission && outcome ? Math.max(0, (outcome.getTime() - admission.getTime()) / DAY_MS) : null;
    })
    .filter((value): value is number => value !== null);

  const admissionTrend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * DAY_MS);
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const end = new Date(start.getTime() + DAY_MS);
    const admissions = patients.filter((patient) => {
      const admission = getPatientAdmissionDate(patient);
      return Boolean(admission && admission >= start && admission < end);
    }).length;
    return {
      label: start.toLocaleDateString(undefined, { weekday: 'short' }),
      date: start.toISOString().slice(0, 10),
      admissions,
    };
  });

  const hourCounts = new Array<number>(24).fill(0);
  recentAdmissions.forEach((patient) => {
    const admission = getPatientAdmissionDate(patient);
    if (admission) hourCounts[admission.getHours()] += 1;
  });
  const peakAdmissionHour = recentAdmissions.length > 0
    ? hourCounts.indexOf(Math.max(...hourCounts))
    : null;

  const units = [Unit.NICU, Unit.PICU, Unit.SNCU, Unit.HDU, Unit.GENERAL_WARD];
  const occupancy = units
    .filter((unit) => patients.some((patient) => patient.unit === unit) || unitCapacity(unit, bedCapacity) !== null)
    .map((unit) => {
      const occupied = activePatients.filter((patient) => patient.unit === unit).length + unitObservationCount(observations, unit);
      const capacity = unitCapacity(unit, bedCapacity);
      return {
        unit,
        occupied,
        capacity,
        occupancyRate: capacity ? Math.round((occupied / capacity) * 1000) / 10 : null,
        available: capacity ? Math.max(0, capacity - occupied) : null,
        observationPatients: unitObservationCount(observations, unit),
      };
    });

  const surveillance = activePatients
    .map((patient) => calculatePatientSurveillance(patient, now))
    .sort((a, b) => b.priorityScore - a.priorityScore);

  const dataQuality = {
    patientCount: patients.length,
    activeWithoutRecentObservation: surveillance.filter((item) => item.level === 'Data gap' || (item.hoursSinceLastReading || 0) > 12).length,
    patientsMissingAdmissionDate: patients.filter((patient) => !getPatientAdmissionDate(patient)).length,
    patientsMissingOutcome: patients.filter((patient) => !patient.outcome).length,
    activeWithNoProgressNotes: activePatients.filter((patient) => !(patient.progressNotes || []).length).length,
  };

  return {
    generatedAt: now.toISOString(),
    activePatients: activePatients.length,
    admissions24h,
    admissions7d,
    admissions28d: recentAdmissions.length,
    deaths28d: recentDeaths.length,
    completedOutcomes28d,
    caseFatalityRate28d: recentAdmissions.length > 0 ? Math.round((recentDeaths.length / recentAdmissions.length) * 1000) / 10 : null,
    referrals28d: recentReferrals.length,
    discharges28d: recentDischarges.length,
    medianLengthOfStayDays: median(lengthOfStay),
    forecastAdmissionsNext24h: recentAdmissions.length > 0 ? Math.round((recentAdmissions.length / 28) * 10) / 10 : null,
    forecastBasisDays: recentAdmissions.length > 0 ? 28 : 0,
    peakAdmissionHour,
    admissionTrend,
    occupancy,
    surveillance,
    qualityIndicators: buildQualityIndicators(patients),
    dataQuality,
  };
};
