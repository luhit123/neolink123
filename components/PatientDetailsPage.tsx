import React, { useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Patient, Unit, UserRole, ObservationPatient, ObservationOutcome, ProgressNote, PatientOutcome } from '../types';
import VirtualizedPatientList from './VirtualizedPatientList';
import SimplePatientRow from './SimplePatientRow';
import DateFilter, { DateFilterValue } from './DateFilter';
import ShiftFilter, { ShiftFilterConfigs } from './ShiftFilter';
import { OutcomeFilter } from './PatientFilters';
import NicuViewSelection from './NicuViewSelection';
import DischargeSummaryModal from './DischargeSummaryModal';
import DeathCertificateModal from './DeathCertificateModal';
import { downloadDischargeSummaryPDF, previewDischargeSummaryPDF } from '../services/dischargeSummaryService';
import { db } from '../firebaseConfig';
import { doc, runTransaction, updateDoc } from 'firebase/firestore';
import { deleteMultiplePatients } from '../services/firestoreService';
import { syncPatientToSupabase } from '../services/supabaseSyncService';
import { X, Filter, Search, ChevronLeft, Users, Calendar, Clock, Stethoscope, TrendingUp, AlertCircle, Mic, Activity, ArrowDownCircle, Send, CheckCircle, UserX, Trash2 } from 'lucide-react';
import { showToast } from '../utils/toast';
import ProgressNoteForm from './ProgressNoteFormEnhanced';
import { useBackgroundSave } from '../contexts/BackgroundSaveContext';
import ReferralForm from './ReferralForm';
import {
  getCanonicalOutcome,
  getCanonicalAdmissionType,
  getPatientAdmissionDate,
  isPatientActiveDuringRange,
  isPatientAdmittedWithinRange,
  matchesAdmissionTypeFilter,
  matchesRegistryUnit,
} from '../utils/analytics';
import { getOperationalDateRange } from '../utils/dateRanges';
import { Badge, Button, Dialog, EmptyState, IconButton, Input, SegmentedControl, cn } from './ui';

interface PatientDetailsPageProps {
  patients: Patient[];
  selectedUnit: Unit;
  onBack: () => void;
  onViewDetails: (patient: Patient) => void;
  onEdit: (patient: Patient) => void;
  userRole: UserRole;
  allRoles?: UserRole[];
  observationPatients?: ObservationPatient[];
  completedObservationPatients?: ObservationPatient[]; // History of completed observations
  onLoadObservationHistory?: () => void; // Load history on demand
  loadingObservationHistory?: boolean;
  observationHistoryLoaded?: boolean;
  onConvertObservationToAdmission?: (observationPatient: ObservationPatient) => void;
  onHandoverObservation?: (observationPatient: ObservationPatient) => void;
  isLazyLoaded?: boolean;
  onLoadAllPatients?: () => void;
  institutionId?: string;
  /** Called after a bulk delete, with the ids when every one was deleted. */
  onPatientsDeleted?: (deletedIds?: string[]) => void;
  userEmail?: string;
  userName?: string;
  /** `base` is the copy the change was made from, so only real changes are saved. */
  onPatientUpdate?: (patient: Patient, base?: Patient) => void | Promise<void>;
  doctors?: string[]; // List of doctors for dropdown selection
  onShowReferrals?: () => void; // Navigate to Referral Network
  shiftStartTime?: string; // Institution's shift start time (e.g., "08:00")
  /** Older records are still loading (or failed): the list shows babies in care and recent stays meanwhile. */
  olderRecords?: 'loading' | 'error';
  onRetryOlderRecords?: () => void;
}

