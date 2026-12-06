import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { db } from '../../firebaseConfig';
import { Patient, Referral } from '../../types';
import { referralsForPatient } from '../../services/referralService';
import { Badge, Card, CardHeader, Tone } from '../ui';

const STATUS_TONE: Record<string, Tone> = {
  Pending: 'warning',
  Accepted: 'info',
  Rejected: 'critical',
  'Patient Did Not Arrive': 'warning',
  'Patient Admitted': 'success',
  'Patient Discharged': 'neutral',
  'Patient Deceased': 'dark',
};

const STATUS_TEXT: Record<string, string> = {
  Pending: 'Waiting for reply',
  Accepted: 'Bed ready',
  Rejected: 'Declined',
  'Patient Did Not Arrive': 'Did not arrive',
  'Patient Admitted': 'Admitted there',
  'Patient Discharged': 'Discharged there',
  'Patient Deceased': 'Died there',
};

const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};

const Timeline: React.FC<{ referral: Referral }> = ({ referral }) => (
  <ol className="mt-3 space-y-2 border-l border-line pl-4">
    {(referral.statusUpdates || []).slice(-8).map((update, i) => (
      <li key={`${update.timestamp}-${i}`} className="relative text-sm">
        <span aria-hidden="true" className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-slate-300" />
        <p className="font-medium text-ink">{update.status}</p>
        <p className="text-xs text-ink-subtle">{when(update.timestamp)} · {update.updatedBy}</p>
        {(update.condition || update.notes) && (
          <p className="mt-0.5 text-ink-muted">{[update.condition, update.notes].filter(Boolean).join(' — ')}</p>
        )}
      </li>
    ))}
  </ol>
);

/**
 * Where this baby came from and where the baby went: the referral that
 * brought the baby here, and every referral this hospital sent, with what
 * the other hospital has reported since.
 */
const ReferralTrailCard: React.FC<{ patient: Patient }> = ({ patient }) => {
  const incomingId = typeof patient.metadata?.referralId === 'string' ? patient.metadata.referralId : '';
  const [incoming, setIncoming] = useState<Referral | null>(null);
  const [outgoing, setOutgoing] = useState<Referral[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (incomingId) {
      getDoc(doc(db, 'referrals', incomingId))
        .then((snap) => { if (!cancelled && snap.exists()) setIncoming({ id: snap.id, ...snap.data() } as Referral); })
        .catch(() => undefined);
    }
    if (patient.id && patient.institutionId) {
      referralsForPatient(patient.id, patient.institutionId)
        .then((list) => { if (!cancelled) setOutgoing(list); })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [incomingId, patient.id, patient.institutionId, patient.outcome]);

  const legacyReferral = outgoing.length === 0 && patient.outcome === 'Referred' && (patient.referredTo || patient.referralReason);
  if (!incoming && outgoing.length === 0 && !legacyReferral) return null;

  const drugs = incoming?.referralDetails.patientSnapshot?.activeMedications || [];

  return (
    <div className="space-y-3">
      {incoming && (
        <Card padding="sm">
          <CardHeader
            icon={<ArrowDownLeft className="h-4 w-4" />}
            title={`Transferred in from ${incoming.fromInstitutionName}`}
            description={`Referred ${when(incoming.referralDate)} by ${incoming.referredBy}`}
          />
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-ink-subtle">Reason</dt><dd className="text-ink">{incoming.referralDetails.reasonForReferral}</dd></div>
            <div><dt className="text-xs text-ink-subtle">Condition when sent</dt><dd className="text-ink">{incoming.referralDetails.conditionAtReferral}</dd></div>
            {drugs.length > 0 && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-ink-subtle">Drugs running at referral</dt>
                <dd className="text-ink">{drugs.join('; ')}</dd>
              </div>
            )}
          </dl>
        </Card>
      )}

      {outgoing.map((referral) => (
        <Card key={referral.id} padding="sm">
          <CardHeader
            icon={<ArrowUpRight className="h-4 w-4" />}
            title={`Referred to ${referral.toInstitutionName}`}
            description={`${when(referral.referralDate)} · ${referral.referralDetails.reasonForReferral}`}
            action={<Badge tone={STATUS_TONE[referral.status] || 'neutral'}>{STATUS_TEXT[referral.status] || referral.status}</Badge>}
          />
          <Timeline referral={referral} />
        </Card>
      ))}

      {legacyReferral && (
        <Card padding="sm">
          <CardHeader
            icon={<ArrowUpRight className="h-4 w-4" />}
            title={`Referred to ${patient.referredTo || 'another hospital'}`}
            description={patient.referralReason}
          />
        </Card>
      )}
    </div>
  );
};

export default ReferralTrailCard;
