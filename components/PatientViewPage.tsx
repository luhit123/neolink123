import React, { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import ReferralTrailCard from './referrals/ReferralTrailCard';
import BackgroundCard from './background/BackgroundCard';
import LabResultsCard from './labs/LabResultsCard';
import { isInScope } from '../services/aiAnalysis/neolinkAdapter';
import { Medication, Patient, ProgressNote, Unit, MaternalRiskFactor } from '../types';
import { generatePatientSummary } from '../services/openaiService';
import ClinicalNotesNavigator from './ClinicalNotesNavigator';
import ProgressNoteForm from './ProgressNoteFormEnhanced';
import MedicationManagement from './MedicationManagement';
import { pendingNoteOrders, readNotesReviewedAt, subscribeNotesReviewed } from '../services/medications/noteOrders';
import DischargeSummaryModal from './DischargeSummaryModal';
import { getFormattedAge } from '../utils/ageCalculator';
import { useBackgroundSave } from '../contexts/BackgroundSaveContext';
import { getCanonicalOutcome } from '../utils/analytics';
import { ChevronLeft, Clock, Copy, FileText, Pencil, Sparkles } from 'lucide-react';
import { Button, Card, IconButton, StatusPill, Tabs } from './ui';
import { AIRiskCard } from './insights/AIRisk';
import { useWardRisk } from './insights/wardRiskStore';

interface PatientViewPageProps {
  patient: Patient;
  onBack: () => void;
  onEdit?: (patient: Patient) => void;
  canEdit?: boolean;
  canWriteClinicalNotes?: boolean;
  userEmail?: string;
  userName?: string;
  userRole?: string;
  /** `base` is the copy the change was made from, so only real changes are saved. */
  onPatientUpdate?: (updatedPatient: Patient, base?: Patient) => void | Promise<void>;
}

const PatientViewPage: React.FC<PatientViewPageProps> = ({
  patient,
  onBack,
  onEdit,
  canEdit = false,
  canWriteClinicalNotes = false,
  userEmail = '',
  userName = '',
  userRole = '',
  onPatientUpdate
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'notes' | 'meds' | 'ai'>('overview');
  const [localPatient, setLocalPatient] = useState(patient);
  const ward = useWardRisk(patient.institutionId);
  const aiRisk = getCanonicalOutcome(patient) === 'In Progress' ? ward.byPatientId[patient.id] ?? null : null;
  const canonicalOutcome = getCanonicalOutcome(localPatient);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [showDischargeSummary, setShowDischargeSummary] = useState(false);
  const [summary, setSummary] = useState('');
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingNoteIndex, setEditingNoteIndex] = useState<number | null>(null);
  const [editingNote, setEditingNote] = useState<ProgressNote | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteNoteIndex, setDeleteNoteIndex] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Check if user is admin or superadmin
  const isAdmin = userRole?.toLowerCase() === 'admin' || userRole?.toLowerCase() === 'superadmin';

  // Ref to track latest patient state (avoids race conditions)
  const latestPatientRef = useRef(localPatient);

  // Background save context
  const { addSavingNote, startProcessing, updateNoteStatus, updateNoteContent } = useBackgroundSave();

  useEffect(() => {
    setLocalPatient(patient);
    latestPatientRef.current = patient;
  }, [patient]);

  // Helper to update patient state AND ref synchronously
  const updatePatientState = (newPatient: Patient) => {
    latestPatientRef.current = newPatient; // Update ref immediately (sync)
    setLocalPatient(newPatient); // Schedule state update (async)
  };

  /** Save a change to the record; the screen goes back if the save fails. */
  const saveRecord = async (updated: Patient) => {
    const before = latestPatientRef.current;
    updatePatientState(updated);
    try {
      await onPatientUpdate?.(updated, before);
    } catch (e) {
      updatePatientState(before);
      throw e;
    }
  };
  const inAnalysisScope = isInScope(localPatient);

  const handleGenerateSummary = async () => {
    setIsLoadingSummary(true);
    try {
      const result = await generatePatientSummary(localPatient);
      setSummary(result);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingSummary(false);
    }
  };

  const handleSaveNote = (note: ProgressNote) => {
    // Use ref to get the LATEST patient state (including any medications just added)
    const currentPatient = latestPatientRef.current;
    const updatedNotes = [...(currentPatient.progressNotes || []), note];
    const updatedPatient = { ...currentPatient, progressNotes: updatedNotes };
    updatePatientState(updatedPatient);
    onPatientUpdate?.(updatedPatient, currentPatient);
    setShowNoteForm(false);
  };

  // Background save handler - saves note asynchronously
  const handleBackgroundSave = useCallback(async (patientId: string, note: ProgressNote) => {
    const saveId = addSavingNote(patientId, localPatient.name, note);
    setShowNoteForm(false);

    try {
      const currentPatient = latestPatientRef.current;
      const updatedNotes = [...(currentPatient.progressNotes || []), note];
      const updatedPatient = { ...currentPatient, progressNotes: updatedNotes };
      updatePatientState(updatedPatient);
      await onPatientUpdate?.(updatedPatient, currentPatient);
      updateNoteStatus(saveId, 'saved');
    } catch (err) {
      console.error('Background save failed:', err);
      updateNoteStatus(saveId, 'error', (err as Error).message);
    }
  }, [localPatient.name, addSavingNote, updateNoteStatus, onPatientUpdate]);

  // Voice notes: the screen closes the moment Done is tapped; the note is
  // written, checked and saved in the background with a progress indicator.
  const handleNoteProcessingStart = useCallback((patientId: string, patientName: string): string => {
    setShowNoteForm(false);
    return startProcessing(patientId, patientName);
  }, [startProcessing]);

  const handleNoteProcessingComplete = useCallback(async (saveId: string, _patientId: string, note: ProgressNote) => {
    updateNoteStatus(saveId, 'saving');
    updateNoteContent(saveId, note);
    try {
      const currentPatient = latestPatientRef.current;
      if (note.id && currentPatient.progressNotes?.some((n) => n.id === note.id)) {
        updateNoteStatus(saveId, 'saved');
        return;
      }
      const updatedPatient = { ...currentPatient, progressNotes: [...(currentPatient.progressNotes || []), note] };
      updatePatientState(updatedPatient);
      await onPatientUpdate?.(updatedPatient, currentPatient);
      updateNoteStatus(saveId, 'saved');
    } catch (err) {
      console.error('Background save failed:', err);
      updateNoteStatus(saveId, 'error', (err as Error).message);
    }
  }, [updateNoteStatus, updateNoteContent, onPatientUpdate]);

  const handleNoteProcessingError = useCallback((saveId: string, error: string) => {
    updateNoteStatus(saveId, 'error', error);
  }, [updateNoteStatus]);

  const handleUpdateMedications = (medications: Medication[]) => {
    // Use ref to get the LATEST patient state
    const currentPatient = latestPatientRef.current;
    const updatedPatient = { ...currentPatient, medications };
    updatePatientState(updatedPatient);
    onPatientUpdate?.(updatedPatient, currentPatient);
  };

  // Handle edit note (Admin only)
  const handleEditNote = useCallback((note: ProgressNote, index: number) => {
    if (!isAdmin) return;
    // Get the actual index in the original array (notes are sorted descending in the navigator)
    const sortedNotes = [...(localPatient.progressNotes || [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const originalIndex = localPatient.progressNotes?.findIndex(n => n.date === sortedNotes[index].date && n.note === sortedNotes[index].note);
    setEditingNoteIndex(originalIndex ?? null);
    setEditingNote(sortedNotes[index]);
    setShowNoteForm(true);
  }, [isAdmin, localPatient.progressNotes]);

  // Handle delete note confirmation (Admin only)
  const handleDeleteNoteConfirm = useCallback((note: ProgressNote, index: number) => {
    if (!isAdmin) return;
    // Get the actual index in the original array
    const sortedNotes = [...(localPatient.progressNotes || [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const originalIndex = localPatient.progressNotes?.findIndex(n => n.date === sortedNotes[index].date && n.note === sortedNotes[index].note);
    setDeleteNoteIndex(originalIndex ?? null);
    setShowDeleteConfirm(true);
  }, [isAdmin, localPatient.progressNotes]);

  // Handle actual delete
  const handleDeleteNote = useCallback(async () => {
    if (!isAdmin || deleteNoteIndex === null) return;
    setIsDeleting(true);
    try {
      const updatedNotes = [...(localPatient.progressNotes || [])];
      updatedNotes.splice(deleteNoteIndex, 1);
      const updatedPatient = { ...localPatient, progressNotes: updatedNotes };
      updatePatientState(updatedPatient);
      await onPatientUpdate?.(updatedPatient, localPatient);
      setShowDeleteConfirm(false);
      setDeleteNoteIndex(null);
    } catch (err) {
      console.error('Delete note failed:', err);
    } finally {
      setIsDeleting(false);
    }
  }, [isAdmin, deleteNoteIndex, localPatient, onPatientUpdate]);

  // Handle update existing note
  const handleUpdateNote = useCallback((updatedNote: ProgressNote) => {
    if (editingNoteIndex === null) {
      // Adding new note
      handleSaveNote(updatedNote);
    } else {
      // Editing existing note
      const updatedNotes = [...(localPatient.progressNotes || [])];
      updatedNotes[editingNoteIndex] = updatedNote;
      const updatedPatient = { ...localPatient, progressNotes: updatedNotes };
      updatePatientState(updatedPatient);
      onPatientUpdate?.(updatedPatient, localPatient);
    }
    setShowNoteForm(false);
    setEditingNote(null);
    setEditingNoteIndex(null);
  }, [editingNoteIndex, localPatient, onPatientUpdate]);

  const getOutcomeBadge = (outcome: string) => {
    const styles: Record<string, string> = {
      'In Progress': 'bg-emerald-500 text-white',
      'Discharged': 'bg-blue-500 text-white',
      'Deceased': 'bg-slate-600 text-white',
      'Referred': 'bg-amber-500 text-white',
      'Step Down': 'bg-purple-500 text-white',
    };
    return styles[outcome] || 'bg-slate-500 text-white';
  };

  const calculateDaysAdmitted = () => {
    const admission = new Date(patient.admissionDate);
    const end = patient.releaseDate ? new Date(patient.releaseDate) : new Date();
    return Math.ceil((end.getTime() - admission.getTime()) / (1000 * 60 * 60 * 24));
  };

  const getUnitShort = (unit: string) => {
    const map: Record<string, string> = {
      'Neonatal Intensive Care Unit': 'NICU',
      'Pediatric Intensive Care Unit': 'PICU',
      'Special New Born Care Unit': 'SNCU',
      'High Dependency Unit': 'HDU',
      'General Ward': 'General'
    };
    return map[unit] || unit;
  };

  const formatDate = (date: string | undefined) => {
    if (!date) return null;
    return new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const formatDateTime = (date: string | undefined) => {
    if (!date) return null;
    return new Date(date).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  // Orders in recent notes not yet on the medication chart (read on the device).
  const notesReviewedAt = useSyncExternalStore(subscribeNotesReviewed, () => readNotesReviewedAt(localPatient.id));
  const pendingMedOrders = useMemo(
    () => (canWriteClinicalNotes ? pendingNoteOrders(localPatient, localPatient.medications || [], notesReviewedAt)?.pending.length : undefined) || undefined,
    [localPatient, notesReviewedAt, canWriteClinicalNotes],
  );

  const TAB_LABELS: Record<'overview' | 'notes' | 'meds' | 'ai', string> = {
    overview: 'Overview',
    notes: 'Notes',
    meds: 'Medications',
    ai: 'AI',
  };
  const doctorLabel = localPatient.doctorInCharge
    ? (/^dr\.?\s/i.test(localPatient.doctorInCharge) ? localPatient.doctorInCharge : `Dr. ${localPatient.doctorInCharge}`)
    : null;

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 border-b border-line bg-white/95 backdrop-blur lg:top-0">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-2 pt-2 sm:px-4">
          <IconButton label="Back" onClick={onBack} className="shrink-0">
            <ChevronLeft className="h-5 w-5" />
          </IconButton>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-base font-semibold text-ink sm:text-lg">{localPatient.name}</h1>
              <span className="hidden sm:inline-flex"><StatusPill outcome={localPatient.outcome} /></span>
            </div>
            <p className="truncate text-xs text-ink-muted">
              {localPatient.ntid && <span className="font-mono">{localPatient.ntid}</span>}
              <span className="ml-2 inline-flex sm:hidden"><StatusPill outcome={localPatient.outcome} /></span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canWriteClinicalNotes && (
              <Button variant="ghost" size="sm" className="h-11" onClick={() => setShowDischargeSummary(true)} title="Discharge summary">
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Discharge summary</span>
              </Button>
            )}
            {canEdit && (
              <Button variant="secondary" size="sm" className="h-11 sm:h-9" leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => onEdit?.(localPatient)}>
                Edit
              </Button>
            )}
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-2 sm:px-4">
          <Tabs
            ariaLabel="Patient record"
            value={activeTab}
            onChange={(tab) => setActiveTab(tab)}
            tabs={(['overview', 'notes', 'meds', 'ai'] as const).map((tab) => ({ value: tab, label: TAB_LABELS[tab], badge: tab === 'meds' ? pendingMedOrders : undefined }))}
            className="border-b-0"
          />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 py-4 pb-8 sm:px-4">
        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="space-y-3">
            {/* Key facts */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-muted">
              {[
                getFormattedAge(localPatient.dateOfBirth, localPatient.age, localPatient.ageUnit),
                localPatient.gender,
                getUnitShort(localPatient.unit),
                `Day ${calculateDaysAdmitted()} of stay`,
                localPatient.birthWeight ? `${localPatient.birthWeight} kg at birth` : null,
                doctorLabel,
              ].filter(Boolean).map((fact, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <span aria-hidden="true" className="text-ink-subtle">·</span>}
                  <span className={i === 0 ? 'font-medium text-ink' : undefined}>{fact}</span>
                </React.Fragment>
              ))}
            </div>
            {canEdit && localPatient.lastEditedAt && (
              <p className="flex items-center gap-1.5 text-xs text-ink-subtle">
                <Clock className="h-3.5 w-3.5" />
                Last edited {new Date(localPatient.lastEditedAt).toLocaleString()}
                {localPatient.lastUpdatedByName && ` by ${localPatient.lastUpdatedByName}`}
              </p>
            )}

            <AIRiskCard risk={aiRisk} ward={ward} />

            {/* Diagnosis */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <div className="flex items-center gap-1.5 text-blue-600 text-xs font-semibold mb-1.5">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                PRIMARY DIAGNOSIS
              </div>
              <p className="text-sm text-slate-800 font-medium">{localPatient.diagnosis || 'Not specified'}</p>
            </div>

            {/* Patient Details Grid */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <SectionTitle icon="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" title="Patient Details" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                <DataItem label="Full Name" value={localPatient.name} />
                <DataItem label="Gender" value={localPatient.gender} />
                <DataItem label="Current Age" value={getFormattedAge(localPatient.dateOfBirth, localPatient.age, localPatient.ageUnit)} />
                <DataItem label="Date of Birth" value={formatDate(localPatient.dateOfBirth)} />
                <DataItem label="Birth Weight" value={localPatient.birthWeight ? `${localPatient.birthWeight} kg` : null} />
                <DataItem label="Mode of Delivery" value={localPatient.modeOfDelivery} />
                <DataItem label="Category" value={localPatient.category} />
                <DataItem label="SNCU Reg No" value={localPatient.sncuRegNo} />
                <DataItem label="NTID" value={localPatient.ntid} mono highlight />
              </div>
            </div>

            {/* Maternal History - Only for NICU/SNCU */}
            {(localPatient.unit === Unit.NICU || localPatient.unit === Unit.SNCU) && localPatient.maternalHistory && (
              <div className="bg-white rounded-xl p-3 shadow-sm border border-sky-200">
                <SectionTitle icon="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" title="Maternal History" color="pink" />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                  {/* LMP, EDD, Gestational Age */}
                  <DataItem label="LMP" value={formatDate(localPatient.maternalHistory.lmp)} />
                  <DataItem label="EDD" value={formatDate(localPatient.maternalHistory.edd)} />
                  <DataItem
                    label="Gestational Age at Birth"
                    value={localPatient.gestationalAgeWeeks !== undefined && localPatient.gestationalAgeDays !== undefined
                      ? `${localPatient.gestationalAgeWeeks}w ${localPatient.gestationalAgeDays}d`
                      : null}
                    highlight
                  />
                  {localPatient.gestationalAgeCategory && (
                    <DataItem label="GA Category" value={localPatient.gestationalAgeCategory} />
                  )}

                  {/* Obstetric History */}
                  {(localPatient.maternalHistory.gravida !== undefined || localPatient.maternalHistory.para !== undefined) && (
                    <DataItem
                      label="Obstetric History"
                      value={`G${localPatient.maternalHistory.gravida || 0} P${localPatient.maternalHistory.para || 0} A${localPatient.maternalHistory.abortion || 0} L${localPatient.maternalHistory.living || 0}`}
                    />
                  )}

                  {/* Maternal Details */}
                  <DataItem label="Maternal Age" value={localPatient.maternalHistory.maternalAge ? `${localPatient.maternalHistory.maternalAge} years` : null} />
                  <DataItem label="Blood Group" value={localPatient.maternalHistory.bloodGroup} />

                  {/* ANC Details */}
                  <DataItem label="ANC Received" value={localPatient.maternalHistory.ancReceived !== undefined ? (localPatient.maternalHistory.ancReceived ? 'Yes' : 'No') : null} />
                  <DataItem label="ANC Visits" value={localPatient.maternalHistory.ancVisits} />
                  <DataItem label="ANC Place" value={localPatient.maternalHistory.ancPlace} />

                  {/* Steroid Coverage */}
                  <DataItem
                    label="Antenatal Steroids"
                    value={localPatient.maternalHistory.antenatalSteroidsGiven !== undefined
                      ? (localPatient.maternalHistory.antenatalSteroidsGiven
                        ? `Yes${localPatient.maternalHistory.steroidDoses ? ` (${localPatient.maternalHistory.steroidDoses} doses)` : ''}`
                        : 'No')
                      : null}
                  />
                  {localPatient.maternalHistory.lastSteroidToDeliveryHours && (
                    <DataItem label="Steroid-Delivery Interval" value={`${localPatient.maternalHistory.lastSteroidToDeliveryHours} hrs`} />
                  )}

                  {/* Intrapartum Risk Factors */}
                  {localPatient.maternalHistory.prolongedRupture && (
                    <DataItem label="PROM" value={localPatient.maternalHistory.ruptureToDeliveryHours ? `${localPatient.maternalHistory.ruptureToDeliveryHours} hrs` : 'Yes'} />
                  )}
                  {localPatient.maternalHistory.meconiumStainedLiquor && (
                    <DataItem label="Meconium Stained Liquor" value="Yes" />
                  )}
                  {localPatient.maternalHistory.fetalDistress && (
                    <DataItem label="Fetal Distress" value="Yes" />
                  )}
                  {localPatient.maternalHistory.maternalFever && (
                    <DataItem label="Maternal Fever" value="Yes" />
                  )}

                  {/* Previous Outcomes */}
                  {localPatient.maternalHistory.previousNICUAdmissions !== undefined && localPatient.maternalHistory.previousNICUAdmissions > 0 && (
                    <DataItem label="Previous NICU Admissions" value={localPatient.maternalHistory.previousNICUAdmissions} />
                  )}
                  {localPatient.maternalHistory.previousNeonatalDeaths !== undefined && localPatient.maternalHistory.previousNeonatalDeaths > 0 && (
                    <DataItem label="Previous Neonatal Deaths" value={localPatient.maternalHistory.previousNeonatalDeaths} />
                  )}
                  {localPatient.maternalHistory.previousStillbirths !== undefined && localPatient.maternalHistory.previousStillbirths > 0 && (
                    <DataItem label="Previous Stillbirths" value={localPatient.maternalHistory.previousStillbirths} />
                  )}
                </div>

                {/* Risk Factors - displayed as tags */}
                {localPatient.maternalHistory.riskFactors && localPatient.maternalHistory.riskFactors.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-sky-100">
                    <span className="text-[10px] text-sky-600 font-medium uppercase">Risk Factors</span>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {localPatient.maternalHistory.riskFactors.map((rf, i) => (
                        <span key={i} className="px-2 py-0.5 bg-sky-50 text-sky-700 text-xs rounded-lg border border-sky-200">
                          {rf}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Other Risk Factors */}
                {localPatient.maternalHistory.otherRiskFactors && (
                  <div className="mt-2 pt-2 border-t border-sky-100">
                    <span className="text-[10px] text-sky-600 font-medium uppercase">Other Risk Factors</span>
                    <p className="text-xs text-slate-700 mt-0.5">{localPatient.maternalHistory.otherRiskFactors}</p>
                  </div>
                )}
              </div>
            )}

            {/* Family & Contact */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <SectionTitle icon="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" title="Family & Contact" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                <DataItem label="Mother's Name" value={localPatient.motherName} />
                <DataItem label="Father's Name" value={localPatient.fatherName} />
                <DataItem label="Contact 1" value={localPatient.contactNo1} sub={localPatient.contactRelation1} />
                <DataItem label="Contact 2" value={localPatient.contactNo2} sub={localPatient.contactRelation2} />
                <DataItem label="District" value={localPatient.district} />
                <DataItem label="State" value={localPatient.state} />
                <DataItem label="Village/Ward" value={localPatient.village} />
                <DataItem label="Post Office" value={localPatient.postOffice} />
                <DataItem label="PIN Code" value={localPatient.pinCode} />
              </div>
              {localPatient.address && (
                <div className="mt-2 pt-2 border-t border-slate-100">
                  <span className="text-[10px] text-slate-500 font-medium uppercase">Address</span>
                  <p className="text-xs text-slate-700 mt-0.5">{localPatient.address}</p>
                </div>
              )}
            </div>

            {/* Admission Details */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <SectionTitle icon="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" title="Admission Details" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                <DataItem label="Admission Date" value={formatDate(localPatient.admissionDate)} />
                <DataItem label="Admission Time" value={localPatient.admissionDateTime ? new Date(localPatient.admissionDateTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : null} />
                <DataItem label="Unit" value={getUnitShort(localPatient.unit)} />
                <DataItem label="Admission Type" value={localPatient.admissionType} />
                <DataItem label="Age on Admission" value={localPatient.ageOnAdmission ? `${localPatient.ageOnAdmission} ${localPatient.ageOnAdmissionUnit || ''}` : null} />
                <DataItem label="Weight on Admission" value={localPatient.weightOnAdmission ? `${localPatient.weightOnAdmission} kg` : null} />
                <DataItem label="Place of Delivery" value={localPatient.placeOfDelivery} />
                <DataItem label="Delivery Place Name" value={localPatient.placeOfDeliveryName} />
                <DataItem label="Referring Hospital" value={localPatient.referringHospital} />
                <DataItem label="Referring District" value={localPatient.referringDistrict} />
                <DataItem label="Mode of Transport" value={localPatient.modeOfTransport} />
                <DataItem label="Doctor In Charge" value={localPatient.doctorInCharge} highlight />
              </div>
            </div>

            {/* Clinical - Indications */}
            {(localPatient.indicationsForAdmission?.length || localPatient.customIndication) && (
              <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
                <SectionTitle icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" title="Indications for Admission" />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {localPatient.indicationsForAdmission?.map((ind, i) => (
                    <span key={i} className="px-2 py-1 bg-blue-50 text-blue-700 text-xs rounded-lg border border-blue-200">
                      {ind}
                    </span>
                  ))}
                  {localPatient.customIndication && (
                    <span className="px-2 py-1 bg-amber-50 text-amber-700 text-xs rounded-lg border border-amber-200">
                      {localPatient.customIndication}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Lab results: entered, or read from notes and confirmed */}
            <LabResultsCard
              patient={localPatient}
              canEdit={canEdit && !!onPatientUpdate}
              onSave={saveRecord}
              userName={userName || userEmail}
            />

            {/* Discharge/Outcome Details */}
            {localPatient.releaseDate && (
              <div className={`rounded-xl p-3 shadow-sm border ${
                localPatient.outcome === 'Deceased' ? 'bg-slate-50 border-slate-300' : 'bg-emerald-50 border-emerald-200'
              }`}>
                <SectionTitle
                  icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  title={localPatient.outcome === 'Deceased' ? 'Mortality Details' : 'Discharge Details'}
                  color={localPatient.outcome === 'Deceased' ? 'slate' : 'emerald'}
                />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                  <DataItem
                    label={localPatient.outcome === 'Deceased' ? 'Date of Death' : 'Discharge Date'}
                    value={formatDateTime(localPatient.releaseDate || localPatient.dateOfDeath)}
                  />
                  <DataItem label="Total Stay" value={`${calculateDaysAdmitted()} days`} />
                  <DataItem label="Age on Discharge" value={localPatient.ageOnDischarge ? `${localPatient.ageOnDischarge} ${localPatient.ageOnDischargeUnit || ''}` : null} />
                  <DataItem label="Weight on Discharge" value={localPatient.weightOnDischarge ? `${localPatient.weightOnDischarge} kg` : null} />
                </div>
                {localPatient.outcome === 'Deceased' && localPatient.diagnosisAtDeath && (
                  <div className="mt-2 pt-2 border-t border-slate-200">
                    <span className="text-[10px] text-slate-500 font-medium uppercase">Diagnosis at Death</span>
                    <p className="text-xs text-slate-700 mt-0.5">{localPatient.diagnosisAtDeath}</p>
                  </div>
                )}
                {localPatient.outcome === 'Deceased' && localPatient.aiInterpretedDeathDiagnosis && (
                  <div className="mt-2 pt-2 border-t border-slate-200">
                    <span className="text-[10px] text-violet-600 font-medium uppercase flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                      AI Interpreted Diagnosis
                    </span>
                    <p className="text-xs text-slate-700 mt-0.5">{localPatient.aiInterpretedDeathDiagnosis}</p>
                  </div>
                )}
              </div>
            )}

            {/* Step Down Info */}
            {(localPatient.isStepDown || localPatient.stepDownDate) && (
              <div className="bg-purple-50 rounded-xl p-3 shadow-sm border border-purple-200">
                <SectionTitle icon="M19 14l-7 7m0 0l-7-7m7 7V3" title="Step Down" color="purple" />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                  <DataItem label="Step Down Date" value={formatDateTime(localPatient.stepDownDate)} />
                  <DataItem label="From Unit" value={localPatient.stepDownFrom ? getUnitShort(localPatient.stepDownFrom) : null} />
                  {localPatient.isStepDown && canonicalOutcome === 'Step Down' && (
                    <div className="col-span-2 sm:col-span-1">
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-purple-600 text-white text-xs font-medium rounded-full">
                        <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></span>
                        Currently Step Down
                      </span>
                    </div>
                  )}
                  <DataItem label="Final Discharge" value={formatDate(localPatient.finalDischargeDate)} />
                </div>
              </div>
            )}

            {/* Referrals: where the baby came from and went */}
            <ReferralTrailCard patient={localPatient} />

            {/* Background for the mortality review (AI Analysis) */}
            {inAnalysisScope && (
              <BackgroundCard
                patient={localPatient}
                canEdit={canEdit}
                onSave={onPatientUpdate ? saveRecord : undefined}
                userName={userName || userEmail}
                userEmail={userEmail}
              />
            )}

            {/* Edit History */}
            {(localPatient.editHistory && localPatient.editHistory.length > 0) && (
              <div className="bg-indigo-50 rounded-xl p-3 shadow-sm border border-indigo-200">
                <SectionTitle icon="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" title="Edit History" color="indigo" />
                <div className="mt-2 space-y-2 max-h-40 overflow-y-auto">
                  {localPatient.editHistory.slice().reverse().map((edit, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-xs bg-white rounded-lg p-2 border border-indigo-100">
                      <div className="w-6 h-6 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0">
                        <svg className="w-3 h-3 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-slate-700 font-medium truncate">{edit.changes}</p>
                        <p className="text-slate-500 text-[10px] mt-0.5">
                          {edit.editedBy} • {new Date(edit.timestamp).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Record Info */}
            <div className="bg-slate-100 rounded-xl p-3 shadow-sm border border-slate-200">
              <SectionTitle icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" title="Record Info" color="slate" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 mt-2">
                <DataItem label="Created By" value={localPatient.createdByName || localPatient.createdBy} />
                <DataItem label="Created At" value={localPatient.createdAt ? new Date(localPatient.createdAt).toLocaleString() : null} />
                <DataItem label="Institution" value={localPatient.institutionName} />
                <DataItem label="Record ID" value={localPatient.id?.slice(0, 8)} mono />
                {localPatient.lastEditedAt && (
                  <DataItem label="Last Edited" value={new Date(localPatient.lastEditedAt).toLocaleString()} />
                )}
                {localPatient.lastUpdatedByName && (
                  <DataItem label="Last Edited By" value={localPatient.lastUpdatedByName} />
                )}
              </div>
            </div>
          </div>
        )}

        {/* Notes Tab */}
        {activeTab === 'notes' && (
          <ClinicalNotesNavigator
            notes={localPatient.progressNotes || []}
            patient={localPatient}
            canEdit={canWriteClinicalNotes}
            isAdmin={isAdmin}
            onAddNote={() => { setEditingNote(null); setEditingNoteIndex(null); setShowNoteForm(true); }}
            onEditNote={handleEditNote}
            onDeleteNote={handleDeleteNoteConfirm}
          />
        )}

        {/* Meds Tab */}
        {activeTab === 'meds' && (
          <MedicationManagement
            medications={localPatient.medications || []}
            onUpdate={handleUpdateMedications}
            userRole={userRole}
            userName={userName}
            userEmail={userEmail}
            readOnly={!canWriteClinicalNotes}
            patient={localPatient}
          />
        )}

        {/* AI Tab */}
        {activeTab === 'ai' && (
          <div className="space-y-3">
            <AIRiskCard risk={aiRisk} ward={ward} />
            <Card padding="sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Sparkles className="h-4 w-4 text-primary-600" aria-hidden />
                    AI handoff summary
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">A short summary of this stay for the next shift. Check it before use.</p>
                </div>
                <Button size="sm" onClick={handleGenerateSummary} loading={isLoadingSummary} leadingIcon={<Sparkles className="h-4 w-4" />}>
                  {summary ? 'Write again' : 'Write summary'}
                </Button>
              </div>
              {summary && (
                <div className="mt-3 rounded-lg bg-surface-muted p-3">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{summary}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-2 mt-2"
                    leadingIcon={<Copy className="h-4 w-4" />}
                    onClick={() => {
                      navigator.clipboard.writeText(summary);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              )}
            </Card>
          </div>
        )}
      </main>

      {/* Note Form Modal */}
      {showNoteForm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 overflow-y-auto">
          <div className="min-h-full flex items-start sm:items-center justify-center p-4">
            <div className="bg-white w-full sm:max-w-2xl rounded-2xl shadow-2xl flex flex-col my-4">
              <div className={`px-4 py-3 ${editingNote ? 'bg-gradient-to-r from-amber-500 to-orange-600' : 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600'} text-white flex items-center justify-between flex-shrink-0 rounded-t-2xl`}>
                <h3 className="font-bold flex items-center gap-2">
                  <span className="text-xl">{editingNote ? '✏️' : '🎙️'}</span>
                  <span>{editingNote ? 'Edit Note' : 'Add Note'}</span>
                  <span className="text-lg">✨</span>
                </h3>
                <button onClick={() => { setShowNoteForm(false); setEditingNote(null); setEditingNoteIndex(null); }} className="p-1.5 hover:bg-white/20 rounded-lg transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="p-4 pb-6">
                <ProgressNoteForm
                  onSave={editingNote ? handleUpdateNote : handleSaveNote}
                  onCancel={() => { setShowNoteForm(false); setEditingNote(null); setEditingNoteIndex(null); }}
                  onBackgroundSave={editingNote ? undefined : handleBackgroundSave}
                  onProcessingStart={editingNote ? undefined : handleNoteProcessingStart}
                  onProcessingComplete={editingNote ? undefined : handleNoteProcessingComplete}
                  onProcessingError={editingNote ? undefined : handleNoteProcessingError}
                  onUpdatePatient={(updatedPatient) => {
                    // Use updatePatientState to sync ref immediately (prevents race condition)
                    const before = latestPatientRef.current;
                    updatePatientState(updatedPatient);
                    if (onPatientUpdate) {
                      onPatientUpdate(updatedPatient, before);
                    }
                  }}
                  lastNote={editingNote || (localPatient.progressNotes?.length > 0 ? localPatient.progressNotes[localPatient.progressNotes.length - 1] : undefined)}
                  userEmail={userEmail}
                  userName={userName || userEmail}
                  patient={localPatient}
                  isEditing={!!editingNote}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Discharge Summary Modal */}
      {showDischargeSummary && (
        <DischargeSummaryModal
          patient={localPatient}
          onClose={() => setShowDischargeSummary(false)}
          userName={userName || userEmail}
          userRole={userRole || 'Doctor'}
          onPatientUpdate={onPatientUpdate}
        />
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[70] p-4"
          onClick={() => { setShowDeleteConfirm(false); setDeleteNoteIndex(null); }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border-2 border-red-300 max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-red-500 to-red-600 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-xl">
                  <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <h3 className="text-xl font-bold text-white">Delete Clinical Note</h3>
              </div>
            </div>
            <div className="p-6">
              <p className="text-slate-700 mb-6">
                Are you sure you want to delete this clinical note? This action cannot be undone.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => { setShowDeleteConfirm(false); setDeleteNoteIndex(null); }}
                  className="flex-1 px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-semibold transition-all"
                  disabled={isDeleting}
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteNote}
                  disabled={isDeleting}
                  className="flex-1 px-4 py-3 bg-red-500 hover:bg-red-600 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2"
                >
                  {isDeleting ? (
                    <>
                      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Deleting...
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                      Delete Note
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Compact Section Title
const SectionTitle: React.FC<{ icon: string; title: string; color?: string }> = ({ icon, title, color = 'blue' }) => {
  const colors: Record<string, string> = {
    blue: 'text-blue-600',
    emerald: 'text-emerald-600',
    purple: 'text-purple-600',
    amber: 'text-amber-600',
    slate: 'text-slate-600',
    pink: 'text-sky-600',
  };

  return (
    <div className={`flex items-center gap-1.5 ${colors[color]} text-xs font-semibold`}>
      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
      </svg>
      <span className="uppercase tracking-wide">{title}</span>
    </div>
  );
};

// Compact Data Item
const DataItem: React.FC<{ label: string; value: string | number | null | undefined; sub?: string; highlight?: boolean; mono?: boolean }> = ({
  label, value, sub, highlight, mono
}) => {
  if (!value) return null;

  return (
    <div>
      <div className="text-[10px] text-slate-500 font-medium uppercase">{label}</div>
      <div className={`text-xs font-medium mt-0.5 ${highlight ? 'text-blue-700' : 'text-slate-800'} ${mono ? 'font-mono' : ''}`}>
        {value}
        {sub && <span className="text-slate-500 font-normal ml-1">({sub})</span>}
      </div>
    </div>
  );
};

export default PatientViewPage;
