/**
 * "Before you save" panel on the admission form's review step: the AI risk
 * guide for this baby plus what is missing and what care this baby needs.
 */
import React, { useMemo } from 'react';
import { ClipboardCheck, HeartPulse, PenLine } from 'lucide-react';
import type { Patient } from '../../types';
import { Card, SectionLabel, cn } from '../ui';
import { admissionChecks } from '../../services/insights/admissionChecks';
import { scoreDraftPatient } from '../../services/insights/wardRisk';
import { AIRiskCard } from './AIRisk';
import { useWardRisk } from './wardRiskStore';

export const AdmissionChecks: React.FC<{ patient: Partial<Patient>; institutionId?: string; className?: string }> = ({ patient, institutionId, className }) => {
  const ward = useWardRisk(institutionId ?? patient.institutionId);
  const checks = useMemo(() => admissionChecks(patient), [patient]);
  // Score only once the details that drive risk most are in; an empty form would read "usual risk".
  const enough = !!patient.birthWeight || !!patient.gestationalAgeWeeks;
  const risk = useMemo(() => (enough ? scoreDraftPatient(ward, patient) : null), [enough, ward, patient]);
  if (!checks.length && !risk) return null;
  const toRecord = checks.filter((c) => c.kind === 'record');
  const care = checks.filter((c) => c.kind === 'care');

  return (
    <div className={cn('space-y-3', className)}>
      <AIRiskCard risk={risk} ward={ward} context="on admission" />
      {checks.length > 0 && (
        <Card padding="sm">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <ClipboardCheck className="h-4 w-4 text-primary-600" aria-hidden />
            Before you save
          </p>
          {toRecord.length > 0 && (
            <div className="mt-3">
              <SectionLabel>Fill in</SectionLabel>
              <ul className="mt-2 space-y-2">
                {toRecord.map((c) => (
                  <li key={c.id} className="flex gap-2 text-sm leading-snug">
                    <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-warning-600" aria-hidden />
                    <span><span className="font-medium text-ink">{c.title}.</span> <span className="text-ink-muted">{c.action}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {care.length > 0 && (
            <div className="mt-3">
              <SectionLabel>For this baby</SectionLabel>
              <ul className="mt-2 space-y-2">
                {care.map((c) => (
                  <li key={c.id} className="flex gap-2 text-sm leading-snug">
                    <HeartPulse className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden />
                    <span><span className="font-medium text-ink">{c.title}.</span> <span className="text-ink-muted">{c.action}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

export default AdmissionChecks;
