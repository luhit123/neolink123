/**
 * One trained ward-risk model shared by the patient list, the patient page and
 * the admission form. The Dashboard (which already loads every patient of the
 * institution) trains it in the background; everything else just reads it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Patient } from '../../types';
import { buildWardRisk, EMPTY_WARD_RISK, WardRisk } from '../../services/insights/wardRisk';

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

/**
 * Retrain when the patient list changes, after a short pause so a burst of
 * live updates trains once, and off the first paint.
 */
export const useTrainWardRisk = (patients: Patient[], institutionId?: string | null) => {
  useEffect(() => {
    if (!institutionId || !patients.length) return;
    const timer = window.setTimeout(() => {
      try {
        setWardRisk(buildWardRisk(patients), institutionId);
      } catch (err) {
        console.warn('Ward risk model could not be trained', err);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [patients, institutionId]);
};
