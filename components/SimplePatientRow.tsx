import React from 'react';
import { Patient, PatientOutcome } from '../types';
import { getFormattedAge } from '../utils/ageCalculator';
import { getCanonicalOutcome } from '../utils/analytics';
import PatientActionMenu from './PatientActionMenu';
import { Check, ChevronRight } from 'lucide-react';
import { StatusPill, cn } from './ui';
import { AIRiskLine } from './insights/AIRisk';
import { useWardRisk } from './insights/wardRiskStore';

interface SimplePatientRowProps {
  patient: Patient;
  onClick: () => void;
  onQuickRecord?: (patient: Patient) => void;
  onUpdateStatus?: (patient: Patient, status: PatientOutcome) => void;
  onGenerateDischarge?: (patient: Patient) => void;
  onViewDischargeCertificate?: (patient: Patient) => void;
  onPreviewDischarge?: (patient: Patient) => void;
  onDownloadDischarge?: (patient: Patient) => void;
  onDeathCertificate?: (patient: Patient) => void;
  onStepDown?: (patient: Patient) => void;
  onRefer?: (patient: Patient) => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelection?: (patientId: string) => void;
}

const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const SimplePatientRow: React.FC<SimplePatientRowProps> = ({
  patient,
  onClick,
  onQuickRecord,
  onUpdateStatus,
  onGenerateDischarge,
  onViewDischargeCertificate,
  onPreviewDischarge,
  onDownloadDischarge,
  onDeathCertificate,
  onStepDown,
  onRefer,
  selectionMode,
  isSelected,
  onToggleSelection
}) => {
  const canonicalOutcome = getCanonicalOutcome(patient);
  const ward = useWardRisk(patient.institutionId);
  const aiRisk = canonicalOutcome === 'In Progress' ? ward.byPatientId[patient.id] : undefined;

  const getPrimaryDiagnosis = () => {
    if (patient.indicationsForAdmission && patient.indicationsForAdmission.length > 0) {
      return patient.indicationsForAdmission[0];
    }
    return patient.diagnosis || 'Not specified';
  };

  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onToggleSelection) {
      onToggleSelection(patient.id);
    }
  };

  const stepDownDate = (patient as any).stepDownDate as string | undefined;

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="patient-row"
      onClick={onClick}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
          e.preventDefault();
          onClick();
        }
      }}
      aria-pressed={selectionMode ? !!isSelected : undefined}
      className={cn(
        'flex w-full min-h-[4.25rem] cursor-pointer items-center gap-3 border-b border-line px-4 py-3 transition-colors last:border-b-0 hover:bg-surface-muted focus-visible:bg-surface-muted sm:px-6 lg:px-4',
        isSelected && 'bg-critical-50 hover:bg-critical-50',
      )}
    >
      {selectionMode && (
        <span
          onClick={handleCheckboxClick}
          aria-hidden="true"
          className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
            isSelected ? 'border-critical-600 bg-critical-600 text-white' : 'border-line-strong bg-white',
          )}
        >
          {isSelected && <Check className="h-4 w-4" strokeWidth={3} />}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-[15px] font-semibold text-ink">{patient.name}</p>
          {patient.ntid && (
            <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-muted sm:inline">
              {patient.ntid}
            </span>
          )}
        </div>
        <p className="truncate text-sm text-ink-muted">
          {getFormattedAge(patient.dateOfBirth, patient.age, patient.ageUnit)} · {patient.gender}
          <span className="hidden sm:inline"> · Admitted {formatDate(patient.admissionDate)}</span>
          <span className="hidden md:inline"> · {getPrimaryDiagnosis()}</span>
        </p>
        <AIRiskLine risk={aiRisk} />
        {canonicalOutcome === 'Step Down' && stepDownDate && (
          <p className="mt-0.5 truncate text-xs text-teal-700">
            Stepped down {new Date(stepDownDate).toLocaleDateString()} {new Date(stepDownDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            {(patient as any).stepDownLocation && <> to {(patient as any).stepDownLocation}</>}
            {(patient as any).stepDownBy && <span className="text-ink-subtle"> · by {(patient as any).stepDownBy}</span>}
          </p>
        )}
      </div>

      <StatusPill outcome={canonicalOutcome} className="shrink-0" />

      {!selectionMode && (
        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <PatientActionMenu
            patient={patient}
            onQuickRecord={onQuickRecord}
            onUpdateStatus={onUpdateStatus}
            onGenerateDischarge={onGenerateDischarge}
            onViewDischargeCertificate={onViewDischargeCertificate}
            onPreviewDischarge={onPreviewDischarge}
            onDownloadDischarge={onDownloadDischarge}
            onDeathCertificate={onDeathCertificate}
            onStepDown={onStepDown}
            onRefer={onRefer}
            onViewDetails={() => onClick()}
          />
        </div>
      )}

      {!selectionMode && <ChevronRight className="hidden h-4 w-4 shrink-0 text-ink-subtle sm:block" aria-hidden="true" />}
    </div>
  );
};

export default SimplePatientRow;
