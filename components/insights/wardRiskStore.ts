/**
 * One trained ward-risk model shared by the patient list, the patient page and
 * the admission form. The Dashboard trains it in the background; everything
 * else just reads it.
 *
 * Training needs the unit's finished stays (its whole history). When the
 * Dashboard holds only the babies in care, it scores them with the model saved
 * on this device and asks for the history at most once a day to retrain.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Patient } from '../../types';
import {
  buildWardRisk, EMPTY_WARD_RISK, restoreRiskModel, storeRiskModel, wardRiskFromModel,
} from '../../services/insights/wardRisk';
import type { StoredRiskModel, WardRisk } from '../../services/insights/wardRisk';

let current: WardRisk = EMPTY_WARD_RISK;
let currentInstitution: string | null = null;
const listeners = new Set<() => void>();

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export const setWardRisk = (next: WardRisk, institutionId: string | null) => {
  current = next;
  currentInstitution = institutionId;
  listeners.forEach((fn) => fn());
};

/** The latest ward-risk model, or an empty one if none has been trained. */
export const useWardRisk = (institutionId?: string | null): WardRisk => {
  const value = useSyncExternalStore(subscribe, () => current, () => current);
  // Never show one hospital's model in another hospital's records.
  if (institutionId && currentInstitution && institutionId !== currentInstitution) return EMPTY_WARD_RISK;
  return value;
};

/** How long a model trained on this device is reused before it is retrained. */
export const WARD_MODEL_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const modelKey = (institutionId: string) => `neolink.wardRiskModel.${institutionId}`;

interface SavedModel { savedAt: number; model: StoredRiskModel }

const readSavedModel = (institutionId: string) => {
  try {
    const raw = window.localStorage.getItem(modelKey(institutionId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedModel;
    const model = restoreRiskModel(saved?.model);
    return model && typeof saved.savedAt === 'number' ? { model, savedAt: saved.savedAt } : null;
  } catch {
    return null;
  }
};

const saveModel = (institutionId: string, ward: WardRisk) => {
  if (!ward.model) return;
  try {
    const saved: SavedModel = { savedAt: Date.now(), model: storeRiskModel(ward.model) };
    window.localStorage.setItem(modelKey(institutionId), JSON.stringify(saved));
  } catch { /* storage full or private mode: retrain next time */ }
};

/**
 * Keep the ward-risk model current, after a short pause so a burst of live
 * updates is handled once, and off the first paint.
 *
 * `complete` says whether `patients` holds the hospital's whole history. When
 * it does not, the saved model scores the babies in care, and `onNeedHistory`
 * is called when there is no saved model or it is more than a day old.
 */
export const useTrainWardRisk = (
  patients: Patient[],
  institutionId?: string | null,
  { complete = true, onNeedHistory }: { complete?: boolean; onNeedHistory?: () => void } = {},
) => {
  const needHistory = useRef(onNeedHistory);
  needHistory.current = onNeedHistory;

  useEffect(() => {
    if (!institutionId || !patients.length) return;
    const timer = window.setTimeout(() => {
      try {
        if (complete) {
          const ward = buildWardRisk(patients);
          setWardRisk(ward, institutionId);
          saveModel(institutionId, ward);
          return;
        }
        const saved = readSavedModel(institutionId);
        if (saved) setWardRisk(wardRiskFromModel(saved.model, patients), institutionId);
        if (!saved || Date.now() - saved.savedAt > WARD_MODEL_MAX_AGE_MS) needHistory.current?.();
      } catch (err) {
        console.warn('Ward risk model could not be trained', err);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [patients, institutionId, complete]);
};
