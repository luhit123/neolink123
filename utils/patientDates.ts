/**
 * How the hospital Dashboard reads a patient record: Firestore Timestamps in
 * the main date fields become ISO text, so forms and filters see one format.
 * functions/src/stay.ts copies this (dashboardView); change both together.
 */
import type { Patient } from '../types';

// Helper to convert Firestore Timestamp to ISO string
export const timestampToISO = (value: any): string | undefined => {
  if (!value) return undefined;
  // Firestore Timestamp object
  if (value && typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  // Already a string
  if (typeof value === 'string') {
    return value;
  }
  // JavaScript Date object
  if (value instanceof Date) {
    return value.toISOString();
  }
  // Firestore Timestamp-like object with seconds/nanoseconds
  if (value && typeof value.seconds === 'number') {
    return new Date(value.seconds * 1000).toISOString();
  }
  return undefined;
};

// Convert all date fields in a patient document from Firestore Timestamps to ISO strings
export const convertPatientDates = (data: any): any => {
  return {
    ...data,
    admissionDate: timestampToISO(data.admissionDate) || data.admissionDate,
    admissionDateTime: timestampToISO(data.admissionDateTime) || data.admissionDateTime,
    releaseDate: timestampToISO(data.releaseDate),
    dischargeDateTime: timestampToISO(data.dischargeDateTime),
    dateOfBirth: timestampToISO(data.dateOfBirth),
    stepDownDate: timestampToISO(data.stepDownDate),
    finalDischargeDate: timestampToISO(data.finalDischargeDate),
    createdAt: timestampToISO(data.createdAt),
    lastEditedAt: timestampToISO(data.lastEditedAt),
  };
};

/** A patient record from Firestore, as the Dashboard uses it. */
export const toDashboardPatient = (id: string, data: Record<string, unknown>): Patient =>
  ({ ...convertPatientDates(data), id } as Patient);