const PatientDetailsPage: React.FC<PatientDetailsPageProps> = ({
  patients,
  selectedUnit,
  onBack,
  onViewDetails,
  onEdit,
  userRole,
  allRoles,
  observationPatients = [],
  completedObservationPatients = [],
  onLoadObservationHistory,
  loadingObservationHistory = false,
  observationHistoryLoaded = false,
  onConvertObservationToAdmission,
  onHandoverObservation,
  isLazyLoaded = true,
  onLoadAllPatients,
  institutionId,
  onPatientsDeleted,
  userEmail = '',
  userName = '',
  onPatientUpdate,
  doctors = [],
  onShowReferrals,
  shiftStartTime = '00:00',
  olderRecords,
  onRetryOlderRecords,
}) => {
  const hasRole = (role: UserRole) => {
    return userRole === role || (allRoles && allRoles.includes(role));
  };

  // Helper function to calculate observation duration
  const calculateObservationDuration = (dateOfObservation: string) => {
    const start = new Date(dateOfObservation);
    const now = new Date();
    const diffMs = now.getTime() - start.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    if (diffHours > 0) {
      return `${diffHours}h ${diffMinutes}m`;
    }
    return `${diffMinutes}m`;
  };

  // Format observation start time (time only)
  const formatObservationTime = (dateOfObservation: string) => {
    const date = new Date(dateOfObservation);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  };

  // Format observation start date and time (full)
  const formatObservationDateTime = (dateOfObservation: string) => {
    const date = new Date(dateOfObservation);
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  };

  // Format just the date of observation
  const formatObservationDate = (dateOfObservation: string) => {
    const date = new Date(dateOfObservation);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const getShiftAwareRange = useCallback((period: string, customDates?: { startDate?: string; endDate?: string }) => {
    return getOperationalDateRange(period, shiftStartTime, customDates);
  }, [shiftStartTime]);

  // State
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ period: 'All Time' });
  const [shiftFilter, setShiftFilter] = useState<ShiftFilterConfigs>({
    enabled: false,
    startTime: '08:00',
    endTime: '20:00'
  });
  // Match the main dashboard's broader default view so current step-down patients
  // are visible immediately when users open the registry.
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('All');
  const [nicuView, setNicuView] = useState<'All' | 'Inborn' | 'Outborn'>('Inborn');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPatientIds, setSelectedPatientIds] = useState<Set<string>>(new Set());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [quickRecordPatient, setQuickRecordPatient] = useState<Patient | null>(null);
  const [showObservationSection, setShowObservationSection] = useState(true);
  const [observationView, setObservationView] = useState<'active' | 'history'>('active');

  // Action modal states
  const [showDischargeModal, setShowDischargeModal] = useState(false);
  const [dischargePatient, setDischargePatient] = useState<Patient | null>(null);
  const [dischargeViewMode, setDischargeViewMode] = useState(false); // true when viewing existing certificate
  const [showDeathCertificateModal, setShowDeathCertificateModal] = useState(false);
  const [deathCertificatePatient, setDeathCertificatePatient] = useState<Patient | null>(null);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusPatient, setStatusPatient] = useState<Patient | null>(null);
  const [pendingStatus, setPendingStatus] = useState<PatientOutcome | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [showStepDownModal, setShowStepDownModal] = useState(false);
  const [stepDownPatient, setStepDownPatient] = useState<Patient | null>(null);
  const [stepDownLocation, setStepDownLocation] = useState('');
  const [showReferModal, setShowReferModal] = useState(false);
  const [referPatient, setReferPatient] = useState<Patient | null>(null);

  // Discharge date/time state (for when status is changed to Discharged)
  const getDefaultDateTime = () => {
    const now = new Date();
    const date = now.toISOString().split('T')[0]; // YYYY-MM-DD
    const time = now.toTimeString().slice(0, 5); // HH:MM
    return { date, time };
  };
  const [dischargeDateTime, setDischargeDateTime] = useState(getDefaultDateTime());
  const [stepDownDateTime, setStepDownDateTime] = useState(getDefaultDateTime());

  const selectedDateRange = useMemo(() => {
    if (dateFilter.period === 'All Time') return null;
    if (dateFilter.period === 'Custom' && (!dateFilter.startDate || !dateFilter.endDate)) return null;

    return getShiftAwareRange(dateFilter.period, {
      startDate: dateFilter.startDate,
      endDate: dateFilter.endDate
    });
  }, [dateFilter, getShiftAwareRange]);

  // Get institution name from localStorage
  const institutionName = localStorage.getItem('collegeName') || 'Medical Institution';

  // Background save context
  const { addSavingNote, startProcessing, updateNoteStatus, updateNoteContent, setOnViewPatient, setOnViewDischarge } = useBackgroundSave();

  // Register the "Click to view" handler for saved notes
  React.useEffect(() => {
    const handleViewSavedNote = (patientId: string, noteId?: string) => {
      console.log('📋 Click to view - Patient:', patientId, 'Note:', noteId);
      // Find the patient and navigate to their details
      const patient = patients.find(p => p.id === patientId);
      if (patient) {
        onViewDetails(patient);
        // The noteId can be used to scroll to/highlight the specific note
        // For now, just opening patient details shows all notes
      }
    };

    const handleViewDischarge = (patientId: string) => {
      console.log('📄 Click to view discharge - Patient:', patientId);
      const patient = patients.find(p => p.id === patientId);
      if (patient) {
        setDischargeViewMode(true); // View mode - auto shows preview
        setDischargePatient(patient);
        setShowDischargeModal(true);
      }
    };

    setOnViewPatient(handleViewSavedNote);
    setOnViewDischarge(handleViewDischarge);

    // Cleanup on unmount
    return () => {
      setOnViewPatient(undefined);
      setOnViewDischarge(undefined);
    };
  }, [patients, onViewDetails, setOnViewPatient, setOnViewDischarge]);

  const isAdmin = hasRole(UserRole.Admin);
  const canEdit = hasRole(UserRole.Doctor) || hasRole(UserRole.Admin) || hasRole(UserRole.Nurse);

  // Status filter options with colors and icons
  // Note: Observation patients are now shown inline with Active patients, so no separate Observation tab needed
  const statusOptions: Array<{ value: OutcomeFilter; label: string }> = [
    { value: 'All', label: 'All' },
    { value: 'Admission', label: 'New' },
    { value: 'In Progress', label: 'Active' },
    { value: 'Discharged', label: 'Discharged' },
    { value: 'Deceased', label: 'Deceased' },
    { value: 'Referred', label: 'Referred' },
    { value: 'Step Down', label: 'Step down' },
  ];

  const baseUnitPatients = useMemo(() => {
    let filtered = institutionId
      ? patients.filter(p => matchesRegistryUnit(p, selectedUnit) && p.institutionId === institutionId)
      : patients.filter(p => matchesRegistryUnit(p, selectedUnit));

    if (selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) {
      if (nicuView !== 'All') {
        filtered = filtered.filter(p => matchesAdmissionTypeFilter(p, nicuView));
      } else {
        filtered = filtered.filter(p => getCanonicalAdmissionType(p) !== 'Unknown');
      }
    }

    return filtered;
  }, [patients, selectedUnit, nicuView, institutionId]);

  const admissionCohortPatients = useMemo(() => {
    let filtered = baseUnitPatients;

    if (selectedDateRange) {
      filtered = filtered.filter(p => isPatientAdmittedWithinRange(p, selectedDateRange));
    }

    if (shiftFilter.enabled && shiftFilter.startTime && shiftFilter.endTime) {
      filtered = filtered.filter(p => {
        const eventDate = getPatientAdmissionDate(p);
        if (!eventDate) return false;

        const eventTime = eventDate.getHours() * 60 + eventDate.getMinutes();
        const [startHour, startMinute] = shiftFilter.startTime.split(':').map(Number);
        const [endHour, endMinute] = shiftFilter.endTime.split(':').map(Number);
        const startTime = startHour * 60 + startMinute;
        const endTime = endHour * 60 + endMinute;

        if (startTime <= endTime) {
          return eventTime >= startTime && eventTime <= endTime;
        } else {
          return eventTime >= startTime || eventTime <= endTime;
        }
      });
    }

    return filtered;
  }, [baseUnitPatients, selectedDateRange, shiftFilter]);

  // Active/total registry view should follow "active during selected period" logic,
  // not the admission cohort used by the New Admission tab.
  const unitPatients = useMemo(() => {
    let filtered = baseUnitPatients;

    if (selectedDateRange) {
      const { startDate, endDate } = selectedDateRange;

      filtered = filtered.filter(p => {
        if (isPatientActiveDuringRange(p, { startDate, endDate })) return true;

        // Step-down patients remain under active follow-up until final discharge/readmission.
        // Keep CURRENT step-down patients visible even when their step-down date is before the selected range.
        if (p.isStepDown && getCanonicalOutcome(p) === 'Step Down') {
          const admissionDate = getPatientAdmissionDate(p);
          return !!admissionDate && admissionDate <= endDate;
        }

        return false;
      });
    }

    if (shiftFilter.enabled && shiftFilter.startTime && shiftFilter.endTime) {
      filtered = filtered.filter(p => {
        let eventDate: Date;
        const outcome = getCanonicalOutcome(p);

        if (outcome === 'Discharged' && (p.releaseDate || p.finalDischargeDate)) {
          eventDate = new Date(p.finalDischargeDate || p.releaseDate!);
        } else if (outcome === 'Step Down' && p.stepDownDate) {
          eventDate = new Date(p.stepDownDate);
        } else if (outcome === 'Referred' && p.releaseDate) {
          eventDate = new Date(p.releaseDate);
        } else if (outcome === 'Deceased' && p.releaseDate) {
          eventDate = new Date(p.releaseDate);
        } else {
          eventDate = new Date(p.admissionDateTime || p.admissionDate);
        }

        const eventTime = eventDate.getHours() * 60 + eventDate.getMinutes();
        const [startHour, startMinute] = shiftFilter.startTime.split(':').map(Number);
        const [endHour, endMinute] = shiftFilter.endTime.split(':').map(Number);
        const startTime = startHour * 60 + startMinute;
        const endTime = endHour * 60 + endMinute;

        if (startTime <= endTime) {
          return eventTime >= startTime && eventTime <= endTime;
        } else {
          return eventTime >= startTime || eventTime <= endTime;
        }
      });
    }

    return filtered;
  }, [baseUnitPatients, selectedDateRange, shiftFilter]);

  const filteredPatients = useMemo(() => {
    let filtered = unitPatients;
    const outcomeOf = (patient: Patient) => getCanonicalOutcome(patient);

    if (outcomeFilter !== 'All') {
      if (outcomeFilter === 'Admission') {
        filtered = selectedDateRange
          ? admissionCohortPatients
          : baseUnitPatients.filter(p => isPatientAdmittedWithinRange(p, getShiftAwareRange('Today')));
      } else if (outcomeFilter === 'In Progress') {
        // In Progress includes patients with no outcome, empty outcome, or explicit 'In Progress'
        filtered = filtered.filter(p => outcomeOf(p) === 'In Progress');
      } else {
        filtered = filtered.filter(p => outcomeOf(p) === outcomeFilter);
      }
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(p =>
        p.name.toLowerCase().includes(query) ||
        p.diagnosis?.toLowerCase().includes(query) ||
        p.id?.toLowerCase().includes(query) ||
        p.ntid?.toLowerCase().includes(query)
      );
    }

    return filtered;
  }, [unitPatients, outcomeFilter, searchQuery, selectedDateRange, admissionCohortPatients, baseUnitPatients, getShiftAwareRange]);

  const baseObservationPatients = useMemo(() => {
    let filtered = institutionId
      ? observationPatients.filter(p => p.unit === selectedUnit && p.institutionId === institutionId)
      : observationPatients.filter(p => p.unit === selectedUnit);

    if (selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) {
      if (nicuView !== 'All') {
        filtered = filtered.filter(p => matchesAdmissionTypeFilter(p as unknown as Partial<Patient>, nicuView));
      } else {
        filtered = filtered.filter(p => {
          const normalized = String(p.admissionType || '').trim().toLowerCase();
          return normalized.includes('inborn') || normalized.includes('outborn');
        });
      }
    }

    return filtered;
  }, [observationPatients, selectedUnit, nicuView, institutionId]);

  // Filter active observations based on date, shift, and search filters
  const filteredActiveObservations = useMemo(() => {
    let filtered = baseObservationPatients;

    if (dateFilter.period !== 'All Time') {
      const { startDate, endDate } = getShiftAwareRange(dateFilter.period, {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });

      filtered = filtered.filter(obs => {
        const eventDate = new Date(obs.dateOfObservation);
        return eventDate >= startDate && eventDate <= endDate;
      });
    }

    if (shiftFilter.enabled && shiftFilter.startTime && shiftFilter.endTime) {
      filtered = filtered.filter(obs => {
        const eventDate = new Date(obs.dateOfObservation);

        const eventTime = eventDate.getHours() * 60 + eventDate.getMinutes();
        const [startHour, startMinute] = shiftFilter.startTime.split(':').map(Number);
        const [endHour, endMinute] = shiftFilter.endTime.split(':').map(Number);
        const startTime = startHour * 60 + startMinute;
        const endTime = endHour * 60 + endMinute;

        if (startTime <= endTime) {
          return eventTime >= startTime && eventTime <= endTime;
        } else {
          return eventTime >= startTime || eventTime <= endTime;
        }
      });
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(obs =>
        obs.babyName.toLowerCase().includes(query) ||
        obs.motherName.toLowerCase().includes(query) ||
        obs.reasonForObservation?.toLowerCase().includes(query)
      );
    }

    return filtered;
  }, [baseObservationPatients, dateFilter, shiftFilter, searchQuery]);

  const stats = useMemo(() => {
    const outcomeOf = (patient: Patient) => getCanonicalOutcome(patient);

    const total = unitPatients.length;
    const deceased = unitPatients.filter(p => outcomeOf(p) === 'Deceased').length;
    const discharged = unitPatients.filter(p => outcomeOf(p) === 'Discharged').length;
    const referred = unitPatients.filter(p => outcomeOf(p) === 'Referred').length;
    // In Progress includes patients with no outcome, empty outcome, or explicit 'In Progress'
    const inProgressAdmitted = unitPatients.filter(p => outcomeOf(p) === 'In Progress').length;
    const stepDown = unitPatients.filter(p => outcomeOf(p) === 'Step Down').length;

    // Observation patients remain separate from admission/outcome cohorts,
    // but are included in operational "Active" headline count.
    const observation = filteredActiveObservations.length;
    const inProgress = inProgressAdmitted + observation;

    // For a selected month/custom period, "New Admission" should reflect the
    // visible admission cohort. For All Time, retain the shift-aware "Today" count.
    const admission = selectedDateRange
      ? admissionCohortPatients.length
      : baseUnitPatients.filter(p => isPatientAdmittedWithinRange(p, getShiftAwareRange('Today'))).length;

    return {
      all: total,
      total,
      totalAdmitted: total,
      deceased,
      discharged,
      referred,
      inProgress,
      inProgressAdmitted,
      observation,
      stepDown,
      admission
    };
  }, [unitPatients, filteredActiveObservations, selectedDateRange, admissionCohortPatients, baseUnitPatients, getShiftAwareRange]);

  // Filter observation history based on date and shift filters
  const filteredObservationHistory = useMemo(() => {
    let filtered = completedObservationPatients;

    // Apply date filter
    if (dateFilter.period !== 'All Time') {
      const { startDate, endDate } = getShiftAwareRange(dateFilter.period, {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });

      filtered = filtered.filter(obs => {
        // Use dischargedAt for completed observations, or dateOfObservation as fallback
        const eventDate = obs.dischargedAt
          ? new Date(obs.dischargedAt)
          : new Date(obs.dateOfObservation);
        return eventDate >= startDate && eventDate <= endDate;
      });
    }

    // Apply shift filter
    if (shiftFilter.enabled && shiftFilter.startTime && shiftFilter.endTime) {
      filtered = filtered.filter(obs => {
        const eventDate = obs.dischargedAt
          ? new Date(obs.dischargedAt)
          : new Date(obs.dateOfObservation);

        const eventTime = eventDate.getHours() * 60 + eventDate.getMinutes();
        const [startHour, startMinute] = shiftFilter.startTime.split(':').map(Number);
        const [endHour, endMinute] = shiftFilter.endTime.split(':').map(Number);
        const startTime = startHour * 60 + startMinute;
        const endTime = endHour * 60 + endMinute;

        if (startTime <= endTime) {
          return eventTime >= startTime && eventTime <= endTime;
        } else {
          return eventTime >= startTime || eventTime <= endTime;
        }
      });
    }

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(obs =>
        obs.babyName.toLowerCase().includes(query) ||
        obs.motherName.toLowerCase().includes(query) ||
        obs.reasonForObservation?.toLowerCase().includes(query)
      );
    }

    return filtered;
  }, [completedObservationPatients, dateFilter, shiftFilter, searchQuery]);

  // Quick record handlers
  const handleQuickRecord = useCallback((patient: Patient) => {
    setQuickRecordPatient(patient);
  }, []);

  const handleQuickRecordSave = useCallback((note: ProgressNote) => {
    if (!quickRecordPatient) return;

    const updatedNotes = [...(quickRecordPatient.progressNotes || []), note];
    const updatedPatient = { ...quickRecordPatient, progressNotes: updatedNotes };

    if (onPatientUpdate) {
      onPatientUpdate(updatedPatient, quickRecordPatient);
    }
    setQuickRecordPatient(null);
  }, [quickRecordPatient, onPatientUpdate]);

  const handleQuickRecordBackgroundSave = useCallback(async (patientId: string, note: ProgressNote) => {
    if (!quickRecordPatient) return;

    const saveId = addSavingNote(patientId, quickRecordPatient.name, note);

    // Close modal immediately
    setQuickRecordPatient(null);

    try {
      const updatedNotes = [...(quickRecordPatient.progressNotes || []), note];
      const updatedPatient = { ...quickRecordPatient, progressNotes: updatedNotes };

      if (onPatientUpdate) {
        await onPatientUpdate(updatedPatient, quickRecordPatient);
      }
      updateNoteStatus(saveId, 'saved');
    } catch (err) {
      console.error('Background save failed:', err);
      updateNoteStatus(saveId, 'error', (err as Error).message);
    }
  }, [quickRecordPatient, addSavingNote, updateNoteStatus, onPatientUpdate]);

  // Handler for immediate indicator when Done is clicked.
  const handleProcessingStart = useCallback((patientId: string, patientName: string): string => {
    console.log('📤 Processing started for:', patientName);
    // This shows indicator immediately when Done is clicked
    // Modal close is handled by VoiceClinicalNote via onCancel()
    const saveId = startProcessing(patientId, patientName);
    return saveId;
  }, [startProcessing]);

  // Handler for when clinical AI processing completes.
  const handleProcessingComplete = useCallback(async (saveId: string, patientId: string, note: ProgressNote) => {
    console.log('✅ Processing complete, saving note for patient:', patientId);

    // Update indicator to "saving" status
    updateNoteStatus(saveId, 'saving');
    updateNoteContent(saveId, note);

    try {
      const patientRef = doc(db, 'patients', patientId);
      const updatedPatient = await runTransaction(db, async (transaction) => {
        const patientSnapshot = await transaction.get(patientRef);
        if (!patientSnapshot.exists()) {
          throw new Error('Patient record no longer exists');
        }

        const latestPatient = { id: patientId, ...patientSnapshot.data() } as Patient;
        const existingNotes = latestPatient.progressNotes || [];
        // The note id makes retries idempotent and prevents duplicate saves when
        // mobile networks retry the completion callback.
        const alreadySaved = Boolean(note.id && existingNotes.some(existing => existing.id === note.id));
        if (alreadySaved) return latestPatient;

        const updatedNotes = [...existingNotes, note];
        const now = new Date().toISOString();
        const updateData = {
          progressNotes: updatedNotes,
          metadata: {
            ...latestPatient.metadata,
            lastUpdatedBy: userEmail || userName || 'unknown',
            lastUpdatedAt: now
          }
        };
        transaction.update(patientRef, updateData);
        return {
          ...latestPatient,
          progressNotes: updatedNotes,
          metadata: updateData.metadata,
        };
      });

      // The app's Firestore listener updates local patient state. Avoid calling
      // onPatientUpdate here because that callback writes the entire patient a
      // second time and can overwrite a concurrent clinician's note.
      if (institutionId) {
        syncPatientToSupabase(patientId, updatedPatient, institutionId)
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      updateNoteStatus(saveId, 'saved');
      showToast('success', '✅ Clinical note saved!');
    } catch (err) {
      console.error('Save failed:', err);
      updateNoteStatus(saveId, 'error', (err as Error).message);
    }
  }, [updateNoteStatus, updateNoteContent, userEmail, userName, institutionId]);

  // Handler for processing errors
  const handleProcessingError = useCallback((saveId: string, error: string) => {
    console.error('❌ Processing failed:', error);
    updateNoteStatus(saveId, 'error', error);
  }, [updateNoteStatus]);

  const togglePatientSelection = (patientId: string) => {
    setSelectedPatientIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(patientId)) {
        newSet.delete(patientId);
      } else {
        newSet.add(patientId);
      }
      return newSet;
    });
  };

  const selectAllFiltered = () => {
    const allIds = new Set(filteredPatients.map(p => p.id));
    setSelectedPatientIds(allIds);
  };

  const clearSelection = () => {
    setSelectedPatientIds(new Set());
  };

  const handleDeleteSelected = async () => {
    if (!institutionId || selectedPatientIds.size === 0) return;

    setIsDeleting(true);
    try {
      const requestedIds = Array.from(selectedPatientIds);
      const result = await deleteMultiplePatients(institutionId, requestedIds);

      if (result.failed > 0) {
        alert(`Deleted ${result.success} patients. Failed to delete ${result.failed} patients.`);
      } else {
        alert(`Successfully deleted ${result.success} patients.`);
      }

      setSelectedPatientIds(new Set());
      setSelectionMode(false);
      setShowDeleteConfirm(false);

      if (onPatientsDeleted) {
        onPatientsDeleted(result.failed === 0 ? requestedIds : undefined);
      }
    } catch (error) {
      console.error('Error deleting patients:', error);
      alert('Failed to delete patients. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Inborn / Outborn sits in the header, so it doesn't count as a hidden filter.
  const hasActiveFilters = dateFilter.period !== 'All Time' || shiftFilter.enabled;

  // Action Menu Handlers
  const handleUpdateStatus = useCallback(async (patient: Patient, status: PatientOutcome) => {
    // CHECK: If patient is currently Discharged and trying to revert to In Progress
    // Only allow within 24 hours of discharge
    if (patient.outcome === 'Discharged' && status === 'In Progress') {
      const dischargeDate = patient.releaseDate || patient.finalDischargeDate;
      if (dischargeDate) {
        const dischargTime = new Date(dischargeDate).getTime();
        const now = Date.now();
        const hoursSinceDischarge = (now - dischargTime) / (1000 * 60 * 60);

        if (hoursSinceDischarge > 24) {
          showToast('error', 'Cannot revert discharge after 24 hours. Please create a new admission if needed.');
          return;
        }
      }
    }

    // CHECK: If patient is Deceased, cannot change status
    if (patient.outcome === 'Deceased') {
      showToast('error', 'Cannot change status of a deceased patient.');
      return;
    }

    // For Discharged or Deceased - show polite confirmation modal
    // (Discharged status now also goes through the modal for confirmation)
    setStatusPatient(patient);
    setPendingStatus(status);
    // Reset discharge date/time to current when opening modal
    if (status === 'Discharged') {
      setDischargeDateTime(getDefaultDateTime());
    }
    setShowStatusModal(true);
  }, [onPatientUpdate, startProcessing, updateNoteStatus]);

  const confirmStatusUpdate = useCallback(async () => {
    if (!statusPatient || !pendingStatus) return;

    setIsUpdatingStatus(true);
    try {
      const now = new Date().toISOString();
      // For Discharged, use user-selected date/time; for others, use current time
      const selectedDischargeDateTime = pendingStatus === 'Discharged'
        ? new Date(`${dischargeDateTime.date}T${dischargeDateTime.time}:00`).toISOString()
        : now;

      const updateData: Partial<Patient> = {
        outcome: pendingStatus,
        isStepDown: pendingStatus === 'Step Down',
        metadata: {
          ...statusPatient.metadata,
          lastUpdatedBy: userEmail || userName || 'unknown',
          lastUpdatedAt: now
        }
      };

      // Set release date for Discharged, Deceased, and Referred
      if (['Discharged', 'Deceased', 'Referred'].includes(pendingStatus)) {
        updateData.releaseDate = pendingStatus === 'Discharged' ? selectedDischargeDateTime : now;
      }

      // Set final discharge date for Discharged (using user-selected date/time)
      if (pendingStatus === 'Discharged') {
        updateData.finalDischargeDate = selectedDischargeDateTime;
      }

      // Set step down date
      if (pendingStatus === 'Step Down') {
        updateData.stepDownDate = now;
        updateData.stepDownFrom = statusPatient.unit;
      }

      // Set death date for Deceased
      if (pendingStatus === 'Deceased') {
        updateData.dateOfDeath = now;
      }

      const patientRef = doc(db, 'patients', statusPatient.id);
      await updateDoc(patientRef, updateData);

      const updatedPatient = { ...statusPatient, ...updateData };

      // Sync to Supabase (background, non-blocking)
      if (institutionId) {
        syncPatientToSupabase(statusPatient.id, updatedPatient as Patient, institutionId)
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      if (onPatientUpdate) {
        onPatientUpdate(updatedPatient);
      }

      setShowStatusModal(false);

      // For Discharged - open discharge certificate modal
      if (pendingStatus === 'Discharged') {
        showToast('success', 'Patient marked as discharged. Please complete the discharge summary.');
        setDischargeViewMode(false);
        setDischargePatient(updatedPatient);
        setShowDischargeModal(true);
      }
      // For Deceased - open death certificate modal
      else if (pendingStatus === 'Deceased') {
        showToast('success', 'Patient marked as deceased. Please complete the death certificate.');
        setDeathCertificatePatient(updatedPatient);
        setShowDeathCertificateModal(true);
      }
      // For Referred - open referral form to create proper referral document
      else if (pendingStatus === 'Referred') {
        showToast('info', 'Please complete the referral form to send this patient.');
        // Revert the status temporarily - ReferralForm will set it properly
        await updateDoc(patientRef, {
          outcome: statusPatient.outcome,
          releaseDate: null,
          metadata: {
            ...statusPatient.metadata,
            lastUpdatedBy: userEmail || userName || 'unknown',
            lastUpdatedAt: now
          }
        });
        setReferPatient(statusPatient);
        setShowReferModal(true);
      }
      else {
        showToast('success', `Patient status updated to ${pendingStatus}`);
      }

      setStatusPatient(null);
      setPendingStatus(null);
    } catch (error) {
      console.error('Error updating status:', error);
      showToast('error', 'Failed to update patient status');
    } finally {
      setIsUpdatingStatus(false);
    }
  }, [statusPatient, pendingStatus, onPatientUpdate, userEmail, userName, institutionId, dischargeDateTime]);

  // For active patients - generate discharge summary (called when status is changed to Discharged)
  const handleGenerateDischarge = useCallback((patient: Patient) => {
    setDischargeViewMode(false);
    setDischargePatient(patient);
    setShowDischargeModal(true);
  }, []);

  // For already discharged patients - view/download existing certificate
  const handleViewDischargeCertificate = useCallback((patient: Patient) => {
    setDischargeViewMode(true); // View mode - auto shows preview
    setDischargePatient(patient);
    setShowDischargeModal(true);
  }, []);

  // Direct preview for discharged patients with saved discharge
  const handlePreviewDischarge = useCallback(async (patient: Patient) => {
    if (!patient.savedDischargeSummary) {
      showToast('warning', 'No saved discharge summary found');
      return;
    }

    try {
      const url = await previewDischargeSummaryPDF(patient.savedDischargeSummary, patient);
      // Open in new tab for preview
      window.open(url, '_blank');
    } catch (error) {
      console.error('Error previewing discharge:', error);
      showToast('error', 'Failed to preview discharge certificate');
    }
  }, []);

  // Direct download for discharged patients with saved discharge
  const handleDownloadDischarge = useCallback(async (patient: Patient) => {
    if (!patient.savedDischargeSummary) {
      showToast('warning', 'No saved discharge summary found');
      return;
    }

    try {
      await downloadDischargeSummaryPDF(patient.savedDischargeSummary, patient);
      showToast('success', 'Discharge certificate downloaded');
    } catch (error) {
      console.error('Error downloading discharge:', error);
      showToast('error', 'Failed to download discharge certificate');
    }
  }, []);

  const handleStepDown = useCallback((patient: Patient) => {
    setStepDownPatient(patient);
    setStepDownLocation('');
    setStepDownDateTime(getDefaultDateTime()); // Reset to current time
    setShowStepDownModal(true);
  }, []);

  const confirmStepDown = useCallback(async () => {
    if (!stepDownPatient) return;

    setIsUpdatingStatus(true);
    try {
      const now = new Date().toISOString();
      // Use user-selected step down date/time
      const selectedStepDownDateTime = new Date(`${stepDownDateTime.date}T${stepDownDateTime.time}:00`).toISOString();
      const updateData: Partial<Patient> = {
        outcome: 'Step Down',
        isStepDown: true,
        stepDownDate: selectedStepDownDateTime,
        stepDownFrom: stepDownPatient.unit,
        stepDownLocation: stepDownLocation || undefined,
        stepDownBy: userEmail || userName || 'unknown',
        metadata: {
          ...stepDownPatient.metadata,
          lastUpdatedBy: userEmail || userName || 'unknown',
          lastUpdatedAt: now
        }
      };

      const patientRef = doc(db, 'patients', stepDownPatient.id);
      await updateDoc(patientRef, updateData);

      const updatedPatient = { ...stepDownPatient, ...updateData };

      // Sync to Supabase (background, non-blocking)
      if (institutionId) {
        syncPatientToSupabase(stepDownPatient.id, updatedPatient as Patient, institutionId)
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      if (onPatientUpdate) {
        onPatientUpdate(updatedPatient);
      }

      showToast('success', 'Patient stepped down successfully');
      setShowStepDownModal(false);
      setStepDownPatient(null);
      setStepDownLocation('');
    } catch (error) {
      console.error('Error stepping down patient:', error);
      showToast('error', 'Failed to step down patient');
    } finally {
      setIsUpdatingStatus(false);
    }
  }, [stepDownPatient, stepDownLocation, stepDownDateTime, onPatientUpdate, userEmail, userName, institutionId]);

  const handleRefer = useCallback((patient: Patient) => {
    setReferPatient(patient);
    setShowReferModal(true);
  }, []);

  const handleReferralSuccess = useCallback(() => {
    // Reload patients or update the list
    if (onPatientUpdate && referPatient) {
      // The patient status will be updated by ReferralForm
      const updatedPatient = { ...referPatient, outcome: 'Referred' as PatientOutcome };
      onPatientUpdate(updatedPatient, referPatient);
    }
    setShowReferModal(false);
    setReferPatient(null);
    showToast('success', 'Patient referral sent successfully');
  }, [referPatient, onPatientUpdate]);

  const handleDeathCertificate = useCallback((patient: Patient) => {
    setDeathCertificatePatient(patient);
    setShowDeathCertificateModal(true);
  }, []);

  const statusCount = (value: OutcomeFilter) => {
    switch (value) {
      case 'All': return stats.all;
      case 'Admission': return stats.admission;
      case 'In Progress': return stats.inProgress;
      case 'Discharged': return stats.discharged;
      case 'Deceased': return stats.deceased;
      case 'Referred': return stats.referred;
      case 'Step Down': return stats.stepDown;
      default: return 0;
    }
  };

  const resetFilters = () => {
    setDateFilter({ period: 'All Time' });
    setShiftFilter({ enabled: false, startTime: '08:00', endTime: '20:00' });
  };

  const isNeonatal = selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU;

  const summary = (
    <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">
      {[
        { label: 'Total', value: stats.total, dot: 'bg-slate-400' },
        { label: 'Active', value: stats.inProgress, dot: 'bg-primary-600' },
        { label: 'Discharged', value: stats.discharged, dot: 'bg-success-500' },
        { label: 'Deceased', value: stats.deceased, dot: 'bg-slate-800' },
        { label: 'Referred', value: stats.referred, dot: 'bg-warning-500' },
        { label: 'Step down', value: stats.stepDown, dot: 'bg-teal-500' },
      ].map((item) => (
        <div key={item.label} className="bg-white px-3 py-2.5">
          <dt className="flex items-center gap-1.5 text-xs text-ink-muted">
            <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', item.dot)} />
            {item.label}
          </dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );

  const filterFields = (
    <div className="space-y-5">
      <div>
        <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink">
          <Calendar className="h-4 w-4 text-ink-subtle" aria-hidden="true" /> Admitted
        </p>
        <DateFilter value={dateFilter} onChange={setDateFilter} />
      </div>
      <div>
        <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink">
          <Clock className="h-4 w-4 text-ink-subtle" aria-hidden="true" /> Shift
        </p>
        <ShiftFilter onFilterChange={setShiftFilter} />
      </div>
    </div>
  );

  return (
    <div className="min-h-[calc(var(--screen-h)-8rem)] bg-canvas lg:min-h-screen">
      {/* Header */}
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 lg:px-8 lg:py-4">
          <div className="flex items-center gap-2">
            <IconButton label="Back" onClick={onBack} className="-ml-2 shrink-0">
              <ChevronLeft className="h-5 w-5" />
            </IconButton>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-lg font-semibold text-ink sm:text-xl">Patients</h1>
                <Badge tone="primary">{selectedUnit === Unit.NICU ? 'NICU' : selectedUnit === Unit.PICU ? 'PICU' : selectedUnit === Unit.SNCU ? 'SNCU' : selectedUnit}</Badge>
              </div>
              <p className="truncate text-sm text-ink-muted">
                {`${filteredPatients.length} of ${unitPatients.length} patients`}
                {(outcomeFilter === 'In Progress' || outcomeFilter === 'All') && filteredActiveObservations.length > 0
                  ? ` · ${filteredActiveObservations.length} under observation`
                  : ''}
              </p>
              {olderRecords === 'loading' && (
                <p role="status" className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-subtle">
                  <span aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-line border-t-primary-600" />
                  Loading older records…
                </p>
              )}
              {olderRecords === 'error' && (
                <p role="alert" className="mt-0.5 text-xs text-warning-700">
                  Older records could not be loaded.{' '}
                  {onRetryOlderRecords && (
                    <button type="button" onClick={onRetryOlderRecords} className="font-medium underline underline-offset-2">Try again</button>
                  )}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <IconButton
                label={hasActiveFilters ? 'Filters (some on)' : 'Filters'}
                onClick={() => setShowFilterDrawer(true)}
                className={cn('relative lg:hidden', hasActiveFilters && 'bg-primary-50 text-primary-700')}
              >
                <Filter className="h-5 w-5" />
                {hasActiveFilters && <span aria-hidden="true" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary-600 ring-2 ring-white" />}
              </IconButton>
              {isAdmin && institutionId && !selectionMode && (
                <Button variant="ghost" size="sm" onClick={() => setSelectionMode(true)} className="h-11 text-ink-muted hover:text-critical-700">
                  <Trash2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Delete records</span>
                </Button>
              )}
            </div>
          </div>
          {isNeonatal && (
            <SegmentedControl
              ariaLabel="Admission type"
              value={nicuView}
              onChange={(view) => setNicuView(view as 'All' | 'Inborn' | 'Outborn')}
              options={[
                { value: 'Inborn', label: 'Inborn' },
                { value: 'Outborn', label: 'Outborn' },
                { value: 'All', label: 'All' },
              ]}
              className="self-start"
            />
          )}
        </div>
      </header>

      {/* Bulk delete toolbar */}
      {selectionMode && (
        <div className="border-b border-critical-200 bg-critical-50">
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <IconButton label="Stop selecting" onClick={() => { setSelectionMode(false); clearSelection(); }}>
                <X className="h-5 w-5" />
              </IconButton>
              <span className="text-sm font-semibold text-critical-800">{selectedPatientIds.size} selected</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={selectAllFiltered}>Select all ({filteredPatients.length})</Button>
              {selectedPatientIds.size > 0 && (
                <>
                  <Button size="sm" variant="ghost" onClick={clearSelection}>Clear</Button>
                  <Button size="sm" variant="danger" onClick={() => setShowDeleteConfirm(true)}>Delete selected</Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-[1440px] lg:gap-6 lg:px-8 lg:py-6">
        {/* Desktop filters */}
        <aside className="hidden w-72 shrink-0 lg:block" aria-label="Summary and filters">
          <div className="sticky top-6 space-y-5">
            {summary}
            <div className="rounded-xl border border-line bg-white p-4">
              <h2 className="mb-4 text-sm font-semibold text-ink">Filters</h2>
              {filterFields}
              {hasActiveFilters && (
                <Button variant="ghost" size="sm" fullWidth className="mt-4" onClick={resetFilters}>Clear filters</Button>
              )}
            </div>
          </div>
        </aside>

        {/* Patient list */}
        <main className="min-w-0 flex-1">
          <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 space-y-3 border-b border-line bg-white/95 px-4 py-3 backdrop-blur sm:px-6 lg:static lg:rounded-t-xl lg:border lg:px-4">
            <div className="relative">
              <label htmlFor="registry-search" className="sr-only">Search patients</label>
              <Input
                id="registry-search"
                type="search"
                placeholder="Search by name, mother, or ID"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                leadingIcon={<Search className="h-4 w-4" />}
                className="pr-11"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-subtle hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <SegmentedControl
              ariaLabel="Patient status"
              size="sm"
              fullWidth
              value={outcomeFilter}
              onChange={(value) => setOutcomeFilter(value as OutcomeFilter)}
              options={statusOptions.map((status) => ({ value: status.value, label: status.label, count: statusCount(status.value) }))}
            />
          </div>

          {isLazyLoaded && onLoadAllPatients && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-200 bg-warning-50 px-4 py-2.5 sm:px-6 lg:border-x lg:px-4">
              <span className="flex items-center gap-2 text-sm text-warning-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Showing the latest {patients.length} patients
              </span>
              <Button size="sm" variant="secondary" onClick={onLoadAllPatients}>Load all</Button>
            </div>
          )}

          <div className="bg-white lg:rounded-b-xl lg:border lg:border-t-0 lg:border-line lg:overflow-hidden">
            {filteredPatients.length > 0 || ((outcomeFilter === 'In Progress' || outcomeFilter === 'All') && filteredActiveObservations.length > 0) ? (
              <>
                {(outcomeFilter === 'In Progress' || outcomeFilter === 'All') && filteredActiveObservations.length > 0 && (
                  <ul className="divide-y divide-warning-100 border-b border-warning-200 bg-warning-50/60">
                    {filteredActiveObservations.map((obs) => (
                      <li key={obs.id} className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-4">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning-100 text-warning-800">
                          <Clock className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-semibold text-ink">{obs.babyName}</p>
                            <Badge tone="warning">Observation</Badge>
                          </div>
                          <p className="truncate text-xs text-ink-muted">
                            Mother: {obs.motherName} · {formatObservationDateTime(obs.dateOfObservation)} · {calculateObservationDuration(obs.dateOfObservation)}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Button size="sm" onClick={() => onConvertObservationToAdmission?.(obs)}>Admit</Button>
                          <Button size="sm" variant="secondary" onClick={() => onHandoverObservation?.(obs)}>Hand over</Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {filteredPatients.length > 0 && (
                  <div>
                    {filteredPatients.map((patient) => (
                      <SimplePatientRow
                        key={patient.id}
                        patient={patient}
                        onClick={() => selectionMode && togglePatientSelection ? togglePatientSelection(patient.id) : onViewDetails(patient)}
                        onQuickRecord={canEdit ? handleQuickRecord : undefined}
                        onUpdateStatus={canEdit ? handleUpdateStatus : undefined}
                        onGenerateDischarge={canEdit ? handleGenerateDischarge : undefined}
                        onViewDischargeCertificate={handleViewDischargeCertificate}
                        onPreviewDischarge={handlePreviewDischarge}
                        onDownloadDischarge={handleDownloadDischarge}
                        onDeathCertificate={canEdit ? handleDeathCertificate : undefined}
                        onStepDown={canEdit ? handleStepDown : undefined}
                        onRefer={canEdit ? handleRefer : undefined}
                        selectionMode={selectionMode}
                        isSelected={selectedPatientIds?.has(patient.id)}
                        onToggleSelection={togglePatientSelection}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                className="py-16"
                icon={<Users className="h-6 w-6" />}
                title="No patients found"
                description={searchQuery
                  ? `Nothing matches "${searchQuery}".`
                  : outcomeFilter !== 'All'
                    ? `No ${statusOptions.find((o) => o.value === outcomeFilter)?.label.toLowerCase() ?? ''} patients for these filters.`
                    : 'No patients in this unit for these filters.'}
                action={(outcomeFilter !== 'In Progress' || searchQuery || hasActiveFilters) ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setOutcomeFilter('All');
                      setSearchQuery('');
                      resetFilters();
                    }}
                  >
                    Clear search and filters
                  </Button>
                ) : undefined}
              />
            )}
          </div>
        </main>
      </div>

      {/* Phone filters */}
      <Dialog
        open={showFilterDrawer}
        onClose={() => setShowFilterDrawer(false)}
        title="Filters"
        footer={
          <>
            {hasActiveFilters && (
              <Button variant="ghost" onClick={() => { resetFilters(); setShowFilterDrawer(false); }}>Clear filters</Button>
            )}
            <Button onClick={() => setShowFilterDrawer(false)}>Show {filteredPatients.length} patients</Button>
          </>
        }
      >
        <div className="space-y-5 p-5">
          {summary}
          {filterFields}
        </div>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={() => !isDeleting && setShowDeleteConfirm(false)}
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="p-3 bg-red-100 rounded-full">
                  <AlertCircle className="w-6 h-6 text-red-600" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Confirm Deletion</h3>
                  <p className="text-sm text-slate-500">This action cannot be undone</p>
                </div>
              </div>

              <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
                <p className="text-red-800 font-medium text-sm">
                  You are about to permanently delete <span className="font-bold">{selectedPatientIds.size}</span> patient record{selectedPatientIds.size !== 1 ? 's' : ''}.
                </p>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  disabled={isDeleting}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteSelected}
                  disabled={isDeleting}
                  className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    `Delete ${selectedPatientIds.size}`
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Record Modal */}
      <AnimatePresence>
        {quickRecordPatient && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[70] p-0 md:p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25 }}
              className="bg-white rounded-t-3xl md:rounded-3xl shadow-2xl w-full md:max-w-4xl h-full md:h-auto md:max-h-[90vh] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-teal-500 to-emerald-600 px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-white/20 rounded-xl">
                    <Mic className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Quick Voice Note</h3>
                    <p className="text-xs text-white/80">{quickRecordPatient.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setQuickRecordPatient(null)}
                  className="p-2 hover:bg-white/20 rounded-xl transition-colors"
                >
                  <X className="w-5 h-5 text-white" />
                </button>
              </div>

              {/* Content */}
              <div className="overflow-y-auto h-[calc(var(--screen-h)-60px)] md:max-h-[calc(90vh-80px)] p-2 md:p-4">
                <ProgressNoteForm
                  onSave={handleQuickRecordSave}
                  onCancel={() => setQuickRecordPatient(null)}
                  onBackgroundSave={handleQuickRecordBackgroundSave}
                  onProcessingStart={handleProcessingStart}
                  onProcessingComplete={handleProcessingComplete}
                  onProcessingError={handleProcessingError}
                  onUpdatePatient={(updatedPatient) => {
                    // Only update parent - don't call setQuickRecordPatient here
                    // as it causes the modal to reopen after saving
                    if (onPatientUpdate) {
                      onPatientUpdate(updatedPatient);
                    }
                  }}
                  userEmail={userEmail}
                  userName={userName}
                  patient={quickRecordPatient}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Status Update Confirmation Modal */}
      <AnimatePresence>
        {showStatusModal && statusPatient && pendingStatus && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={() => !isUpdatingStatus && setShowStatusModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className={`p-3 rounded-full ${pendingStatus === 'Deceased' ? 'bg-red-100' :
                  pendingStatus === 'Discharged' ? 'bg-green-100' :
                    pendingStatus === 'Step Down' ? 'bg-amber-100' :
                      pendingStatus === 'Referred' ? 'bg-purple-100' : 'bg-blue-100'
                  }`}>
                  {pendingStatus === 'Deceased' ? <UserX className="w-6 h-6 text-red-600" /> :
                    pendingStatus === 'Discharged' ? <CheckCircle className="w-6 h-6 text-green-600" /> :
                      pendingStatus === 'Step Down' ? <ArrowDownCircle className="w-6 h-6 text-amber-600" /> :
                        pendingStatus === 'Referred' ? <Send className="w-6 h-6 text-purple-600" /> :
                          <Activity className="w-6 h-6 text-blue-600" />}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Update Patient Status</h3>
                  <p className="text-sm text-slate-500">{statusPatient.name}</p>
                </div>
              </div>

              <div className={`rounded-lg p-4 mb-6 ${pendingStatus === 'Deceased' ? 'bg-red-50 border border-red-200' :
                pendingStatus === 'Discharged' ? 'bg-green-50 border border-green-200' :
                  pendingStatus === 'Step Down' ? 'bg-amber-50 border border-amber-200' :
                    pendingStatus === 'Referred' ? 'bg-purple-50 border border-purple-200' : 'bg-blue-50 border border-blue-200'
                }`}>
                {pendingStatus === 'Discharged' ? (
                  <div className="space-y-3">
                    <p className="font-medium text-sm text-green-800">
                      Are you sure you want to discharge <span className="font-bold">{statusPatient.name}</span>?
                    </p>
                    <p className="text-xs text-green-700">
                      This will mark the baby as discharged and you will be asked to complete the discharge summary.
                    </p>
                    {/* Discharge Date & Time Selection */}
                    <div className="pt-2 border-t border-green-200">
                      <label className="block text-xs font-semibold text-green-800 mb-2">
                        📅 Discharge Date & Time
                      </label>
                      <div className="flex gap-2 items-center">
                        <input
                          type="date"
                          value={dischargeDateTime.date}
                          onChange={(e) => setDischargeDateTime(prev => ({ ...prev, date: e.target.value }))}
                          className="flex-1 px-3 py-2 text-sm border border-green-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                        <input
                          type="time"
                          value={dischargeDateTime.time}
                          onChange={(e) => setDischargeDateTime(prev => ({ ...prev, time: e.target.value }))}
                          className="px-3 py-2 text-sm border border-green-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                        <button
                          type="button"
                          onClick={() => setDischargeDateTime(getDefaultDateTime())}
                          className="px-3 py-2 text-xs bg-green-100 hover:bg-green-200 text-green-700 rounded-lg font-semibold transition-colors"
                          title="Reset to current time"
                        >
                          Now
                        </button>
                      </div>
                      <p className="text-xs text-green-600 mt-1">
                        This date/time will be used across all analytics and reports.
                      </p>
                    </div>
                  </div>
                ) : pendingStatus === 'Deceased' ? (
                  <div className="space-y-2">
                    <p className="font-medium text-sm text-red-800">
                      We are sorry to hear this. Are you confirming that <span className="font-bold">{statusPatient.name}</span> has passed away?
                    </p>
                    <p className="text-xs text-red-700">
                      You will be asked to complete the death certificate (MCCD Form 4).
                    </p>
                  </div>
                ) : (
                  <p className={`font-medium text-sm ${pendingStatus === 'Step Down' ? 'text-amber-800' :
                    pendingStatus === 'Referred' ? 'text-purple-800' : 'text-blue-800'
                    }`}>
                    Change status from <span className="font-bold">{statusPatient.outcome}</span> to <span className="font-bold">{pendingStatus}</span>?
                  </p>
                )}
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowStatusModal(false)}
                  disabled={isUpdatingStatus}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmStatusUpdate}
                  disabled={isUpdatingStatus}
                  className={`flex-1 px-4 py-2 text-white rounded-lg font-semibold flex items-center justify-center gap-2 disabled:opacity-50 ${pendingStatus === 'Deceased' ? 'bg-red-600 hover:bg-red-700' :
                    pendingStatus === 'Discharged' ? 'bg-green-600 hover:bg-green-700' :
                      pendingStatus === 'Step Down' ? 'bg-amber-600 hover:bg-amber-700' :
                        pendingStatus === 'Referred' ? 'bg-purple-600 hover:bg-purple-700' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                >
                  {isUpdatingStatus ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Updating...
                    </>
                  ) : (
                    'Confirm'
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Step Down Modal */}
      <AnimatePresence>
        {showStepDownModal && stepDownPatient && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={() => !isUpdatingStatus && setShowStepDownModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="p-3 bg-amber-100 rounded-full">
                  <ArrowDownCircle className="w-6 h-6 text-amber-600" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Step Down Care</h3>
                  <p className="text-sm text-slate-500">{stepDownPatient.name}</p>
                </div>
              </div>

              <div className="space-y-4 mb-6">
                {/* Step Down Date & Time */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Step Down Date & Time</label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={stepDownDateTime.date}
                      onChange={(e) => setStepDownDateTime(prev => ({ ...prev, date: e.target.value }))}
                      className="flex-1 px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                    />
                    <input
                      type="time"
                      value={stepDownDateTime.time}
                      onChange={(e) => setStepDownDateTime(prev => ({ ...prev, time: e.target.value }))}
                      className="w-32 px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-1">Default is current date and time</p>
                </div>

                {/* Step Down Location */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Step Down Location (Optional)</label>
                  <input
                    type="text"
                    value={stepDownLocation}
                    onChange={(e) => setStepDownLocation(e.target.value)}
                    placeholder="e.g., Mother Side, Ward, etc."
                    className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowStepDownModal(false)}
                  disabled={isUpdatingStatus}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmStepDown}
                  disabled={isUpdatingStatus}
                  className="flex-1 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isUpdatingStatus ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Processing...
                    </>
                  ) : (
                    'Confirm Step Down'
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Refer Patient Modal - Using Full Referral Form */}
      {showReferModal && referPatient && institutionId && (
        <ReferralForm
          patient={referPatient}
          currentInstitutionId={institutionId}
          currentInstitutionName={institutionName}
          userEmail={userEmail}
          userRole={userRole}
          userName={userName}
          onClose={() => {
            setShowReferModal(false);
            setReferPatient(null);
          }}
          onSuccess={handleReferralSuccess}
          onShowReferrals={onShowReferrals}
        />
      )}

      {/* Discharge Summary Modal */}
      {showDischargeModal && dischargePatient && (
        <DischargeSummaryModal
          patient={dischargePatient}
          onClose={() => {
            setShowDischargeModal(false);
            setDischargePatient(null);
            setDischargeViewMode(false);
          }}
          onPatientUpdate={onPatientUpdate}
          userName={userName}
          userRole={userRole}
          viewMode={dischargeViewMode}
        />
      )}

      {/* Death Certificate Modal (MCCD Form 4) */}
      {showDeathCertificateModal && deathCertificatePatient && (
        <DeathCertificateModal
          patient={deathCertificatePatient}
          onClose={() => {
            setShowDeathCertificateModal(false);
            setDeathCertificatePatient(null);
          }}
          onPatientUpdate={onPatientUpdate}
          userName={userName}
          userDesignation={userRole}
          institutionName={deathCertificatePatient.institutionName}
          doctors={doctors}
          viewMode={!!deathCertificatePatient.savedDeathCertificate}
        />
      )}
    </div>
  );
};

export default PatientDetailsPage;
