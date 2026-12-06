/**
 * Orders written in recent clinical notes (typed or voice) that the
 * medication chart does not show yet. Read on the device, so it costs nothing
 * to check on every render; the AI reads them again when the clinician opens
 * the review.
 */
import type { Medication, Patient } from '../../types';
import { extractOrdersOnDevice } from './orderExtraction';
import { Proposal, reconcileOrders } from './reconcile';

export const NOTES_WINDOW_MS = 72 * 3_600_000;

export interface PendingNoteOrders {
  text: string;
  newest: string;
  pending: Proposal[];
}

export const pendingNoteOrders = (
  patient: Partial<Patient> | undefined,
  meds: Medication[],
  reviewedAt: string,
  now = Date.now(),
): PendingNoteOrders | null => {
  if (!patient?.progressNotes?.length) return null;
  const cutoff = now - NOTES_WINDOW_MS;
  const notes = patient.progressNotes
    .filter((n) => n.note && new Date(n.date).getTime() >= cutoff && (!reviewedAt || n.date > reviewedAt))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(-6);
  if (!notes.length) return null;
  const text = notes.map((n) => n.note!).join('\n\n');
  const pending = reconcileOrders(extractOrdersOnDevice(text), meds)
    .filter((p) => p.kind === 'start' || p.kind === 'change' || p.kind === 'stop');
  return pending.length ? { text, newest: notes[notes.length - 1].date, pending } : null;
};

// When the clinician last reviewed or dismissed note orders, per patient, on this device.
const key = (id: string) => `neolink.meds.notesReviewed.${id}`;
const EVENT = 'neolink:meds-notes-reviewed';

export const readNotesReviewedAt = (patientId?: string): string => {
  if (!patientId) return '';
  try { return localStorage.getItem(key(patientId)) || ''; } catch { return ''; }
};

export const markNotesReviewed = (patientId: string | undefined, at: string | undefined) => {
  if (!patientId || !at) return;
  try { localStorage.setItem(key(patientId), at); } catch { /* private mode: the prompt just returns */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: patientId }));
};

export const subscribeNotesReviewed = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
};
