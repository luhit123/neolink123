import React, { useState, useMemo, useEffect, useRef } from 'react';
import { alertDialog, confirmDialog } from '../utils/confirmDialog';
import { collection, query, where, getDocs, addDoc, updateDoc, deleteDoc, doc, getDoc, onSnapshot } from 'firebase/firestore';
import { motion } from 'framer-motion';
import { db } from '../firebaseConfig';
import { Patient, Unit, UserRole, AdmissionType, BedCapacity } from '../types';
import StatCard from './StatCard';
import PatientList from './PatientList';
import UnitSelection from './UnitSelection';
import PatientViewPage from './PatientViewPage';
import PatientFilters, { OutcomeFilter } from './PatientFilters';
import CollapsiblePatientCard from './CollapsiblePatientCard';
import BedOccupancy from './BedOccupancy';
import AIClinicalAssistant from './AIClinicalAssistant';
import SmartHandoff from './SmartHandoff';
import NeolinkAIButton from './NeolinkAIButton';
import { BedIcon, ArrowRightOnRectangleIcon, ChartBarIcon, PlusIcon, HomeIcon, ArrowUpOnSquareIcon, PresentationChartBarIcon, ArrowUpIcon, SparklesIcon } from './common/Icons';
import { ResponsiveContainer, Tooltip, Legend, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, LineChart, Line } from 'recharts';
import NicuViewSelection from './NicuViewSelection';
import DateFilter, { DateFilterValue } from './DateFilter';
import DeathsAnalysis from './DeathsAnalysis';
import DeathAnalyticsPage from './DeathAnalyticsPage';

import PatientDetailsPage from './PatientDetailsPage';
import { useReferralOutcomeSync } from '../hooks/useReferralOutcomeSync';

// Native Android Components
import BottomSheet from './material/BottomSheet';
import BottomNavigation, { NavItem } from './material/BottomNavigation';
import DashboardSkeleton from './skeletons/DashboardSkeleton';
import { haptics } from '../utils/haptics';
import { getFormattedAge } from '../utils/ageCalculator';
import { IconHome, IconChartBar, IconUsers, IconSettings, IconUserPlus } from '@tabler/icons-react';
import { useChatContext } from '../contexts/ChatContext';
import AddPatientChoiceModal from './AddPatientChoiceModal';
import { Activity, ArrowDownToLine, BarChart3, BedDouble, BellOff, BellRing, CheckCircle2, ChevronRight, UserPlus } from 'lucide-react';
import { Button, Card, EmptyState, PageLoader, SegmentedControl, StatTile, StatusPill } from './ui';
import { initialsOf } from './shell/AppShell';
import ObservationPatientForm from './ObservationPatientForm';
import { ObservationPatient, ObservationOutcome } from '../types';

// Supabase sync for hybrid architecture
import { syncPatientToSupabase, deletePatientSync } from '../services/supabaseSyncService';
import { savePatientUpdate } from '../services/patientWrites';
import {
  getCanonicalAdmissionType,
  getCanonicalOutcome,
  isPatientActiveDuringRange,
  isPatientAdmittedWithinRange,
  matchesAdmissionTypeFilter,
} from '../utils/analytics';
import { getOperationalDateRange } from '../utils/dateRanges';
import { useTrainWardRisk } from './insights/wardRiskStore';
import { forgetHistoryPatients, patchHistoryPatient, useInstitutionPatients } from '../hooks/useInstitutionPatients';
import { withStay } from '../services/patientStay';
import { toDashboardPatient } from '../utils/patientDates';

/** Commands the app shell (sidebar / bottom bar) sends to the dashboard. */
export type DashboardShellCommand = { type: 'reset' | 'add' | 'handoff' | 'mortality' | 'open-patient'; nonce: number; patientId?: string };

export const UNIT_SHORT: Record<string, string> = {
  [Unit.NICU]: 'NICU',
  [Unit.PICU]: 'PICU',
  [Unit.SNCU]: 'SNCU',
  [Unit.HDU]: 'HDU',
  [Unit.GENERAL_WARD]: 'Ward',
};

const PERIOD_TEXT: Record<string, string> = {
  Today: 'today',
  Yesterday: 'yesterday',
  'This Week': 'this week',
  'Last Week': 'last week',
  'This Month': 'this month',
  'Last Month': 'last month',
  'All Time': 'all time',
  Custom: 'in range',
};

interface DashboardProps {
  userRole: UserRole;
  institutionId?: string; // SuperAdmin doesn't have institutionId
  institutionName?: string; // SuperAdmin doesn't have institutionName
  userEmail?: string; // User email for tracking
  displayName?: string; // User's display name for welcome message
  allowedDashboards?: Unit[]; // Dashboards user can access (PICU, NICU, SNCU, HDU, GENERAL_WARD)
  allRoles?: UserRole[]; // All roles the user has for multi-role support
  setShowSuperAdminPanel?: (show: boolean) => void; // For SuperAdmin dashboard access
  setShowAdminPanel?: (show: boolean) => void; // For Admin dashboard access
  onShowReferrals?: () => void; // For switching to full Referral Management page
  onShowAddPatient?: (patient?: Patient | null, unit?: Unit) => void; // For navigating to Add Patient page
  onShowAnalytics?: () => void; // For navigating to dedicated analytics page
  onShowAIReports?: () => void; // For navigating to AI Reports page
  onShowAIAnalysis?: () => void; // Mortality-reduction AI Analysis section
  showPatientList: boolean;
  setShowPatientList: (show: boolean) => void;
  triggerAnalyticsScroll?: number;
  triggerQuickActions?: number;
  doctors?: string[]; // List of doctors for dropdown selection
  onUnitChange?: (unit: Unit) => void; // Callback when unit changes
  onFacilitiesLoaded?: (facilities: Unit[]) => void; // Callback when facilities are loaded
  /** App-shell navigation: add patient, handoff, mortality review, or reset sub-views. */
  shellCommand?: DashboardShellCommand | null;
  onShellCommandHandled?: () => void;
  /** Reports pending referral count up to the shell badge. */
  onUnreadReferralsChange?: (count: number) => void;
  /** Reports which full-page sub-view is open so the shell can highlight it. */
  onSubViewChange?: (view: 'mortality' | 'patient' | null) => void;
}

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042'];

