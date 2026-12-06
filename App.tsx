import React, { useState, useEffect, Suspense, lazy } from 'react';
import { confirmDialog } from './utils/confirmDialog';
import { User, onAuthStateChanged } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { MotionConfig } from 'framer-motion';
import { auth, db, functions, authReady } from './firebaseConfig';
import { savePatientUpdate } from './services/patientWrites';
import { withStay } from './services/patientStay';
import ErrorBoundary from './components/core/ErrorBoundary';
import Login from './components/Login';
import { UserRole, UserProfile, Patient, Unit, InstitutionUser, Official, ObservationOutcome } from './types';
import { animations } from './theme/material3Theme';
import AppShell, { ShellNavItem } from './components/shell/AppShell';
import NotificationBell from './components/NotificationBell';
import { Button, PageLoader } from './components/ui';
import type { DashboardShellCommand } from './components/Dashboard';
import { Activity, ArrowLeftRight, BarChart3, ClipboardList, FileText, House, Lock, Settings, Sparkles, Users } from 'lucide-react';
import { ChatProvider } from './contexts/ChatContext';
import { BackgroundSaveProvider } from './contexts/BackgroundSaveContext';
import BackgroundSaveIndicator from './components/BackgroundSaveIndicator';
import AutoUpdatePrompt from './components/AutoUpdatePrompt';
import { QueryProvider } from './providers/QueryProvider';
import { logout as signOutAndClear, getSessionMode } from './services/authService';
import { useIdleLogout } from './hooks/useIdleLogout';

