import { useEffect, useRef } from 'react';
import { Patient, UserRole } from '../types';
import { referralStatusForOutcome, syncReferralFromPatient } from '../services/referralService';

const DAY_MS = 86_400_000;
/** Only recent outcomes are checked, so an old unit does not re-read years of referrals. */
const LOOK_BACK_DAYS = 60;

const outcomeDate = (p: Patient): number => {
  const value = p.dateOfDeath || p.dischargeDateTime || p.finalDischargeDate || p.releaseDate || p.lastEditedAt;
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? Date.now() : time;
};

/**
 * Keeps the referring hospital informed. When a baby who came in on a referral
 * is discharged, dies or is referred on here, the referral is updated so the
 * referring hospital can follow the baby to the end of the stay. Runs for
 * doctors and administrators (the roles allowed to update a referral).
 */
export const useReferralOutcomeSync = (
  patients: Patient[],
  actor: { userEmail?: string; userName?: string; userRole: UserRole },
) => {
  const checked = useRef(new Set<string>());
  const canUpdate = actor.userRole === UserRole.Admin || actor.userRole === UserRole.Doctor;

  useEffect(() => {
    if (!canUpdate || !actor.userEmail) return;
    const cutoff = Date.now() - LOOK_BACK_DAYS * DAY_MS;
    for (const patient of patients) {
      if (typeof patient.metadata?.referralId !== 'string') continue;
      if (!referralStatusForOutcome(patient) || checked.current.has(patient.id)) continue;
      if (outcomeDate(patient) < cutoff) continue;
      checked.current.add(patient.id);
      syncReferralFromPatient(patient, {
        userEmail: actor.userEmail,
        userName: actor.userName || actor.userEmail,
        userRole: actor.userRole,
      }).catch((error) => console.warn('Referral outcome not sent to the referring hospital:', error));
    }
  }, [patients, canUpdate, actor.userEmail, actor.userName, actor.userRole]);
};