const Dashboard: React.FC<DashboardProps> = ({
  userRole,
  institutionId,
  institutionName,
  userEmail,
  displayName,
  allowedDashboards,
  allRoles,
  setShowSuperAdminPanel,
  setShowAdminPanel,
  onShowReferrals,
  onShowAddPatient,
  onShowAnalytics,
  onShowAIReports,
  onShowAIAnalysis,
  showPatientList,
  setShowPatientList,
  triggerAnalyticsScroll,
  triggerQuickActions,
  doctors = [],
  onUnitChange,
  onFacilitiesLoaded,
  shellCommand,
  onShellCommandHandled,
  onUnreadReferralsChange,
  onSubViewChange,
}) => {
  // Map props to internal names to avoid refactoring everything
  const showPatientDetailsPage = showPatientList;
  const setShowPatientDetailsPage = setShowPatientList;
  // Helper function to check if user has a specific role
  const hasRole = (role: UserRole) => {
    return userRole === role || (allRoles && allRoles.includes(role));
  };

  // Debug logging disabled in production for performance
  // Enable only when debugging role issues by uncommenting below:
  // console.log('📋 Dashboard Roles:', { userRole, allRoles });

  // Robust date parsing helper that prioritize admissionDateTime and handles various formats
  const parseSafeDate = (dateVal: any, timeVal?: string): Date | null => {
    if (!dateVal) return null;
    try {
      // If it's already an ISO string with time (T00:00:00), new Date() handles it
      const date = new Date(dateVal);
      if (isNaN(date.getTime())) return null;

      // If we have a separate time value and the dateVal is just a date string
      if (timeVal && !dateVal.includes('T')) {
        const [hours, minutes] = timeVal.split(':').map(Number);
        date.setHours(hours, minutes, 0, 0);
      }
      return date;
    } catch (e) {
      return null;
    }
  };

  // Shared date-range logic used across dashboard and registry
  const getShiftAwareRange = (period: string, customDates?: { startDate?: string; endDate?: string }) =>
    getOperationalDateRange(period, institutionShiftStartTime, customDates);

  // Newest copy of each record on this device (kept in a ref so save handlers
  // created earlier still see the latest list).
  const livePatientsRef = useRef<Patient[]>([]);
  /**
   * Saves only what changed. `base` is the copy the screen changed; without it
   * the newest copy on this device is used and notes are only ever added, so
   * an out-of-date screen cannot remove a colleague's note.
   */
  const persistPatientUpdate = async (updatedPatient: Patient, base?: Patient) => {
    if (base) {
      await savePatientUpdate(updatedPatient, base, 'exact');
    } else {
      const latest = livePatientsRef.current.find((p) => p.id === updatedPatient.id) ?? null;
      await savePatientUpdate(updatedPatient, latest, 'latest');
    }
  };
  const [bedCapacity, setBedCapacity] = useState<BedCapacity | undefined>(undefined);
  const [enabledFacilities, setEnabledFacilities] = useState<Unit[]>([Unit.NICU, Unit.PICU, Unit.SNCU]); // Default to all

  // Initialize selectedUnit from localStorage or default to NICU
  const [selectedUnit, setSelectedUnit] = useState<Unit>(() => {
    try {
      const savedUnit = localStorage.getItem('selectedUnit');
      if (savedUnit && Object.values(Unit).includes(savedUnit as Unit)) {
        return savedUnit as Unit;
      }
    } catch (error) {
      console.warn('Failed to read selectedUnit from localStorage:', error);
    }
    return Unit.NICU;
  });
  const [nicuView, setNicuView] = useState<'All' | 'Inborn' | 'Outborn'>('Inborn');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ period: 'Today' });
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('All');
  const [institutionShiftStartTime, setInstitutionShiftStartTime] = useState<string>('00:00');

  const selectedDateRange = useMemo(() => {
    if (dateFilter.period === 'All Time') return null;
    if (dateFilter.period === 'Custom' && (!dateFilter.startDate || !dateFilter.endDate)) return null;

    return getShiftAwareRange(dateFilter.period, {
      startDate: dateFilter.startDate,
      endDate: dateFilter.endDate
    });
  }, [dateFilter, institutionShiftStartTime]);

  // Time-based refresh trigger - updates every minute to recalculate time-sensitive stats
  // Also refreshes when user returns to the app/tab
  const [timeRefreshTrigger, setTimeRefreshTrigger] = useState(Date.now());
  useEffect(() => {
    // Periodic refresh every minute
    const interval = setInterval(() => {
      setTimeRefreshTrigger(Date.now());
    }, 60000);

    // Refresh when tab becomes visible again (user returns to app)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setTimeRefreshTrigger(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // REMOVED separate chart filter - charts now use main dateFilter for consistency

  const [showDeathsAnalysis, setShowDeathsAnalysis] = useState(false);

  const [showSmartHandoff, setShowSmartHandoff] = useState(false);

  const [showAdvancedAnalytics, setShowAdvancedAnalytics] = useState(true); // Enable by default for world-class UX
  const [unreadReferrals, setUnreadReferrals] = useState(0);
  const [referralSoundEnabled, setReferralSoundEnabled] = useState(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('neolink.referralSound') === 'enabled'
  );
  const referralAudioContextRef = useRef<AudioContext | null>(null);

  const toggleReferralSound = () => {
    if (referralSoundEnabled) {
      setReferralSoundEnabled(false);
      window.localStorage.removeItem('neolink.referralSound');
      return;
    }

    const AudioContextConstructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextConstructor) {
      const audioContext = referralAudioContextRef.current || new AudioContextConstructor();
      referralAudioContextRef.current = audioContext;
      void audioContext.resume();
    }
    setReferralSoundEnabled(true);
    window.localStorage.setItem('neolink.referralSound', 'enabled');
  };

  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const [patientToEdit, setPatientToEdit] = useState<Patient | null>(null);
  const [patientToView, setPatientToView] = useState<Patient | null>(null);
  const [showPatientViewPage, setShowPatientViewPage] = useState(false);
  const [selectedPatientForAI, setSelectedPatientForAI] = useState<Patient | null>(null);

  // The hospital's records for the current view. With the hospital's by-period
  // switch on, only babies in care and stays that ended since the start of the
  // selected period (or of today) are loaded live; the whole history loads only
  // for views that need it (see hooks/useInstitutionPatients).
  const [wardRiskWantsHistory, setWardRiskWantsHistory] = useState(false);
  const todayStartMs = getShiftAwareRange('Today').startDate.getTime();
  const liveSinceMs = useMemo(() => {
    const from = new Date(Math.min(selectedDateRange?.startDate.getTime() ?? Infinity, todayStartMs));
    from.setHours(0, 0, 0, 0);
    return from.getTime();
  }, [selectedDateRange, todayStartMs]);
  const needsHistory = !selectedDateRange || showPatientDetailsPage || showDeathsAnalysis || !!selectedPatientForAI || wardRiskWantsHistory;
  const {
    patients,
    loading,
    updating: patientsUpdating,
    complete: hasAllPatients,
    history: patientHistory,
    refreshHistory,
  } = useInstitutionPatients({ institutionId, since: liveSinceMs, needHistory: needsHistory });
  livePatientsRef.current = patients;
  // The numbers on screen are not final yet: a changed period is loading, or
  // All Time is waiting for older records.
  const periodLoading = patientsUpdating || (!selectedDateRange && !hasAllPatients && patientHistory.status !== 'error');
  const periodLoadFailed = !selectedDateRange && !hasAllPatients && patientHistory.status === 'error';
  // AI risk for babies in the unit, trained on this device from the hospital's own records.
  useTrainWardRisk(patients, institutionId, { complete: hasAllPatients, onNeedHistory: () => setWardRiskWantsHistory(true) });

  // Native Android Features State
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [showQuickActions, setShowQuickActions] = useState(false);
  const [activeNavItem, setActiveNavItem] = useState('dashboard');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Add Patient Choice Modal
  const [showAddPatientChoice, setShowAddPatientChoice] = useState(false);
  const [showObservationForm, setShowObservationForm] = useState(false);

  // Observation Patients - Active ones loaded by default, history loaded on demand
  const [observationPatients, setObservationPatients] = useState<ObservationPatient[]>([]);
  const [observationHistory, setObservationHistory] = useState<ObservationPatient[]>([]);
  const [loadingObservationHistory, setLoadingObservationHistory] = useState(false);
  const [observationHistoryLoaded, setObservationHistoryLoaded] = useState(false);

  // Chat context for AI widget
  const { updateContext } = useChatContext();

  // Handle back navigation from patient view page
  // Use a ref to track state for the event handler
  const showPatientViewPageRef = useRef(showPatientViewPage);
  useEffect(() => {
    showPatientViewPageRef.current = showPatientViewPage;
  }, [showPatientViewPage]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (showPatientViewPageRef.current) {
        console.log('Dashboard: Handling back from patient view -> patient list');
        event.stopImmediatePropagation();
        event.preventDefault();
        setShowPatientViewPage(false);
        setPatientToView(null);
        // Re-push history state for patient list so back button works correctly
        // This ensures: patientView -> patientList -> dashboard (not patientView -> dashboard)
        window.history.pushState({ page: 'patientList' }, '', window.location.pathname);
        // Mark that we handled this popstate so App.tsx doesn't also handle it
        (window as any).__patientViewBackHandled = true;
        setTimeout(() => {
          (window as any).__patientViewBackHandled = false;
        }, 100);
      }
    };

    // Use capture phase to run before App.tsx's handler
    window.addEventListener('popstate', handlePopState, true);
    return () => window.removeEventListener('popstate', handlePopState, true);
  }, []);

  // Pull to Refresh Handler
  const handleRefresh = async () => {
    console.log('🔄 Refreshing data...');
    haptics.impact();
    setIsRefreshing(true);

    // Simulate refresh - in real app, this would refetch data
    await new Promise(resolve => setTimeout(resolve, 1500));

    // Data is automatically refreshed via real-time listener
    setIsRefreshing(false);
    haptics.success();
  };

  // Bottom Navigation Items (after state is declared)
  const bottomNavItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <IconHome size={24} />,
    },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: <IconChartBar size={24} />,
    },
    {
      id: 'patients',
      label: 'Patients',
      icon: <IconUsers size={24} />,
    },
    {
      id: 'more',
      label: 'More',
      icon: <IconSettings size={24} />,
      badge: unreadReferrals > 0 ? unreadReferrals : undefined,
    },
  ];

  // Handle Bottom Navigation
  const handleNavItemClick = (id: string) => {
    setActiveNavItem(id);
    haptics.selection();

    switch (id) {
      case 'dashboard':
        setShowAdvancedAnalytics(false);
        setShowPatientDetailsPage(false);
        setShowQuickActions(false);
        break;
      case 'analytics':
        setShowAdvancedAnalytics(true);
        setShowPatientDetailsPage(false);
        setShowQuickActions(false);
        // Scroll to analytics section
        setTimeout(() => {
          const analyticsElement = document.querySelector('[data-analytics-section]');
          if (analyticsElement) {
            analyticsElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 100);
        break;
      case 'patients':
        setShowPatientDetailsPage(true);
        setShowAdvancedAnalytics(false);
        setShowQuickActions(false);
        window.history.pushState({ page: 'patientList' }, '', window.location.pathname);
        break;
      case 'more':
        setShowQuickActions(true);
        break;
      default:
        setShowAdvancedAnalytics(false);
    }
  };

  // Scroll to analytics section when triggered from bottom nav
  useEffect(() => {
    if (triggerAnalyticsScroll && triggerAnalyticsScroll > 0) {
      setShowAdvancedAnalytics(true);
      setTimeout(() => {
        const analyticsSection = document.querySelector('[data-analytics-section]');
        if (analyticsSection) {
          analyticsSection.scrollIntoView({ behavior: 'smooth' });
        }
      }, 100);
    }
  }, [triggerAnalyticsScroll]);

  // Open Quick Actions when triggered from bottom nav
  useEffect(() => {
    console.log('🔘 Dashboard: triggerQuickActions effect changed:', triggerQuickActions);
    if (triggerQuickActions && triggerQuickActions > 0) {
      console.log('🔘 Dashboard: Opening Quick Actions');
      setShowQuickActions(true);
    }
  }, [triggerQuickActions]);

  // Commands from the app shell (sidebar / bottom bar). Every command first
  // closes any open sub-view so the destination is never hidden behind one.
  useEffect(() => {
    if (!shellCommand) return;
    setShowPatientViewPage(false);
    setPatientToView(null);
    setShowDeathsAnalysis(false);
    if (shellCommand.type === 'add') setShowAddPatientChoice(true);
    if (shellCommand.type === 'handoff') setShowSmartHandoff(true);
    if (shellCommand.type === 'mortality') setShowDeathsAnalysis(true);
    if (shellCommand.type === 'open-patient' && shellCommand.patientId) {
      setPendingOpenPatient({ id: shellCommand.patientId, since: Date.now() });
    }
    onShellCommandHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shellCommand?.nonce]);

  useEffect(() => {
    onSubViewChange?.(showDeathsAnalysis ? 'mortality' : showPatientViewPage ? 'patient' : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeathsAnalysis, showPatientViewPage]);

  // Bed capacity, shift start and units (one-time load). Patients load through
  // useInstitutionPatients above.
  useEffect(() => {
    loadBedCapacity();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institutionId]);

  const loadBedCapacity = async () => {
    if (!institutionId) {
      setBedCapacity(undefined);
      return;
    }

    try {
      const institutionDoc = await getDoc(doc(db, 'institutions', institutionId));
      if (institutionDoc.exists()) {
        const data = institutionDoc.data();
        if (data.shiftStartTime) {
          setInstitutionShiftStartTime(data.shiftStartTime);
        } else {
          setInstitutionShiftStartTime('00:00');
        }

        if (data.bedCapacity) {
          setBedCapacity(data.bedCapacity);
        } else {
          // Use defaults if not set
          setBedCapacity({ PICU: 10, NICU: 20, SNCU: 0 });
        }

        if (data.facilities && data.facilities.length > 0) {
          let facilitiesToEnable = data.facilities;

          // Filter by user's allowed dashboards if specified
          if (allowedDashboards && allowedDashboards.length > 0) {
            facilitiesToEnable = data.facilities.filter((facility: Unit) =>
              allowedDashboards.includes(facility)
            );
          }

          setEnabledFacilities(facilitiesToEnable);
          // Notify parent of facilities loaded
          if (onFacilitiesLoaded) {
            onFacilitiesLoaded(facilitiesToEnable);
          }

          // Ensure selected unit is valid
          if (!facilitiesToEnable.includes(selectedUnit)) {
            const newUnit = facilitiesToEnable[0] || Unit.NICU;
            setSelectedUnit(newUnit);
            if (onUnitChange) {
              onUnitChange(newUnit);
            }
            // Save to localStorage
            try {
              localStorage.setItem('selectedUnit', newUnit);
            } catch (error) {
              console.warn('Failed to save selectedUnit to localStorage:', error);
            }
          }
        } else {
          // Default to NICU+PICU if not set (backward compatibility)
          let defaultFacilities = [Unit.NICU, Unit.PICU];

          // Filter defaults by allowedDashboards if specified
          if (allowedDashboards && allowedDashboards.length > 0) {
            defaultFacilities = defaultFacilities.filter(facility =>
              allowedDashboards.includes(facility)
            );
          }

          setEnabledFacilities(defaultFacilities);
          // Notify parent of facilities loaded
          if (onFacilitiesLoaded) {
            onFacilitiesLoaded(defaultFacilities);
          }
        }
      }
    } catch (error: any) {
      console.error('❌ Error loading bed capacity:', error);
      setBedCapacity({ PICU: 10, NICU: 20 }); // Fallback to defaults
    }
  };

  // Load ONLY active observation patients from Firestore (outcome = InObservation)
  useEffect(() => {
    if (!institutionId) {
      setObservationPatients([]);
      return;
    }

    const observationRef = collection(db, 'observationPatients');
    // Only query for active observations - completed ones are loaded on demand
    const q = query(
      observationRef,
      where('institutionId', '==', institutionId),
      where('outcome', '==', ObservationOutcome.InObservation)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const now = new Date();
        const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000; // 48 hours
        const activeObservations: ObservationPatient[] = [];

        snapshot.docs.forEach(docSnap => {
          const data = { ...docSnap.data(), id: docSnap.id } as ObservationPatient;
          const observationDate = new Date(data.dateOfObservation);
          const ageMs = now.getTime() - observationDate.getTime();

          if (ageMs > STALE_THRESHOLD_MS) {
            // Auto-close stale observation patients (older than 48 hours)
            console.warn(`⚠️ Auto-closing stale observation patient: ${data.babyName} (${data.id}) - in observation for ${Math.round(ageMs / (1000 * 60 * 60))}h`);
            const obsRef = doc(db, 'observationPatients', data.id);
            deleteDoc(obsRef).catch(err => console.error('❌ Failed to auto-delete stale observation:', err));
          } else {
            activeObservations.push(data);
          }
        });

        setObservationPatients(activeObservations);
      },
      (error) => {
        console.error('❌ Error loading observation patients:', error);
        setObservationPatients([]);
      }
    );

    return () => unsubscribe();
  }, [institutionId]);

  // Function to load observation history on demand
  const loadObservationHistory = async () => {
    if (!institutionId || observationHistoryLoaded || loadingObservationHistory) return;

    setLoadingObservationHistory(true);
    try {
      const observationRef = collection(db, 'observationPatients');
      const q = query(
        observationRef,
        where('institutionId', '==', institutionId),
        where('outcome', 'in', [ObservationOutcome.HandedOverToMother, ObservationOutcome.ConvertedToAdmission])
      );

      const snapshot = await getDocs(q);
      const historyPatients = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      } as ObservationPatient));

      // Sort by most recent completion first
      historyPatients.sort((a, b) => {
        const dateA = a.dischargedAt ? new Date(a.dischargedAt).getTime() : 0;
        const dateB = b.dischargedAt ? new Date(b.dischargedAt).getTime() : 0;
        return dateB - dateA;
      });

      setObservationHistory(historyPatients);
      setObservationHistoryLoaded(true);
      console.log('✅ Loaded', historyPatients.length, 'observation history records');
    } catch (error) {
      console.error('❌ Error loading observation history:', error);
    } finally {
      setLoadingObservationHistory(false);
    }
  };

  // Real-time listener for unread referrals
  useEffect(() => {
    if (!institutionId) {
      setUnreadReferrals(0);
      return;
    }

    const q = query(
      collection(db, 'referrals'),
      where('toInstitutionId', '==', institutionId),
      where('isRead', '==', false),
      where('status', '==', 'Pending')
    );

    let initialSnapshot = true;
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const hasNewReferral = snapshot.docChanges().some((change) => change.type === 'added');
      setUnreadReferrals(snapshot.size);
      onUnreadReferralsChange?.(snapshot.size);

      // Do not sound on the initial snapshot after login. Sound only for a
      // referral that arrives after the dashboard is already open.
      if (!initialSnapshot && hasNewReferral && referralSoundEnabled) {
        const AudioContextConstructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextConstructor) {
          const audioContext = referralAudioContextRef.current || new AudioContextConstructor();
          referralAudioContextRef.current = audioContext;
          void audioContext.resume().then(() => {
            const start = audioContext.currentTime;
            [0, 0.24, 0.48].forEach((offset, index) => {
              const oscillator = audioContext.createOscillator();
              const gain = audioContext.createGain();
              oscillator.type = 'sine';
              oscillator.frequency.setValueAtTime(index === 1 ? 660 : 880, start + offset);
              gain.gain.setValueAtTime(0.0001, start + offset);
              gain.gain.exponentialRampToValueAtTime(0.55, start + offset + 0.02);
              gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.18);
              oscillator.connect(gain);
              gain.connect(audioContext.destination);
              oscillator.start(start + offset);
              oscillator.stop(start + offset + 0.2);
            });
          });
        }
      }
      initialSnapshot = false;
    });

    return () => unsubscribe();
  }, [institutionId, referralSoundEnabled]);

  // Update chat context when dashboard state changes
  useEffect(() => {
    updateContext({
      currentPage: 'dashboard',
      selectedUnit,
      activeFilters: {
        unit: selectedUnit,
        outcome: outcomeFilter !== 'All' ? outcomeFilter : undefined,
        dateRange: dateFilter.startDate && dateFilter.endDate
          ? { start: dateFilter.startDate, end: dateFilter.endDate }
          : undefined,
      },
      visibleData: {
        patientCount: patients.length,
      },
    });
  }, [selectedUnit, outcomeFilter, dateFilter, patients.length, updateContext]);

  // Base patients filtered only by unit/institution (NO date filter) - used for charts
  const baseUnitPatients = useMemo(() => {
    let baseFiltered = institutionId
      ? patients.filter(p => p.institutionId === institutionId && p.unit === selectedUnit)
      : patients.filter(p => p.unit === selectedUnit);

    // Apply Inborn/Outborn filter for NICU and SNCU.
    // In "All" mode, exclude unknown admission types so totals equal Inborn + Outborn.
    // EXCEPTION: Step Down patients are ALWAYS kept — they are no longer in the
    // unit but must remain visible in the Step Down panel regardless of admission type.
    if (selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) {
      if (nicuView !== 'All') {
        baseFiltered = baseFiltered.filter(p =>
          getCanonicalOutcome(p) === 'Step Down' || matchesAdmissionTypeFilter(p, nicuView)
        );
      } else {
        baseFiltered = baseFiltered.filter(p =>
          getCanonicalOutcome(p) === 'Step Down' || getCanonicalAdmissionType(p) !== 'Unknown'
        );
      }
    }

    return baseFiltered;
  }, [patients, selectedUnit, nicuView, institutionId]);

  const unitPatients = useMemo(() => {
    let filtered = baseUnitPatients;

    if (selectedDateRange) {
      const { startDate, endDate } = selectedDateRange;
      filtered = filtered.filter(p => {
        return isPatientActiveDuringRange(p, { startDate, endDate });
      });
    }

    return filtered;
  }, [baseUnitPatients, selectedDateRange]);

  const admissionCohortPatients = useMemo(() => {
    if (!selectedDateRange) return baseUnitPatients;
    return baseUnitPatients.filter(p => isPatientAdmittedWithinRange(p, selectedDateRange));
  }, [baseUnitPatients, selectedDateRange]);

  // Step Down patients — sourced from baseUnitPatients (NOT date-filtered unitPatients)
  // so that a baby stepped down 3 days ago remains visible even if the date
  // range picker is set to "Today".  Sorted most-recently-stepped-down first.
  const stepDownPatients = useMemo(() =>
    baseUnitPatients
      .filter(p => getCanonicalOutcome(p) === 'Step Down')
      .sort((a, b) => {
        const dateA = new Date(a.stepDownDate || a.admissionDate).getTime();
        const dateB = new Date(b.stepDownDate || b.admissionDate).getTime();
        return dateB - dateA;
      }),
    [baseUnitPatients]
  );

  // Apply outcome filter
  const filteredPatients = useMemo(() => {
    const outcomeOf = (patient: Patient) => getCanonicalOutcome(patient);

    if (outcomeFilter === 'All') return unitPatients;
    if (outcomeFilter === 'In Progress') {
      // In Progress includes patients with no outcome, empty outcome, or explicit 'In Progress'
      return unitPatients.filter(p => outcomeOf(p) === 'In Progress');
    }
    return unitPatients.filter(p => outcomeOf(p) === outcomeFilter);
  }, [unitPatients, outcomeFilter]);

  // Active observation patients filtered by selected unit AND date filter AND Inborn/Outborn view
  const activeObservationPatients = useMemo(() => {
    let filtered = observationPatients.filter(p =>
      p.unit === selectedUnit &&
      p.outcome === ObservationOutcome.InObservation
    );

    if ((selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) && nicuView !== 'All') {
      filtered = filtered.filter(p => matchesAdmissionTypeFilter(p as unknown as Partial<Patient>, nicuView));
    } else if (selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) {
      filtered = filtered.filter(p => {
        const normalized = String(p.admissionType || '').trim().toLowerCase();
        return normalized.includes('inborn') || normalized.includes('outborn');
      });
    }

    if (dateFilter.period !== 'All Time') {
      const { startDate, endDate } = getShiftAwareRange(dateFilter.period, {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });

      if (dateFilter.period !== 'Custom' || (dateFilter.startDate && dateFilter.endDate)) {
        filtered = filtered.filter(p => {
          const observationDate = new Date(p.dateOfObservation);
          const wasInObservationDuringPeriod = observationDate <= endDate;

          let outcomeDate: Date | null = null;
          if (p.dischargedAt) {
            outcomeDate = new Date(p.dischargedAt);
          }

          return wasInObservationDuringPeriod && (!outcomeDate || outcomeDate >= startDate);
        });
      }
    }

    return filtered;
  }, [observationPatients, selectedUnit, dateFilter, nicuView, institutionShiftStartTime]);

  const stats = useMemo(() => {
    const outcomeOf = (patient: Patient) => getCanonicalOutcome(patient);
    const admissionTypeOf = (patient: Patient) => getCanonicalAdmissionType(patient);

    const total = unitPatients.length;
    const deceased = unitPatients.filter(p => outcomeOf(p) === 'Deceased').length;
    const discharged = unitPatients.filter(p => outcomeOf(p) === 'Discharged').length;
    const referred = unitPatients.filter(p => outcomeOf(p) === 'Referred').length;
    // In Progress includes patients with no outcome, empty outcome, or explicit 'In Progress'
    const inProgress = unitPatients.filter(p => outcomeOf(p) === 'In Progress').length;
    const stepDown = unitPatients.filter(p => outcomeOf(p) === 'Step Down').length;

    const inObservation = activeObservationPatients.length;
    // Active card is an operational view: admitted in-progress + current observations.
    const patientsInCare = inProgress + inObservation;

    // "New Admissions" should follow the selected admission cohort, not the
    // active-during-period overlap set used for occupancy/outcome metrics.
    const todayNewAdmissions = baseUnitPatients.filter(p =>
      isPatientAdmittedWithinRange(p, getShiftAwareRange('Today'))
    ).length;
    const admissionsCount = selectedDateRange
      ? admissionCohortPatients.length
      : baseUnitPatients.length;


    const mortalityRate = total > 0 ? ((deceased / total) * 100).toFixed(1) : '0';
    const mortalityPercentage = mortalityRate + '%';
    const dischargeRate = total > 0 ? ((discharged / total) * 100).toFixed(1) : '0';
    const dischargePercentage = dischargeRate + '%';
    const referralRate = total > 0 ? ((referred / total) * 100).toFixed(1) : '0';
    const referralPercentage = referralRate + '%';
    const inProgressRate = total > 0 ? ((inProgress / total) * 100).toFixed(1) : '0';
    const inProgressPercentage = inProgressRate + '%';
    const stepDownRate = total > 0 ? ((stepDown / total) * 100).toFixed(1) : '0';
    const stepDownPercentage = stepDownRate + '%';

    if (selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) {
      const inbornDeaths = unitPatients.filter(p => outcomeOf(p) === 'Deceased' && admissionTypeOf(p) === 'Inborn').length;
      const outbornDeaths = unitPatients.filter(p => outcomeOf(p) === 'Deceased' && admissionTypeOf(p) === 'Outborn').length;
      const inbornTotal = unitPatients.filter(p => admissionTypeOf(p) === 'Inborn').length;
      const outbornTotal = unitPatients.filter(p => admissionTypeOf(p) === 'Outborn').length;
      const inbornMortalityRate = inbornTotal > 0 ? ((inbornDeaths / inbornTotal) * 100).toFixed(1) + '%' : '0%';
      const outbornMortalityRate = outbornTotal > 0 ? ((outbornDeaths / outbornTotal) * 100).toFixed(1) + '%' : '0%';

      return {
        total, deceased, discharged, referred, inProgress, stepDown, inObservation, patientsInCare,
        mortalityRate: mortalityPercentage, dischargeRate: dischargePercentage, referralRate: referralPercentage,
        inProgressPercentage, stepDownPercentage,
        inbornDeaths, outbornDeaths, inbornMortalityRate, outbornMortalityRate, admissionsCount, todayNewAdmissions
      };
    }

    if (selectedUnit === Unit.PICU) {
      // Calculate under-5 mortality for PICU
      const under5Patients = unitPatients.filter(p => {
        if (p.ageUnit === 'years' && p.age < 5) return true;
        if (p.ageUnit === 'months') return true;
        if (p.ageUnit === 'weeks') return true;
        if (p.ageUnit === 'days') return true;
        return false;
      });
      const under5Deaths = under5Patients.filter(p => getCanonicalOutcome(p) === 'Deceased').length;
      const under5Total = under5Patients.length;
      const under5MortalityRate = under5Total > 0 ? ((under5Deaths / under5Total) * 100).toFixed(1) + '%' : '0%';

      return {
        total, deceased, discharged, referred, inProgress, stepDown, inObservation, patientsInCare,
        mortalityRate: mortalityPercentage, dischargeRate: dischargePercentage, referralRate: referralPercentage,
        inProgressPercentage, stepDownPercentage, admissionsCount, todayNewAdmissions,
        under5Deaths, under5Total, under5MortalityRate
      };
    }

    return {
      total, deceased, discharged, referred, inProgress, stepDown, inObservation, patientsInCare, admissionsCount, todayNewAdmissions,
      mortalityRate: mortalityPercentage, dischargeRate: dischargePercentage, referralRate: referralPercentage,
      inProgressPercentage, stepDownPercentage
    };
  }, [unitPatients, selectedUnit, activeObservationPatients, baseUnitPatients, admissionCohortPatients, selectedDateRange, dateFilter, institutionShiftStartTime, timeRefreshTrigger]);

  // Completed observation patients (handed over or converted to admission) - loaded on demand
  const completedObservationPatients = useMemo(() => {
    return observationHistory.filter(p => p.unit === selectedUnit);
  }, [observationHistory, selectedUnit]);

  const nicuMortalityBreakdown = useMemo(() => {
    if ((selectedUnit !== Unit.NICU && selectedUnit !== Unit.SNCU) || !stats.inbornDeaths || !stats.outbornDeaths) return [];
    return [
      { name: 'Inborn', value: stats.inbornDeaths },
      { name: 'Outborn', value: stats.outbornDeaths }
    ].filter(item => item.value > 0);
  }, [selectedUnit, stats]);

  // Charts now use unitPatients (same as stats) for consistency - controlled by main dateFilter
  const chartFilteredPatients = unitPatients;

  // Chart stats based on chart-filtered patients
  const chartStats = useMemo(() => {
    const outcomeOf = (patient: Patient) => getCanonicalOutcome(patient);
    const admissionTypeOf = (patient: Patient) => getCanonicalAdmissionType(patient);

    const total = chartFilteredPatients.length;
    const deceased = chartFilteredPatients.filter(p => outcomeOf(p) === 'Deceased').length;
    const discharged = chartFilteredPatients.filter(p => outcomeOf(p) === 'Discharged').length;
    const referred = chartFilteredPatients.filter(p => outcomeOf(p) === 'Referred').length;
    // In Progress includes patients with no outcome, empty outcome, or explicit 'In Progress'
    const inProgress = chartFilteredPatients.filter(p => outcomeOf(p) === 'In Progress').length;
    const stepDown = chartFilteredPatients.filter(p => outcomeOf(p) === 'Step Down').length;

    if (selectedUnit === Unit.NICU) {
      const inbornDeaths = chartFilteredPatients.filter(p => outcomeOf(p) === 'Deceased' && admissionTypeOf(p) === 'Inborn').length;
      const outbornDeaths = chartFilteredPatients.filter(p => outcomeOf(p) === 'Deceased' && admissionTypeOf(p) === 'Outborn').length;

      return {
        total, deceased, discharged, referred, inProgress, stepDown,
        inbornDeaths, outbornDeaths
      };
    }

    return {
      total, deceased, discharged, referred, inProgress, stepDown
    };
  }, [chartFilteredPatients, selectedUnit]);

  // Helper function to get the chart period title for display (uses main dateFilter)
  const getChartPeriodTitle = () => {
    return getPeriodTitle(dateFilter.period).replace(/[()]/g, '').trim() || 'All Time';
  };

  const getDashboardTitle = () => {
    if (selectedUnit === Unit.NICU) {
      const viewTitle = nicuView === 'All' ? '' : `- ${nicuView} Patients`;
      return `NICU Dashboard ${viewTitle}`;
    }
    if (selectedUnit === Unit.SNCU) {
      const viewTitle = nicuView === 'All' ? '' : `- ${nicuView} Patients`;
      return `SNCU Dashboard ${viewTitle}`;
    }
    if (selectedUnit === Unit.PICU) {
      return 'PICU Dashboard';
    }
    return `${selectedUnit} Dashboard`;
  };

  const getPeriodTitle = (period: string) => {
    if (!period || period === 'All Time') return '';
    if (period === 'Custom') return '(Custom Range)';
    if (/\d{4}-\d{2}/.test(period)) {
      const [year, month] = period.split('-');
      const date = new Date(parseInt(year), parseInt(month) - 1, 1);
      return `(${date.toLocaleString('default', { month: 'long', year: 'numeric' })})`;
    }
    return `(${period})`;
  };

  const handleAddPatient = () => {
    if (onShowAddPatient) {
      onShowAddPatient(null, selectedUnit);
    }
  };

  const handleEditPatient = (patient: Patient) => {
    if (onShowAddPatient) {
      onShowAddPatient(patient);
    }
  };

  const handleSavePatient = async (patientData: Patient) => {
    console.log('📥 Dashboard handleSavePatient received - progressNotes:', JSON.stringify(patientData.progressNotes));
    console.log('📥 Dashboard handleSavePatient received - progressNotes length:', patientData.progressNotes?.length);
    try {
      if (!institutionId) {
        alert('Institution ID is required to save patient data');
        return;
      }

      const now = new Date().toISOString();

      // Clean the data: remove undefined values and ensure progress notes is always an array
      const cleanedData = {
        ...patientData,
        progressNotes: patientData.progressNotes || [],
        // Add required metadata fields for Firebase rules
        metadata: {
          ...(patientData as any).metadata,
          createdBy: userEmail || displayName || 'unknown',
          createdAt: patientToEdit ? ((patientData as any).metadata?.createdAt || now) : now,
          lastUpdatedBy: userEmail || displayName || 'unknown',
          lastUpdatedAt: now
        }
      };

      // Remove undefined fields to prevent Firestore errors
      const sanitizedData = JSON.parse(JSON.stringify(cleanedData, (key, value) => {
        return value === undefined ? null : value;
      }));

      let patientId: string;

      if (patientToEdit) {
        // Update existing patient: write only the fields that changed
        await savePatientUpdate({ ...sanitizedData, id: patientToEdit.id }, patientToEdit, 'exact');
        patientId = patientToEdit.id;
        console.log('✅ Patient updated in Firestore:', patientData.id);
      } else {
        // Add new patient to top-level patients collection
        const patientsRef = collection(db, 'patients');
        const docRef = await addDoc(patientsRef, withStay(sanitizedData));
        patientId = docRef.id;
        console.log('✅ Patient added to Firestore:', docRef.id);
      }

      // Sync to Supabase (background, non-blocking)
      if (institutionId) {
        syncPatientToSupabase(patientId, patientData as Patient, institutionId)
          .then(supabaseId => {
            if (supabaseId) {
              console.log('✅ Patient synced to Supabase:', supabaseId);
            }
          })
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      // Real-time listener will automatically update the patient list
      setPatientToEdit(null);
    } catch (error: any) {
      console.error('❌ Error saving patient:', error);
      console.error('Patient data that failed:', patientData);
      alert('Failed to save patient: ' + error.message);
    }
  };

  const handleDeletePatient = async (id: string) => {
    if (!(await confirmDialog({ title: 'Delete this patient record?', confirmLabel: 'Delete record', tone: 'danger' }))) {
      return;
    }

    try {
      // Delete patient from top-level patients collection
      const patientRef = doc(db, 'patients', id);
      await deleteDoc(patientRef);
      forgetHistoryPatients(institutionId, [id]);
      console.log('✅ Patient deleted from Firestore:', id);

      // Also delete from Supabase (background, non-blocking)
      deletePatientSync(id)
        .then(success => {
          if (success) {
            console.log('✅ Patient deleted from Supabase:', id);
          }
        })
        .catch(err => console.warn('⚠️ Supabase delete failed (non-critical):', err));

      // Real-time listener will automatically update the patient list
    } catch (error: any) {
      console.error('❌ Error deleting patient:', error);
      alert('Failed to delete patient: ' + error.message);
    }
  };

  const handleViewDetails = (patient: Patient) => {
    setPatientToView(patient);
    setShowPatientViewPage(true);
    // Push state to handle back button
    window.history.pushState({ patientView: true }, '');
  };

  // A patient opened from elsewhere (e.g. just admitted from a referral). The
  // live list may not hold the new record yet, so wait for it briefly.
  const [pendingOpenPatient, setPendingOpenPatient] = useState<{ id: string; since: number } | null>(null);
  const openPendingPatient = (patient: Patient) => {
    setPendingOpenPatient(null);
    if (enabledFacilities.includes(patient.unit)) setSelectedUnit(patient.unit);
    if (patient.unit === Unit.NICU || patient.unit === Unit.SNCU) {
      setNicuView(matchesAdmissionTypeFilter(patient, 'Inborn') ? 'Inborn' : matchesAdmissionTypeFilter(patient, 'Outborn') ? 'Outborn' : 'All');
    }
    handleViewDetails(patient);
  };
  useEffect(() => {
    if (!pendingOpenPatient) return;
    const patient = patients.find((p) => p.id === pendingOpenPatient.id);
    if (patient) {
      openPendingPatient(patient);
      return;
    }
    // An older record is not in the live list: read it directly.
    let cancelled = false;
    if (!loading && !hasAllPatients) {
      getDoc(doc(db, 'patients', pendingOpenPatient.id))
        .then((snap) => {
          const data = snap.data();
          if (!cancelled && snap.exists() && data?.institutionId === institutionId) {
            openPendingPatient(toDashboardPatient(snap.id, data));
          }
        })
        .catch(() => { /* not readable yet: keep waiting for the live list */ });
    }
    const timer = window.setTimeout(() => {
      setPendingOpenPatient(null);
      void alertDialog({ title: 'Patient not found yet', message: 'The record was saved. Find the baby on the ward list (Outborn).' });
    }, Math.max(0, 10_000 - (Date.now() - pendingOpenPatient.since)));
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOpenPatient, patients, loading]);

  useReferralOutcomeSync(patients, { userEmail, userName: displayName || userEmail, userRole });

  const handleStepDownDischarge = async (patient: Patient) => {
    if (!(await confirmDialog({ title: `Discharge ${patient.name} from step down?`, message: 'This will be their final discharge from the hospital.', confirmLabel: 'Discharge' }))) {
      return;
    }

    try {
      const dischargeTimestamp = new Date().toISOString();
      const updatedPatient: Patient = {
        ...patient,
        outcome: 'Discharged',
        isStepDown: false,
        finalDischargeDate: dischargeTimestamp,
        releaseDate: dischargeTimestamp,
        lastUpdatedBy: userRole,
        lastUpdatedByEmail: userEmail,
        lastEditedAt: dischargeTimestamp
      };

      // Update patient in top-level patients collection
      await savePatientUpdate(updatedPatient, patient, 'exact');
      console.log('✅ Patient discharged from step down:', patient.id);

      // Sync to Supabase (background, non-blocking)
      if (institutionId) {
        syncPatientToSupabase(patient.id, updatedPatient, institutionId)
          .then(supabaseId => {
            if (supabaseId) console.log('✅ Step-down discharge synced to Supabase');
          })
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      // Real-time listener will automatically update the patient list
    } catch (error: any) {
      console.error('❌ Error discharging patient:', error);
      alert('Failed to discharge patient: ' + error.message);
    }
  };

  const handleReadmitFromStepDown = async (patient: Patient) => {
    const originalUnit = patient.stepDownFrom || patient.unit;
    const unitName = originalUnit === Unit.NICU ? 'NICU' : 'PICU';

    if (!(await confirmDialog({ title: `Readmit ${patient.name} back to ${unitName}?`, confirmLabel: 'Readmit' }))) {
      return;
    }

    try {
      const readmissionDateTime = new Date().toISOString();
      const updatedPatient: Patient = {
        ...patient,
        outcome: 'In Progress',
        unit: originalUnit,
        isStepDown: false,
        readmissionFromStepDown: true,
        readmissionDate: readmissionDateTime,
        lastUpdatedBy: userRole,
        lastUpdatedByEmail: userEmail,
        lastEditedAt: readmissionDateTime
      };

      // Update patient in top-level patients collection
      await savePatientUpdate(updatedPatient, patient, 'exact');
      console.log('✅ Patient readmitted from step down:', patient.id);

      // Sync to Supabase (background, non-blocking)
      if (institutionId) {
        syncPatientToSupabase(patient.id, updatedPatient, institutionId)
          .then(supabaseId => {
            if (supabaseId) console.log('✅ Readmission synced to Supabase');
          })
          .catch(err => console.warn('⚠️ Supabase sync failed (non-critical):', err));
      }

      // Real-time listener will automatically update the patient list
    } catch (error: any) {
      console.error('❌ Error readmitting patient:', error);
      alert('Failed to readmit patient: ' + error.message);
    }
  };

  const handleSelectUnit = (unit: Unit) => {
    setSelectedUnit(unit);
    // Reset to Inborn for NICU/SNCU, otherwise 'All' is fine (won't be shown anyway for other units)
    if (unit === Unit.NICU || unit === Unit.SNCU) {
      setNicuView('Inborn');
    }

    // Notify parent of unit change
    if (onUnitChange) {
      onUnitChange(unit);
    }

    // Save selected unit to localStorage for persistence
    try {
      localStorage.setItem('selectedUnit', unit);
    } catch (error) {
      console.warn('Failed to save selectedUnit to localStorage:', error);
    }
  };





  // Add-patient choice and observation form: rendered on the home view AND
  // over the patient registry, so "Add" in the app shell works from both.
  const addPatientModals = (
    <>
      <AddPatientChoiceModal
        isOpen={showAddPatientChoice}
        onClose={() => setShowAddPatientChoice(false)}
        onSelectAdmission={() => {
          setShowAddPatientChoice(false);
          if (onShowAddPatient) {
            onShowAddPatient(null, selectedUnit);
          }
        }}
        onSelectObservation={() => {
          setShowAddPatientChoice(false);
          setShowObservationForm(true);
        }}
        selectedUnit={selectedUnit}
      />
      {showObservationForm && (
        <ObservationPatientForm
          onClose={() => setShowObservationForm(false)}
          onSuccess={() => {
            handleRefresh();
          }}
          selectedUnit={selectedUnit}
          institutionId={institutionId || ''}
          userEmail={userEmail || ''}
        />
      )}
    </>
  );

  // Desktop Deaths Analysis Page
  if (showDeathsAnalysis) {
    if (!hasAllPatients) {
      return patientHistory.status === 'error' ? (
        <EmptyState
          className="mt-10"
          title="Could not load the unit's records"
          description="Check your connection and try again."
          action={<Button variant="secondary" onClick={refreshHistory}>Try again</Button>}
        />
      ) : (
        <PageLoader label="Loading the unit's records…" />
      );
    }
    return (
      <DeathAnalyticsPage
        patients={patients}
        institutionName={institutionName || 'Unknown Institution'}
        selectedUnit={selectedUnit}
        onBack={() => setShowDeathsAnalysis(false)}
        userRole={userRole}
      />
    );
  }

  // Show full-page patient view instead of modal (professional layout)
  // This must come BEFORE showPatientDetailsPage check
  if (showPatientViewPage && patientToView) {
    return (
      <PatientViewPage
        patient={patientToView}
        onBack={() => {
          // Mark that we handled this locally so App.tsx doesn't close the patient list
          (window as any).__patientViewBackHandled = true;
          setShowPatientViewPage(false);
          setPatientToView(null);
          // Go back in history to remove the 'patientView' state
          window.history.back();
          // Reset flag after a delay to ensure popstate handler in App sees it
          setTimeout(() => {
            (window as any).__patientViewBackHandled = false;
          }, 300);
        }}
        onEdit={handleEditPatient}
        canEdit={hasRole(UserRole.Doctor) || hasRole(UserRole.Nurse) || hasRole(UserRole.DataOperator) || hasRole(UserRole.Admin) || hasRole(UserRole.SuperAdmin)}
        canWriteClinicalNotes={hasRole(UserRole.Doctor) || hasRole(UserRole.Admin) || hasRole(UserRole.SuperAdmin)}
        userEmail={userEmail || ''}
        userName={displayName || userEmail?.split('@')[0] || 'User'}
        userRole={userRole}
        onPatientUpdate={async (updatedPatient, base) => {
          // Save only the fields that changed (see services/patientWrites)
          if (updatedPatient.id) {
            await persistPatientUpdate(updatedPatient, base);
            // Update local state
            setPatientToView(updatedPatient);
          }
        }}
      />
    );
  }

  if (showPatientDetailsPage) {
    return (
      <>
      <PatientDetailsPage
        patients={patients}
        selectedUnit={selectedUnit}
        onBack={() => window.history.back()}
        onViewDetails={handleViewDetails}
        onEdit={handleEditPatient}
        userRole={userRole}
        allRoles={allRoles}
        observationPatients={observationPatients}
        completedObservationPatients={completedObservationPatients}
        onLoadObservationHistory={loadObservationHistory}
        loadingObservationHistory={loadingObservationHistory}
        observationHistoryLoaded={observationHistoryLoaded}
        institutionId={institutionId}
        userEmail={userEmail || ''}
        userName={displayName || userEmail?.split('@')[0] || 'User'}
        shiftStartTime={institutionShiftStartTime}
        olderRecords={hasAllPatients ? undefined : patientHistory.status === 'error' ? 'error' : 'loading'}
        onRetryOlderRecords={refreshHistory}
        onPatientUpdate={async (updatedPatient, base) => {
          // Save only the fields that changed (see services/patientWrites)
          if (updatedPatient.id) {
            await persistPatientUpdate(updatedPatient, base);
            // The live list updates itself; keep an older record's copy in step too.
            patchHistoryPatient(institutionId, updatedPatient);
          }
        }}
        onPatientsDeleted={(deletedIds) => {
          // The live list updates itself; drop older records from the loaded history.
          if (deletedIds) forgetHistoryPatients(institutionId, deletedIds);
          else refreshHistory();
        }}
        onShowReferrals={onShowReferrals}
        onConvertObservationToAdmission={(observationPatient) => {
          // Open patient form pre-filled with observation data
          setShowPatientDetailsPage(false);
          if (onShowAddPatient) {
            const now = new Date().toISOString();
            const partialPatient: Partial<Patient> & { _fromObservationId?: string } = {
              name: observationPatient.babyName,
              motherName: observationPatient.motherName,
              dateOfBirth: observationPatient.dateOfBirth,
              unit: observationPatient.unit,
              admissionType: (observationPatient.admissionType as AdmissionType) || AdmissionType.Inborn,
              institutionId: observationPatient.institutionId,
              admissionDate: now,
              admissionDateTime: now,
              outcome: 'In Progress',
              gender: observationPatient.gender,
              // Store the observation patient ID to update after admission
              _fromObservationId: observationPatient.id,
            };
            onShowAddPatient(partialPatient as Patient, observationPatient.unit);
          }
        }}
        onHandoverObservation={async (observationPatient) => {
          // Handover observation patient to mother - track the time
          try {
            const now = new Date().toISOString();
            const observationRef = doc(db, 'observationPatients', observationPatient.id);

            // Calculate observation duration for logging
            const startTime = new Date(observationPatient.dateOfObservation);
            const endTime = new Date(now);
            const durationMs = endTime.getTime() - startTime.getTime();
            const durationHours = Math.floor(durationMs / (1000 * 60 * 60));
            const durationMinutes = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60));

            await deleteDoc(observationRef);

            console.log(`✅ Observation patient ${observationPatient.babyName} handed over to mother after ${durationHours}h ${durationMinutes}m`);

            // Real-time listener will update the list automatically
          } catch (error) {
            console.error('❌ Error handing over observation patient:', error);
            alert('Failed to handover patient. Please try again.');
          }
        }}
        doctors={doctors}
      />
      {addPatientModals}
      </>
    );
  }

  // Show loading state with native skeleton
  if (loading) {
    return <DashboardSkeleton />;
  }

  const periodText = PERIOD_TEXT[dateFilter.period] || dateFilter.period.toLowerCase();
  const hourNow = new Date().getHours();
  const greeting = hourNow < 12 ? 'Good morning' : hourNow < 17 ? 'Good afternoon' : 'Good evening';
  const todayText = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const isNeonatalUnit = selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU;
  const inCareNow = unitPatients
    .filter((p) => getCanonicalOutcome(p) === 'In Progress')
    .sort((a, b) => new Date(b.admissionDateTime || b.admissionDate).getTime() - new Date(a.admissionDateTime || a.admissionDate).getTime());
  const daysInUnit = (p: Patient) => {
    const admitted = new Date(p.admissionDateTime || p.admissionDate).getTime();
    if (Number.isNaN(admitted)) return null;
    return Math.max(1, Math.ceil((Date.now() - admitted) / 86_400_000));
  };
  const openRegistry = (filter?: OutcomeFilter) => {
    haptics.tap();
    if (filter) setOutcomeFilter(filter);
    setShowPatientDetailsPage(true);
    window.history.pushState({ page: 'patientList' }, '', window.location.pathname);
  };
  const canClinicalTools = hasRole(UserRole.Admin) || hasRole(UserRole.Doctor);
  const canAddPatients = userRole !== UserRole.Official && (
    hasRole(UserRole.Doctor) || hasRole(UserRole.Nurse) || hasRole(UserRole.DataOperator) ||
    hasRole(UserRole.Admin) || hasRole(UserRole.SuperAdmin) || hasRole(UserRole.DistrictAdmin)
  );

  const patientRow = (patient: Patient, meta?: React.ReactNode) => {
    const day = daysInUnit(patient);
    return (
      <li key={patient.id}>
        <button
          type="button"
          onClick={() => handleViewDetails(patient)}
          className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted sm:px-5"
        >
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-700">
            {initialsOf(patient.name || '?')}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-ink">{patient.name}</span>
            <span className="block truncate text-sm text-ink-muted">
              {getFormattedAge(patient.dateOfBirth, patient.age, patient.ageUnit)} · {patient.gender}
              {patient.diagnosis ? <span className="hidden sm:inline"> · {patient.diagnosis}</span> : null}
            </span>
            {meta}
          </span>
          <span className="shrink-0 text-right">
            {day !== null && <span className="block text-sm font-semibold tabular-nums text-ink">Day {day}</span>}
            <span className="block text-xs text-ink-subtle">
              {new Date(patient.admissionDateTime || patient.admissionDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </span>
          </span>
          <ChevronRight aria-hidden="true" className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" />
        </button>
      </li>
    );
  };

  return (
    <>
      <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6 lg:px-8">
        {/* ── Page header: who / where / when ─────────────────────────── */}
        <header className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <p className="truncate text-sm text-ink-muted">
                {userRole === UserRole.Official ? institutionName : `${greeting}${displayName ? `, ${displayName}` : ''}`}
                <span className="hidden sm:inline"> · {todayText}</span>
              </p>
              <h1 className="mt-0.5 text-2xl font-semibold text-ink">{UNIT_SHORT[selectedUnit] || selectedUnit} overview</h1>
              {periodLoading && (
                <p role="status" className="mt-1 flex items-center gap-1.5 text-xs text-ink-subtle">
                  <span aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-line border-t-primary-600" />
                  Loading records for this period…
                </p>
              )}
              {periodLoadFailed && (
                <p role="alert" className="mt-1 text-xs text-warning-700">
                  Older records could not be loaded, so totals cover recent stays only.{' '}
                  <button type="button" onClick={refreshHistory} className="font-medium underline underline-offset-2">Try again</button>
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canClinicalTools && (
                <Button
                  size="sm"
                  variant={referralSoundEnabled ? 'subtle' : 'secondary'}
                  onClick={toggleReferralSound}
                  title="Play a short alarm when a new referral arrives"
                  leadingIcon={referralSoundEnabled ? <BellRing className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                  className="h-11 sm:h-10"
                >
                  <span className="sm:hidden">{referralSoundEnabled ? 'Alarm on' : 'Alarm off'}</span>
                  <span className="hidden sm:inline">{referralSoundEnabled ? 'Referral alarm on' : 'Referral alarm off'}</span>
                </Button>
              )}
              {userRole === UserRole.Official && onShowAnalytics && (
                <Button size="sm" variant="secondary" className="h-11 sm:h-10" leadingIcon={<BarChart3 className="h-4 w-4" />} onClick={onShowAnalytics}>
                  Unit performance
                </Button>
              )}
              <DateFilter value={dateFilter} onChange={setDateFilter} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {enabledFacilities.length > 1 && (
              <SegmentedControl
                ariaLabel="Unit"
                value={selectedUnit}
                onChange={(unit) => handleSelectUnit(unit as Unit)}
                options={enabledFacilities.map((unit) => ({ value: unit, label: UNIT_SHORT[unit] || unit }))}
              />
            )}
            {isNeonatalUnit && (
              <SegmentedControl
                ariaLabel="Admission type"
                value={nicuView}
                onChange={(view) => setNicuView(view as 'All' | 'Inborn' | 'Outborn')}
                options={[
                  { value: 'Inborn', label: 'Inborn' },
                  { value: 'Outborn', label: 'Outborn' },
                  { value: 'All', label: 'All' },
                ]}
              />
            )}
          </div>
        </header>

        {/* ── Key numbers ─────────────────────────────────────────────── */}
        <section aria-label="Key numbers" className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label="In care now"
              value={stats.patientsInCare}
              icon={<BedDouble className="h-4 w-4" />}
              tone="primary"
              emphasis
              hint={stats.inObservation ? `${stats.inProgress} admitted · ${stats.inObservation} observation` : 'Admitted, not discharged'}
              onClick={userRole !== UserRole.Official ? () => openRegistry('In Progress') : undefined}
            />
            <StatTile
              label={`Admissions ${periodText}`}
              value={stats.admissionsCount}
              icon={<UserPlus className="h-4 w-4" />}
              tone="neutral"
              emphasis
              hint={dateFilter.period === 'Today' ? 'Since shift start' : undefined}
            />
            <StatTile
              label={`Discharged ${periodText}`}
              value={stats.discharged}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="success"
              emphasis
            />
            <StatTile
              label="Mortality"
              value={stats.mortalityRate}
              icon={<Activity className="h-4 w-4" />}
              tone={stats.deceased > 0 ? 'critical' : 'neutral'}
              emphasis
              hint={`${stats.deceased} of ${stats.total} patient${stats.total === 1 ? '' : 's'} ${periodText}`}
            />
          </div>
          <Card padding="none" className="grid grid-cols-3 divide-x divide-line overflow-hidden">
            {[
              { label: 'Referred out', value: stats.referred, dot: 'bg-warning-500' },
              { label: 'Step down', value: stats.stepDown, dot: 'bg-teal-500', onClick: userRole !== UserRole.Official ? () => openRegistry('Step Down') : undefined },
              { label: 'Observation', value: activeObservationPatients.length, dot: 'bg-warning-500' },
            ].map((item) => {
              const content = (
                <>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted sm:text-sm">
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${item.dot}`} />
                    <span className="min-w-0">{item.label}</span>
                  </span>
                  <span className="mt-1 block text-xl font-semibold tabular-nums text-ink">{item.value}</span>
                </>
              );
              return item.onClick ? (
                <button key={item.label} type="button" onClick={item.onClick} className="min-w-0 px-3 py-3 text-left transition-colors hover:bg-primary-50/40 sm:px-4">
                  {content}
                </button>
              ) : (
                <div key={item.label} className="min-w-0 px-3 py-3 sm:px-4">{content}</div>
              );
            })}
          </Card>
        </section>

        {/* ── Patients ────────────────────────────────────────────────── */}
        {userRole !== UserRole.Official && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Card padding="none" as="section" aria-labelledby="in-care-heading">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <h2 id="in-care-heading" className="text-base font-semibold text-ink">In care now</h2>
                  <p className="truncate text-sm text-ink-muted">Newest admissions first · {UNIT_SHORT[selectedUnit] || selectedUnit}</p>
                </div>
                <Button variant="ghost" size="sm" trailingIcon={<ChevronRight className="h-4 w-4" />} onClick={() => openRegistry()}>
                  All patients
                </Button>
              </div>
              {inCareNow.length === 0 ? (
                <EmptyState
                  icon={<BedDouble className="h-6 w-6" />}
                  title="No patients in care"
                  description={`No active admissions in ${UNIT_SHORT[selectedUnit] || selectedUnit} for this view.`}
                  action={canAddPatients ? (
                    <Button size="sm" leadingIcon={<UserPlus className="h-4 w-4" />} onClick={() => setShowAddPatientChoice(true)}>Add patient</Button>
                  ) : undefined}
                />
              ) : (
                <>
                  <ul className="divide-y divide-line">{inCareNow.slice(0, 6).map((p) => patientRow(p))}</ul>
                  {inCareNow.length > 6 && (
                    <button type="button" onClick={() => openRegistry('In Progress')} className="flex h-11 w-full items-center justify-center gap-1 border-t border-line text-sm font-semibold text-primary-700 hover:bg-primary-50/50">
                      View {inCareNow.length - 6} more <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </>
              )}
            </Card>

            {/* Babies stepped down to the postnatal ward / mother side: not in
                the active count, but kept visible so staff can follow them. */}
            {stepDownPatients.length > 0 ? (
              <Card padding="none" as="section" aria-labelledby="step-down-heading">
                <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <h2 id="step-down-heading" className="flex items-center gap-2 text-base font-semibold text-ink">
                      Step down
                      <span className="rounded-full bg-teal-50 px-2 text-sm font-semibold tabular-nums text-teal-800 ring-1 ring-inset ring-teal-200">{stepDownPatients.length}</span>
                    </h2>
                    <p className="truncate text-sm text-ink-muted">Moved to postnatal ward / mother side · not using beds</p>
                  </div>
                  <Button variant="ghost" size="sm" trailingIcon={<ChevronRight className="h-4 w-4" />} onClick={() => openRegistry('Step Down')}>
                    View all
                  </Button>
                </div>
                <ul className="divide-y divide-line">
                  {stepDownPatients.slice(0, 5).map((patient) =>
                    patientRow(
                      patient,
                      patient.stepDownLocation || patient.stepDownDate ? (
                        <span className="mt-0.5 block truncate text-xs font-medium text-teal-700">
                          {patient.stepDownLocation ? `→ ${patient.stepDownLocation}` : 'Stepped down'}
                          {patient.stepDownDate ? ` · ${new Date(patient.stepDownDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                        </span>
                      ) : undefined,
                    ),
                  )}
                </ul>
              </Card>
            ) : (
              <Card padding="none" as="section" className="hidden xl:block">
                <div className="border-b border-line px-5 py-3">
                  <h2 className="text-base font-semibold text-ink">Step down</h2>
                  <p className="text-sm text-ink-muted">Babies moved to postnatal ward / mother side</p>
                </div>
                <EmptyState icon={<ArrowDownToLine className="h-6 w-6" />} title="No step-down babies" description="Babies you step down appear here until final discharge." />
              </Card>
            )}
          </div>
        )}

        {/* ── Beds ────────────────────────────────────────────────────── */}
        <BedOccupancy patients={unitPatients} bedCapacity={bedCapacity} availableUnits={enabledFacilities} observationPatients={activeObservationPatients} nicuView={nicuView} />

        {selectedPatientForAI && (
          <AIClinicalAssistant
            patient={selectedPatientForAI}
            onClose={() => setSelectedPatientForAI(null)}
            allPatients={patients}
          />
        )}

        {showSmartHandoff && institutionName && (
          <SmartHandoff
            patients={unitPatients}
            unit={selectedUnit}
            onClose={() => setShowSmartHandoff(false)}
          />
        )}

      </div>

      {addPatientModals}
    </>
  );
};

export default Dashboard;
