/**
 * AI risk on the ward: the AI Analysis risk model (penalised logistic
 * regression on recorded risk factors, trained on the unit's own finished
 * stays) applied to every baby still in the unit, and to a new admission
 * while its form is being filled in.
 *
 * Runs entirely on the device: no patient data is sent anywhere. Scores are
 * shown only when the model passes its own accuracy check on babies it did
 * not learn from (riskModel MIN_AUC), and always as a guide, not a diagnosis.
 */
import type { Patient } from '../../types';
import { patientToCase } from '../aiAnalysis/neolinkAdapter';
import { makeContext } from '../aiAnalysis/riskAnalysis';
import { RiskBand, RiskModel, scoreCase } from '../aiAnalysis/riskModel';
import { OUTCOME_BY_ID, RISK_FACTOR_BY_ID } from '../aiAnalysis/riskFactors';
import type { FactorContext } from '../aiAnalysis/riskFactors';
import { unitWatchlist } from '../aiAnalysis/watchlist';
import type { AnalysisCase } from '../aiAnalysis/types';

export interface RiskReason {
  id: string;
  label: string;
  /** What to do about it, from the factor library. */
  action: string;
}

export interface PatientRisk {
  band: RiskBand;
  /** Predicted chance of dying in the unit, 0–1. */
  risk: number;
  /** How many times the unit's usual risk. */
  timesUsual: number;
  reasons: RiskReason[];
  /** Factors the model could not check for this baby (not recorded). */
  unknownFactors: number;
}

export interface WardRisk {
  usable: boolean;
  reason?: string;
  auc: number | null;
  trainedOn: number;
  /** Deaths in the unit among the stays the model learned from. */
  baseRisk: number;
  byPatientId: Record<string, PatientRisk>;
  model: RiskModel | null;
  ctx: FactorContext;
}

const PREFIX = 'neolink-';

const toPatientRisk = (model: RiskModel, s: ReturnType<typeof scoreCase>): PatientRisk => ({
  band: s.band,
  risk: s.risk,
  timesUsual: model.baseRisk > 0 ? s.risk / model.baseRisk : 1,
  reasons: s.reasons.map((r) => ({ id: r.factor.id, label: r.factor.label, action: r.factor.action })),
  unknownFactors: s.unknownFactors,
});

export const EMPTY_WARD_RISK: WardRisk = {
  usable: false, reason: 'Not calculated yet.', auc: null, trainedOn: 0, baseRisk: 0, byPatientId: {}, model: null, ctx: makeContext([]),
};

export const buildWardRisk = (patients: Patient[]): WardRisk => {
  const cases = patients.map(patientToCase).filter((c): c is AnalysisCase => !!c);
  const ctx = makeContext([]);
  const { model, scores } = unitWatchlist(cases, ctx);
  const byPatientId: Record<string, PatientRisk> = {};
  if (model.usable) {
    scores.forEach((s) => {
      const id = s.case.id.startsWith(PREFIX) ? s.case.id.slice(PREFIX.length) : s.case.id;
      byPatientId[id] = toPatientRisk(model, s);
    });
  }
  return {
    usable: model.usable, reason: model.reason, auc: model.auc, trainedOn: model.trainedOn, baseRisk: model.baseRisk,
    byPatientId, model, ctx,
  };
};

/** Babies still in the unit (the ones the watchlist scores). */
const inUnitNow = (cases: AnalysisCase[]) => cases.filter((c) => c.unitStay && !c.unitStay.outcome && c.outcome !== 'stillbirth');

/**
 * Ward risk from a model trained earlier: scores the babies in the unit now.
 * Gives the same scores as buildWardRisk when the model came from it.
 */
export const wardRiskFromModel = (model: RiskModel, patients: Patient[]): WardRisk => {
  const ctx = makeContext([]);
  const byPatientId: Record<string, PatientRisk> = {};
  if (model.usable) {
    const cases = patients.map(patientToCase).filter((c): c is AnalysisCase => !!c);
    inUnitNow(cases).forEach((c) => {
      const id = c.id.startsWith(PREFIX) ? c.id.slice(PREFIX.length) : c.id;
      byPatientId[id] = toPatientRisk(model, scoreCase(model, c, ctx));
    });
  }
  return {
    usable: model.usable, reason: model.reason, auc: model.auc, trainedOn: model.trainedOn, baseRisk: model.baseRisk,
    byPatientId, model, ctx,
  };
};

/** A trained model as plain data (factors and outcome by id), to keep on the device. */
export interface StoredRiskModel {
  v: 1;
  outcomeId: string;
  featureIds: string[];
  intercept: number;
  coef: number[];
  means: number[];
  trainedOn: number;
  events: number;
  auc: number | null;
  calibration: RiskModel['calibration'];
  baseRisk: number;
  usable: boolean;
  reason?: string;
}

export const storeRiskModel = (m: RiskModel): StoredRiskModel => ({
  v: 1,
  outcomeId: m.outcome.id,
  featureIds: m.features.map((f) => f.id),
  intercept: m.intercept,
  coef: m.coef,
  means: m.means,
  trainedOn: m.trainedOn,
  events: m.events,
  auc: m.auc,
  calibration: m.calibration,
  baseRisk: m.baseRisk,
  usable: m.usable,
  ...(m.reason ? { reason: m.reason } : {}),
});

/** The model back from plain data; null if the factor library has changed since. */
export const restoreRiskModel = (s: StoredRiskModel | null | undefined): RiskModel | null => {
  if (!s || s.v !== 1 || !Array.isArray(s.featureIds) || !Array.isArray(s.coef) || !Array.isArray(s.means)) return null;
  const outcome = OUTCOME_BY_ID[s.outcomeId];
  const features = s.featureIds.map((id) => RISK_FACTOR_BY_ID[id]);
  if (!outcome || features.some((f) => !f) || s.coef.length !== features.length || s.means.length !== features.length) return null;
  return {
    outcome, features, intercept: s.intercept, coef: s.coef, means: s.means, trainedOn: s.trainedOn, events: s.events,
    auc: s.auc, calibration: s.calibration ?? [], baseRisk: s.baseRisk, usable: s.usable, ...(s.reason ? { reason: s.reason } : {}),
  };
};

/** Score a baby that is not saved yet (the admission form). */
export const scoreDraftPatient = (ward: WardRisk, patient: Partial<Patient>): PatientRisk | null => {
  if (!ward.usable || !ward.model) return null;
  const draft = {
    ...patient,
    id: patient.id || 'draft',
    isDraft: false,
    outcome: 'In Progress',
    admissionDate: patient.admissionDate || new Date().toISOString(),
  } as Patient;
  const c = patientToCase(draft);
  if (!c) return null;
  return toPatientRisk(ward.model, scoreCase(ward.model, c, ward.ctx));
};

/** Score any saved baby, alive or not (used for the death review). */
export const scorePatient = (ward: WardRisk, patient: Patient): PatientRisk | null => {
  if (!ward.usable || !ward.model) return null;
  const c = patientToCase({ ...patient, isDraft: false } as Patient);
  return c ? toPatientRisk(ward.model, scoreCase(ward.model, c, ward.ctx)) : null;
};

export const BAND_LABEL: Record<RiskBand, string> = {
  high: 'High risk',
  medium: 'Raised risk',
  low: 'Usual risk',
};