// Lazy load heavy components
const Dashboard = lazy(() => import('./components/Dashboard'));
const SuperAdminDashboard = lazy(() => import('./components/SuperAdminDashboardEnhanced'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const OfficialDashboard = lazy(() => import('./components/OfficialDashboard'));
const ReferralManagementPage = lazy(() => import('./components/ReferralManagementPage'));
const PatientForm = lazy(() => import('./components/PatientForm'));
const AnalyticsPage = lazy(() => import('./components/AnalyticsPage'));
const AIReportsPage = lazy(() => import('./components/AIReportsPage'));
const ChangePasswordScreen = lazy(() => import('./components/ChangePasswordScreen'));
const AIAnalysisPage = lazy(() => import('./components/aiAnalysis/AIAnalysisPage'));

// Skeleton loading components
import { AppLoadingSkeleton, DashboardSkeleton } from './components/AppSkeleton';

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [institutionUserData, setInstitutionUserData] = useState<InstitutionUser | null>(null); // Full user data with allowedDashboards
  const [officialData, setOfficialData] = useState<Official | null>(null); // For Official role
  const [loading, setLoading] = useState(true);
  const [redirectChecked, setRedirectChecked] = useState(false);
  const [showSuperAdminPanel, setShowSuperAdminPanel] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showReferralManagement, setShowReferralManagement] = useState(false);
  const [showAddPatientPage, setShowAddPatientPage] = useState(false);
  const [showAnalyticsPage, setShowAnalyticsPage] = useState(false);
  const [showAIReportsPage, setShowAIReportsPage] = useState(false);
  const [showAIAnalysis, setShowAIAnalysis] = useState(false);
  const [patientToEdit, setPatientToEdit] = useState<any>(null);
  const [defaultUnitForAdd, setDefaultUnitForAdd] = useState<Unit | undefined>(undefined);
  const [dashboardSelectedUnit, setDashboardSelectedUnit] = useState<Unit>(Unit.NICU);
  const [dashboardEnabledFacilities, setDashboardEnabledFacilities] = useState<Unit[]>([Unit.NICU, Unit.PICU]);
  const [accessDenied, setAccessDenied] = useState(false);
  // Still on the password an admin generated for them: suggest changing it (optional).
  const [temporaryPassword, setTemporaryPassword] = useState(false);
  const [passwordPromptDismissed, setPasswordPromptDismissed] = useState(() => {
    try { return sessionStorage.getItem('neolink_password_prompt_later') === '1'; } catch { return false; }
  });
  const [accessMessage, setAccessMessage] = useState('');
  const [superAdminViewingInstitution, setSuperAdminViewingInstitution] = useState<{
    institutionId: string;
    institutionName: string;
  } | null>(null);

  // Navigation State
  const [showPatientList, setShowPatientList] = useState(false);
  const [triggerAnalyticsScroll, setTriggerAnalyticsScroll] = useState(0);
  const [institutionDoctors, setInstitutionDoctors] = useState<string[]>([]);

  // App-shell navigation state (sidebar on desktop, bottom bar on phones)
  const [shellCommand, setShellCommand] = useState<DashboardShellCommand | null>(null);
  const [unreadReferrals, setUnreadReferrals] = useState(0);
  const [dashboardSubView, setDashboardSubView] = useState<'mortality' | 'patient' | null>(null);

  // Refs for checking state inside popstate listener without re-binding
  const stateRef = React.useRef({
    showSuperAdminPanel,
    showAdminPanel,
    showReferralManagement,
    showAddPatientPage,
    showAnalyticsPage,
    showAIReportsPage,
    superAdminViewingInstitution,
    showPatientList,
    showAIAnalysis,
  });
  const aiReportsOpenedFromRef = React.useRef<'analytics' | 'dashboard'>('dashboard');

  // Update refs when state changes
  useEffect(() => {
    stateRef.current = {
      showSuperAdminPanel,
      showAdminPanel,
      showReferralManagement,
      showAddPatientPage,
      showAnalyticsPage,
      showAIReportsPage,
      superAdminViewingInstitution,
      showPatientList,
      showAIAnalysis,
    };
  }, [showSuperAdminPanel, showAdminPanel, showReferralManagement, showAddPatientPage, showAnalyticsPage, showAIReportsPage, superAdminViewingInstitution, showPatientList, showAIAnalysis]);

  const syncHistoryPage = (page: string, extra: Record<string, unknown> = {}) => {
    window.history.replaceState({ page, ...extra }, '', window.location.pathname);
  };

  const closeAIReportsToOrigin = () => {
    setShowAIReportsPage(false);
    if (aiReportsOpenedFromRef.current === 'analytics') {
      setShowAnalyticsPage(true);
      syncHistoryPage('analytics');
    } else {
      syncHistoryPage('app');
    }
  };

  // Load institution doctors when user profile is available
  useEffect(() => {
    const loadDoctors = async () => {
      if (userProfile?.institutionId) {
        try {
          const institutionDoc = await getDoc(doc(db, 'institutions', userProfile.institutionId));
          if (institutionDoc.exists()) {
            const data = institutionDoc.data();
            if (data.doctors && Array.isArray(data.doctors)) {
              setInstitutionDoctors(data.doctors);
            }
          }
        } catch (error) {
          console.error('❌ Error loading doctors:', error);
        }
      }
    };
    loadDoctors();
  }, [userProfile?.institutionId]);

  // Keep the browser tab/window identity aligned with the signed-in scope so
  // staff can distinguish institutions when several NeoLink tabs are open.
  useEffect(() => {
    const institutionName = superAdminViewingInstitution?.institutionName || userProfile?.institutionName;
    const scopeName = institutionName || (
      userProfile?.role === UserRole.SuperAdmin
        ? 'All Institutions'
        : userProfile?.role === UserRole.Official
          ? 'Network Oversight'
          : 'Clinical Records'
    );

    document.title = `${scopeName} · NeoLink Assam`;
  }, [superAdminViewingInstitution?.institutionName, userProfile?.institutionName, userProfile?.role]);

  // Access control for AI Reports page
  // Doctors may review clinical AI reports; nurses and data operators remain
  // in their operational entry workflows.
  useEffect(() => {
    if (showAIReportsPage && userProfile) {
      const canAccess = userProfile.role === UserRole.Admin ||
        userProfile.role === UserRole.SuperAdmin ||
        userProfile.role === UserRole.Doctor;
      if (!canAccess) {
        console.log('🚫 Access denied to AI Reports for role:', userProfile.role);
        setShowAIReportsPage(false);
      }
    }
  }, [showAIReportsPage, userProfile]);

  // Real-time listener for role changes (for immediate updates when SuperAdmin changes role)
  useEffect(() => {
    if (!user?.email || !userProfile?.institutionId || userProfile.role === UserRole.SuperAdmin) {
      return; // SuperAdmins don't need this listener
    }

    console.log('🔌 Setting up real-time role listener for current user');

    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        const userData = snapshot.data();
        const newRole = userData.role as UserRole;

        console.log('📡 Real-time update received. Role in users profile:', newRole);

        // Update state with latest role - React will only re-render if it's different
        setUserProfile(prev => {
          if (prev && prev.role !== newRole) {
            console.log('🔄 Role changed from', prev.role, 'to', newRole);
            return { ...prev, role: newRole };
          }
          return prev;
        });

        // Also update institutionUserData
        setInstitutionUserData(prev => {
          if (prev && prev.role !== newRole) {
            return { ...prev, role: newRole };
          }
          return prev;
        });
      }
    }, (error) => {
      console.error('❌ Error listening for role changes:', error);
    });

    return () => {
      console.log('🔌 Unsubscribing from role listener');
      unsubscribe();
    };
    // Note: Only depend on uid and institutionId, not role (to avoid loop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);


  // Smart back navigation — one owner: popstate closes overlays; UI onBack must not also call history.back()
  useEffect(() => {
    if (!window.history.state || !(window.history.state as { page?: string }).page) {
      window.history.replaceState({ page: 'root' }, '', window.location.pathname);
      window.history.pushState({ page: 'app' }, '', window.location.pathname);
    }

    const handlePopState = () => {
      if ((window as any).__patientViewBackHandled) {
        return;
      }
      if ((window as any).__aiReportsBackHandled) {
        (window as any).__aiReportsBackHandled = false;
        return;
      }

      const state = stateRef.current;

      if (state.showAIAnalysis) {
        setShowAIAnalysis(false);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showAddPatientPage) {
        setShowAddPatientPage(false);
        setPatientToEdit(null);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showAIReportsPage) {
        setShowAIReportsPage(false);
        if (aiReportsOpenedFromRef.current === 'analytics') {
          setShowAnalyticsPage(true);
          window.history.pushState({ page: 'analytics' }, '', window.location.pathname);
        } else {
          window.history.pushState({ page: 'app' }, '', window.location.pathname);
        }
        return;
      }

      if (state.showAnalyticsPage) {
        setShowAnalyticsPage(false);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showReferralManagement) {
        setShowReferralManagement(false);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showAdminPanel) {
        setShowAdminPanel(false);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.superAdminViewingInstitution) {
        setSuperAdminViewingInstitution(null);
        setShowSuperAdminPanel(true);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showSuperAdminPanel) {
        setShowSuperAdminPanel(false);
        window.history.pushState({ page: 'app' }, '', window.location.pathname);
        return;
      }

      if (state.showPatientList) {
        setShowPatientList(false);
        return;
      }

      // Main dashboard only — confirm before leaving the app shell
      // Stay in the app while asking; leave only if confirmed.
      window.history.pushState({ page: 'app' }, '', window.location.pathname);
      void confirmDialog({ title: 'Close NeoLink?', confirmLabel: 'Close app' }).then((confirmExit) => {
        if (confirmExit) window.history.go(-2);
      });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Combined email/password auth initialization effect.
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let mounted = true;

    const initializeAuth = async () => {
      try {
        // Wait for auth persistence to be ready before listening for sessions.
        console.log('🔄 Waiting for auth persistence...');
        await authReady;
        console.log('✅ Auth persistence ready');

        if (!mounted) return;

        // Set up the single Firebase Auth session listener.
        unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
          if (!mounted) return;

          try {
            if (firebaseUser) {
              console.log('👤 Auth state changed - user:', firebaseUser.email);
              if (!firebaseUser.email) {
                console.error('❌ User has no email');
                setAccessDenied(true);
                setAccessMessage('User account has no email address associated with it.');
                setUser(null);
                setUserProfile(null);
                setLoading(false);
                return;
              }
              setUser(firebaseUser);
              await loadUserProfile(firebaseUser);
            } else {
              console.log('👤 Auth state changed - no user');
              setUser(null);
              setUserProfile(null);
              setTemporaryPassword(false);
              setAccessDenied(false);
              setLoading(false);
            }
          } catch (error) {
            console.error('❌ Auth state change error:', error);
            setUser(null);
            setUserProfile(null);
            setLoading(false);
          }
        });

        if (mounted) setRedirectChecked(true);
      } catch (error) {
        console.error('❌ Auth initialization error:', error);
        if (mounted) {
          setLoading(false);
          setRedirectChecked(true);
        }
      }
    };

    initializeAuth();

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const loadUserProfile = async (firebaseUser: User, retryCount = 0) => {
    try {
      console.log('👤 Loading profile for:', firebaseUser.email);
      const email = firebaseUser.email?.toLowerCase();

      if (!email) {
        throw new Error('User email is missing');
      }

      // Refresh server-issued claims before checking the account profile. This
      // handles accounts provisioned while a browser session is already open.
      await firebaseUser.getIdToken(true);

      // Profile authorization and lookup happen server-side. Credential
      // collections are intentionally not readable by the browser because
      // some legacy records contain password/hash fields.
      const getAuthenticatedProfile = httpsCallable<
        Record<string, never>,
        {
          profile: UserProfile;
          institutionUserData: InstitutionUser | null;
          officialData: Official | null;
          temporaryPassword?: boolean;
        }
      >(functions, 'getAuthenticatedProfile');
      const profileResult = await getAuthenticatedProfile({});
      const { profile: serverProfile, institutionUserData: safeInstitutionUser, officialData: safeOfficial } = profileResult.data;

      setTemporaryPassword(profileResult.data.temporaryPassword === true);
      setUserProfile(serverProfile);
      setInstitutionUserData(safeInstitutionUser);
      setOfficialData(safeOfficial);
      setAccessDenied(false);
      if (serverProfile.role === UserRole.SuperAdmin) setShowSuperAdminPanel(true);
      setLoading(false);
      return;

    } catch (error: any) {
      // Account provisioning and the callable profile lookup can briefly race.
      // Retry once before showing the authorization boundary.
      if (retryCount === 0 && (error.code === 'permission-denied' || error.code === 'unauthenticated')) {
        await new Promise(resolve => setTimeout(resolve, 500));
        return loadUserProfile(firebaseUser, 1);
      }

      // Offline/unavailable is temporary - don't treat as error
      if (error.code === 'unavailable' || error.message?.includes('offline')) {
        console.warn('⚠️ Firestore temporarily offline - will auto-recover');
        // Don't set accessDenied - just wait for auto-recovery
        setLoading(false);
        return;
      }

      console.error('❌ Error loading user profile:', error.code || 'unknown');
      setAccessDenied(true);

      // Keep server/provider details out of the UI.
      let errorMsg = 'Error loading user profile. Please try again or contact support.';
      if (error.code === 'permission-denied') {
        errorMsg = 'Your account is not authorized to access NeoLink.';
      }
      setAccessMessage(errorMsg);
      setUserProfile(null);
    } finally {
      setLoading(false);
    }
  };

  const handleViewInstitutionDashboard = (institutionId: string, institutionName: string) => {
    setSuperAdminViewingInstitution({ institutionId, institutionName });
    setShowSuperAdminPanel(false); // Hide SuperAdmin panel when viewing institution
  };

  const openAIAnalysis = () => {
    setShowAIAnalysis(true);
    window.history.pushState({ page: 'ai-analysis' }, '', window.location.pathname);
  };

  const closeAIAnalysis = () => {
    setShowAIAnalysis(false);
    syncHistoryPage('app');
  };

  const handleBackFromInstitutionView = () => {
    setSuperAdminViewingInstitution(null);
    setShowSuperAdminPanel(true); // Show SuperAdmin panel again
  };

  const handleLogout = async () => {
    // Signs out, wipes the offline Firestore cache (patient data) and reloads.
    await signOutAndClear();
  };

  // Shared ward computers ("Remember me" unchecked): sign out after 30 idle minutes.
  useIdleLogout(!!user && getSessionMode() === 'shared', handleLogout);

  const handlePasswordChanged = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    await loadUserProfile(auth.currentUser);
  };

  // Wait for auth initialization before showing the login screen.
  if (loading || !redirectChecked) {
    return <AppLoadingSkeleton />;
  }

  // Not logged in.
  if (!user) {
    return <Login initialError={authError} />;
  }

  // Signed in with the password an admin generated: offer to change it now or later.
  if (temporaryPassword && !passwordPromptDismissed) {
    const remindLater = () => {
      try { sessionStorage.setItem('neolink_password_prompt_later', '1'); } catch { /* ignore */ }
      setPasswordPromptDismissed(true);
    };
    return (
      <Suspense fallback={<AppLoadingSkeleton />}>
        <ChangePasswordScreen onDone={handlePasswordChanged} onSkip={remindLater} onLogout={handleLogout} />
      </Suspense>
    );
  }

  // Access denied. Account creation and approval are managed by the existing
  // SuperAdmin / Institution Admin workflows; there is no self-service request.
  if (accessDenied) {
    return (
      <div className="neolink-app flex min-h-[var(--screen-h)] items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-8">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-warning-50 text-warning-700">
            <Lock className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-center text-xl font-semibold text-ink">Account not authorized</h1>
          <p className="mt-2 text-center text-sm leading-6 text-ink-muted">
            This account is not currently linked to an active NeoLink role. Access is managed by the SuperAdmin or Institution Admin.
          </p>

          <div className="mt-6 rounded-lg border border-line bg-surface-muted p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-subtle">Signed-in account</p>
            <p className="mt-1 truncate text-sm font-medium text-ink">{user?.email}</p>
            {accessMessage && <p className="mt-2 text-xs text-ink-muted">{accessMessage}</p>}
          </div>

          <div className="mt-6 space-y-2">
            <Button
              fullWidth
              size="lg"
              onClick={() => {
                setAccessDenied(false);
                setAccessMessage('');
                setLoading(true);
                if (user) void loadUserProfile(user);
              }}
            >
              Re-check access
            </Button>
            <Button fullWidth size="lg" variant="secondary" onClick={handleLogout}>Sign out</Button>
          </div>

          <p className="mt-6 text-center text-xs leading-5 text-ink-subtle">
            Only SuperAdmin, shared Institution Admin, and Official accounts can sign in.
          </p>
        </div>
      </div>
    );
  }

  // User profile not loaded
  if (!userProfile) {
    return (
      <PageLoader fullScreen label="Loading your profile…" />
    );
  }

  // ── App shell: one navigation model for hospital staff ─────────────────
  type ShellPage = 'home' | 'patients' | 'referrals' | 'analytics' | 'reports' | 'admin';
  const shellPage: ShellPage = showAdminPanel ? 'admin'
    : showReferralManagement ? 'referrals'
      : showAnalyticsPage ? 'analytics'
        : showAIReportsPage ? 'reports'
          : showPatientList ? 'patients'
            : 'home';
  const userRoles = [userProfile.role, ...(userProfile.allRoles ?? [])];
  const hasAnyRole = (...roles: UserRole[]) => userRoles.some((r) => roles.includes(r));
  const isClinicalLead = hasAnyRole(UserRole.Admin, UserRole.Doctor);
  const canAddPatient = userProfile.role !== UserRole.Official &&
    hasAnyRole(UserRole.Doctor, UserRole.Nurse, UserRole.DataOperator, UserRole.Admin, UserRole.SuperAdmin, UserRole.DistrictAdmin);
  const canOpenReports = userProfile.role === UserRole.Admin || userProfile.role === UserRole.SuperAdmin || userProfile.role === UserRole.Doctor;

  /** Switch between top-level pages. Sibling pages replace each other in
   *  history, so the back button always returns to Home rather than walking
   *  through every tab visited. */
  const goToShellPage = (page: ShellPage, command?: DashboardShellCommand['type']) => {
    const fromHome = shellPage === 'home';
    setShowReferralManagement(page === 'referrals');
    setShowAnalyticsPage(page === 'analytics');
    setShowAIReportsPage(page === 'reports');
    setShowAdminPanel(page === 'admin');
    setShowPatientList(page === 'patients');
    setShowAddPatientPage(false);
    if (page === 'reports') aiReportsOpenedFromRef.current = 'dashboard';
    if (page === 'home' || page === 'patients') {
      setShellCommand({ type: command ?? 'reset', nonce: Date.now() });
    }
    if (page === 'home') {
      if (!fromHome) syncHistoryPage('app');
    } else if (page !== shellPage) {
      const entry = { page: page === 'patients' ? 'patientList' : page === 'reports' ? 'aiReports' : page };
      if (fromHome) window.history.pushState(entry, '', window.location.pathname);
      else window.history.replaceState(entry, '', window.location.pathname);
    }
    window.scrollTo({ top: 0 });
  };

  const startAddPatient = () => {
    if (shellPage === 'home' || shellPage === 'patients') {
      setShellCommand({ type: 'add', nonce: Date.now() });
    } else {
      goToShellPage('home', 'add');
    }
  };

  const shellItems: ShellNavItem[] = [
    { key: 'home', label: 'Home', icon: House, section: 'ward', mobile: 'tab', onSelect: () => goToShellPage('home') },
    { key: 'patients', label: 'Patients', icon: Users, section: 'ward', mobile: 'tab', onSelect: () => goToShellPage('patients') },
    ...(isClinicalLead ? [{ key: 'referrals', label: 'Referrals', icon: ArrowLeftRight, section: 'ward' as const, mobile: 'tab' as const, badge: unreadReferrals, onSelect: () => goToShellPage('referrals') }] : []),
    ...(hasAnyRole(UserRole.Admin, UserRole.Doctor, UserRole.Nurse) ? [{ key: 'handoff', label: 'Shift handoff', icon: ClipboardList, section: 'ward' as const, mobile: 'more' as const, description: 'Summary of every patient for the next shift', onSelect: () => goToShellPage('home', 'handoff') }] : []),
    { key: 'analytics', label: 'Unit performance', icon: BarChart3, section: 'insights', mobile: isClinicalLead ? 'more' : 'tab', description: 'Quality scorecard, gaps and where babies die', onSelect: () => goToShellPage('analytics') },
    ...(isClinicalLead ? [{ key: 'mortality', label: 'Mortality review', icon: Activity, section: 'insights' as const, mobile: 'more' as const, description: 'Deaths, causes and death reviews', onSelect: () => goToShellPage('home', 'mortality') }] : []),
    ...(canOpenReports ? [{ key: 'reports', label: 'Report builder', icon: FileText, section: 'insights' as const, mobile: 'more' as const, description: 'Detailed reports to print or share', onSelect: () => goToShellPage('reports') }] : []),
    ...(isClinicalLead && userProfile.institutionId ? [{ key: 'ai-analysis', label: 'AI Analysis', icon: Sparkles, section: 'insights' as const, mobile: 'more' as const, description: 'Mortality-reduction analysis', onSelect: openAIAnalysis }] : []),
    ...(userProfile.role === UserRole.Admin ? [{ key: 'admin', label: 'Hospital admin', icon: Settings, section: 'manage' as const, mobile: 'more' as const, description: 'Beds, staff logins and settings', onSelect: () => goToShellPage('admin') }] : []),
  ];

  const activeShellKey = shellPage === 'home' && dashboardSubView === 'mortality' ? 'mortality' : shellPage;

  const renderShell = (content: React.ReactNode) => (
    <AppShell
      items={shellItems}
      active={activeShellKey}
      onAdd={canAddPatient ? startAddPatient : undefined}
      user={{
        name: institutionUserData?.displayName || userProfile.displayName || user.email || 'User',
        role: userProfile.role,
        email: user.email || undefined,
      }}
      institutionName={userProfile.institutionName}
      onLogout={handleLogout}
      onRefresh={() => window.location.reload()}
      renderBell={(placement) => userProfile.institutionId ? (
        <NotificationBell institutionId={userProfile.institutionId} userEmail={user.email || ''} placement={placement} />
      ) : null}
    >
      {content}
    </AppShell>
  );

  // AI Analysis (mortality reduction): SuperAdmins see everything; Officials see
  // their assigned institutions; hospital admins and doctors see their own
  // hospital. Sample data is visible to all of them.
  const hospitalAnalyst = !!userProfile.institutionId &&
    [userProfile.role, ...(userProfile.allRoles ?? [])].some((r) => r === UserRole.Admin || r === UserRole.Doctor);
  if (showAIAnalysis && (userProfile.role === UserRole.SuperAdmin || (userProfile.role === UserRole.Official && officialData) || hospitalAnalyst)) {
    const scope = userProfile.role === UserRole.SuperAdmin || (userProfile.role === UserRole.Official && officialData?.canViewAllInstitutions)
      ? { kind: 'all' as const }
      : userProfile.role === UserRole.Official
        ? { kind: 'institutions' as const, ids: officialData?.assignedInstitutionIds ?? [] }
        : { kind: 'institutions' as const, ids: [userProfile.institutionId!] };
    return (
      <Suspense fallback={<DashboardSkeleton title="AI Analysis" />}>
        <AIAnalysisPage
          scope={scope}
          onBack={closeAIAnalysis}
        />
      </Suspense>
    );
  }

  // Show SuperAdmin Dashboard - SuperAdmins ONLY see this dashboard
  if (userProfile.role === UserRole.SuperAdmin && !superAdminViewingInstitution) {
    return (
      <Suspense fallback={<PageLoader fullScreen label="Loading SuperAdmin…" />}>
        <SuperAdminDashboard
          userEmail={user.email!}
          onBack={handleLogout} // SuperAdmin signs out instead of going to a regular dashboard
          onViewInstitutionDashboard={handleViewInstitutionDashboard}
          onOpenAIAnalysis={openAIAnalysis}
        />
      </Suspense>
    );
  }

  // Show Admin Dashboard
  if (showAdminPanel && userProfile.role === UserRole.Admin && userProfile.institutionId) {
    return renderShell(
      <Suspense fallback={<PageLoader label="Loading hospital admin…" />}>
        <AdminDashboard
          institutionId={userProfile.institutionId}
          institutionName={userProfile.institutionName!}
          adminEmail={user.email!}
        />
      </Suspense>
    );
  }

  // Show Official Dashboard (view-only access to institutions)
  if (userProfile.role === UserRole.Official && officialData) {
    return (
      <Suspense fallback={<PageLoader fullScreen label="Loading dashboard…" />}>
        <OfficialDashboard
          official={officialData}
          userEmail={user.email!}
          onLogout={handleLogout}
          onOpenAIAnalysis={openAIAnalysis}
        />
      </Suspense>
    );
  }

  // Show SuperAdmin viewing institution dashboard
  if (superAdminViewingInstitution && userProfile.role === UserRole.SuperAdmin) {
    return (
      <Suspense fallback={<PageLoader fullScreen label="Loading hospital…" />}>
        <AdminDashboard
          institutionId={superAdminViewingInstitution.institutionId}
          institutionName={superAdminViewingInstitution.institutionName}
          adminEmail={user.email!}
          onBack={handleBackFromInstitutionView}
        />
      </Suspense>
    );
  }

  // Show Referral Management Page
  if (showReferralManagement && userProfile.institutionId) {
    return renderShell(
      <Suspense fallback={<PageLoader label="Loading referrals…" />}>
        <ReferralManagementPage
          institutionId={userProfile.institutionId}
          institutionName={userProfile.institutionName || ''}
          userEmail={user.email || ''}
          userRole={userProfile.role}
          userName={userProfile.displayName || userProfile.email || ''}
          onBack={() => goToShellPage('home')}
          onOpenPatient={(patientId) => {
            goToShellPage('home');
            setShellCommand({ type: 'open-patient', patientId, nonce: Date.now() });
          }}
        />
      </Suspense>
    );
  }

  // Show Analytics Page - Full dedicated analytics view (lazy loaded with its own data fetching)
  if (showAnalyticsPage && userProfile.institutionId) {
    return renderShell(
      <div className="min-h-screen text-ink">
        <Suspense fallback={<PageLoader label="Loading unit performance…" />}>
          <AnalyticsPage
            institutionId={userProfile.institutionId}
            selectedUnit={dashboardSelectedUnit}
            onSelectUnit={setDashboardSelectedUnit}
            enabledFacilities={dashboardEnabledFacilities}
            onBack={() => {
              setShowAnalyticsPage(false);
              syncHistoryPage('app');
            }}
            institutionName={userProfile.institutionName}
            onOpenAIAnalysis={isClinicalLead ? openAIAnalysis : undefined}
            onOpenDetailedBuilder={() => {
              aiReportsOpenedFromRef.current = 'analytics';
              setShowAnalyticsPage(false);
              setShowAIReportsPage(true);
              // Replace analytics entry so back from reports returns cleanly (no orphan stack)
              window.history.replaceState({ page: 'aiReports', from: 'analytics' }, '', window.location.pathname);
            }}
          />
        </Suspense>
      </div>
    );
  }

  // Show AI Reports Page - Full dedicated AI reports view
  // Admin, Doctor, and SuperAdmin roles can access AI Reports
  const canAccessAIReports = userProfile.role === UserRole.Admin ||
    userProfile.role === UserRole.SuperAdmin ||
    userProfile.role === UserRole.Doctor;

  if (showAIReportsPage && userProfile.institutionId && canAccessAIReports) {
    return renderShell(
      <div className="min-h-screen text-ink">
        <Suspense fallback={<PageLoader label="Loading report builder…" />}>
          <AIReportsPage
            institutionId={userProfile.institutionId}
            institutionName={userProfile.institutionName}
            selectedUnit={dashboardSelectedUnit}
            onSelectUnit={setDashboardSelectedUnit}
            enabledFacilities={dashboardEnabledFacilities}
            onBack={closeAIReportsToOrigin}
          />
        </Suspense>
      </div>
    );
  }

  // Show Add/Edit Patient Page - Full screen without app header for maximum space
  if (showAddPatientPage && userProfile.institutionId) {
    return (
      <Suspense fallback={<PageLoader fullScreen label="Opening patient form…" />}>
        <PatientForm
          patientToEdit={patientToEdit}
          onSave={async (patientData: Patient) => {
            try {
              console.log('💾 Saving patient from Add Patient page...');
              const now = new Date().toISOString();
              const fromObservationId = (patientData as any)._fromObservationId;

              // If from observation OR no patientToEdit, it's a NEW patient
              // patientToEdit with _fromObservationId means we're creating from observation (not updating)
              const isNewPatient = !patientToEdit || fromObservationId;

              if (isNewPatient) {
                // Add new patient
                const patientRef = doc(db, 'patients', patientData.id);
                await setDoc(patientRef, withStay(patientData) as any);
                console.log('✅ Patient added successfully with ID:', patientData.id);

                // If converted from observation, update the observation patient
                if (fromObservationId) {
                  try {
                    const observationRef = doc(db, 'observationPatients', fromObservationId);
                    await updateDoc(observationRef, {
                      outcome: ObservationOutcome.ConvertedToAdmission,
                      convertedToPatientId: patientData.id,
                      updatedAt: now
                    });
                    console.log('✅ Observation patient updated to ConvertedToAdmission:', fromObservationId);
                  } catch (obsError) {
                    console.error('⚠️ Failed to update observation patient:', obsError);
                  }
                }
              } else {
                // Update existing patient: write only the fields that changed, so a
                // colleague's note added while this form was open is kept.
                await savePatientUpdate(patientData, patientToEdit, 'exact');
                console.log('✅ Patient updated successfully:', patientData.id);
              }

              // Check if there are more siblings to add (for twins/triplets)
              const hasMoreSiblings = (patientData as any)._hasMoreSiblings;

              if (!hasMoreSiblings) {
                // Close the page after successful save (single birth or last sibling)
                setShowAddPatientPage(false);
                setPatientToEdit(null);
              }
              // Don't show alert for multiple births - the form handles its own UI
            } catch (error: any) {
              console.error('❌ Error saving patient:', error);
              alert('Failed to save patient: ' + error.message);
            }
          }}
          onClose={() => {
            setShowAddPatientPage(false);
            setPatientToEdit(null);
            setDefaultUnitForAdd(undefined);
          }}
          userRole={userProfile.role}
          defaultUnit={defaultUnitForAdd}
          institutionId={userProfile.institutionId}
          institutionName={userProfile.institutionName || ''}
          userEmail={user.email || ''}
          userName={userProfile.displayName}
          availableUnits={undefined}
          doctors={institutionDoctors}
        />
      </Suspense>
    );
  }

  // Main Application - Wrapped with QueryProvider, ErrorBoundary and MotionConfig
  return (
    <QueryProvider>
      <BackgroundSaveProvider>
        <ChatProvider>
          {/* Auto-update prompt for instant updates */}
          <AutoUpdatePrompt />

          {/* Background save indicator for clinical notes */}
          <BackgroundSaveIndicator />

          <ErrorBoundary>
            <MotionConfig
              transition={{
                type: 'spring',
                stiffness: 300,
                damping: 30,
              }}
              reducedMotion="user"
            >
              {renderShell(
                <div className="no-double-tap-zoom">
                  <Suspense fallback={<DashboardSkeleton title="Dashboard" />}>
                    <Dashboard
                      userRole={userProfile.role}
                      institutionId={userProfile.institutionId}
                      institutionName={userProfile.institutionName}
                      userEmail={user.email || ''}
                      displayName={institutionUserData?.displayName || userProfile.displayName}
                      allowedDashboards={institutionUserData?.allowedDashboards}
                      allRoles={userProfile.allRoles}
                      setShowSuperAdminPanel={setShowSuperAdminPanel}
                      setShowAdminPanel={(show: boolean) => show ? goToShellPage('admin') : goToShellPage('home')}
                      onShowReferrals={() => goToShellPage('referrals')}
                      onShowAddPatient={(patient: any, unit?: Unit) => {
                        setPatientToEdit(patient || null);
                        setDefaultUnitForAdd(unit);
                        setShowAddPatientPage(true);
                      }}
                      onShowAnalytics={() => goToShellPage('analytics')}
                      onShowAIReports={() => goToShellPage('reports')}
                      onShowAIAnalysis={openAIAnalysis}
                      showPatientList={showPatientList}
                      setShowPatientList={setShowPatientList}
                      triggerAnalyticsScroll={triggerAnalyticsScroll}
                      doctors={institutionDoctors}
                      onUnitChange={setDashboardSelectedUnit}
                      onFacilitiesLoaded={setDashboardEnabledFacilities}
                      shellCommand={shellCommand}
                      onShellCommandHandled={() => setShellCommand(null)}
                      onUnreadReferralsChange={setUnreadReferrals}
                      onSubViewChange={setDashboardSubView}
                    />
                  </Suspense>
                </div>
              )}
            </MotionConfig>
          </ErrorBoundary>
        </ChatProvider>
      </BackgroundSaveProvider>
    </QueryProvider>
  );
}

export default App;
