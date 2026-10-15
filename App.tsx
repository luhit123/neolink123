import React, { useState, useEffect, Suspense, lazy } from 'react';
import { confirmDialog } from './utils/confirmDialog';
import { User, onAuthStateChanged } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { MotionConfig, motion } from 'framer-motion';
import { auth, db, functions, authReady } from './firebaseConfig';
import ErrorBoundary from './components/core/ErrorBoundary';
import Login from './components/Login';
import Header from './components/Header';
import { UserRole, UserProfile, Patient, Unit, InstitutionUser, Official, ObservationOutcome } from './types';
import { animations } from './theme/material3Theme';
import SharedBottomNav from './components/SharedBottomNav';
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
  const [triggerQuickActions, setTriggerQuickActions] = useState(0);
  const [institutionDoctors, setInstitutionDoctors] = useState<string[]>([]);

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

  const handleBottomNavAction = (tab: 'home' | 'patients' | 'analytics' | 'more') => {
    // Reset secondary pages to show Dashboard
    if (tab === 'home') {
      setShowReferralManagement(false);
      setShowAddPatientPage(false);
      setShowAnalyticsPage(false);
      setShowPatientList(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (tab === 'patients') {
      setShowReferralManagement(false);
      setShowAddPatientPage(false);
      setShowAnalyticsPage(false);
      setShowPatientList(true);
      // Push history state for back button
      window.history.pushState({ page: 'patientList' }, '', window.location.pathname);
    } else if (tab === 'analytics') {
      // Navigate to dedicated analytics page
      setShowReferralManagement(false);
      setShowAddPatientPage(false);
      setShowPatientList(false);
      setShowAnalyticsPage(true);
      window.history.pushState({ page: 'analytics' }, '', window.location.pathname);
    } else if (tab === 'more') {
      console.log('🔘 App: More tab clicked calling setTriggerQuickActions');
      setShowReferralManagement(false);
      setShowAddPatientPage(false);
      setShowAnalyticsPage(false);
      setShowPatientList(false);
      // Trigger quick actions in dashboard
      setTimeout(() => {
        console.log('🔘 App: Setting triggerQuickActions');
        setTriggerQuickActions(prev => prev + 1);
      }, 100);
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
      <div className="flex min-h-screen items-center justify-center neolink-app p-4">
        <div className="w-full max-w-md rounded-3xl border border-sky-100 bg-white p-8 shadow-[0_20px_50px_-20px_rgba(14,165,233,0.28)]">
          <>
              <div className="flex justify-center mb-6">
                <div className="bg-amber-50 border border-amber-100 p-4 rounded-full">
                  <svg className="w-16 h-16 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
              </div>

              <h1 className="text-center text-2xl font-semibold text-slate-900">
                Account not authorized
              </h1>
              <p className="mt-2 text-center text-sm leading-6 text-slate-600">
                This account is not currently linked to an active NeoLink role. Access is managed by the SuperAdmin or Institution Admin.
              </p>

              <div className="bg-sky-50 border border-sky-100 rounded-lg p-4 mb-6">
                <div className="flex items-center gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Signed-in account</p>
                    <p className="mt-2 truncate text-sm font-medium text-slate-900">{user?.email}</p>
                    {accessMessage && <p className="mt-2 text-xs text-slate-500">{accessMessage}</p>}
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                <button
                  onClick={() => {
                    setAccessDenied(false);
                    setAccessMessage('');
                    setLoading(true);
                    if (user) void loadUserProfile(user);
                  }}
                  className="w-full rounded-xl bg-sky-500 px-4 py-3 font-semibold text-white transition hover:bg-sky-600 shadow-md shadow-sky-500/20"
                >
                  Re-check access
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 font-semibold text-slate-700 transition hover:bg-sky-50"
                >
                  Sign out
                </button>
              </div>

              <p className="mt-6 text-center text-xs leading-5 text-slate-500">
                Only SuperAdmin, shared Institution Admin, and Official accounts can sign in.
              </p>
          </>
        </div>
      </div>
    );
  }

  // User profile not loaded
  if (!userProfile) {
    return (
      <div className="neolink-app min-h-screen flex items-center justify-center pwa-full-height">
        <motion.div
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3 }}
        >
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-medical-teal"></div>
          <p className="text-slate-600 text-sm">Loading profile...</p>
        </motion.div>
      </div>
    );
  }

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
          canManageData={userProfile.role === UserRole.SuperAdmin}
          onBack={closeAIAnalysis}
        />
      </Suspense>
    );
  }

  // Show SuperAdmin Dashboard - SuperAdmins ONLY see this dashboard
  if (userProfile.role === UserRole.SuperAdmin && !superAdminViewingInstitution) {
    return (
      <div className="min-h-screen neolink-app text-slate-900">
        <Header
          userRole={UserRole.SuperAdmin}
          onLogout={handleLogout}
          collegeName="Super Admin Control System"
        />
        <main>
          <Suspense fallback={<DashboardSkeleton title="SuperAdmin Dashboard" />}>
            <SuperAdminDashboard
              userEmail={user.email!}
              onBack={handleLogout} // SuperAdmin logs out instead of going to regular dashboard
              onViewInstitutionDashboard={handleViewInstitutionDashboard}
              onOpenAIAnalysis={openAIAnalysis}
            />
          </Suspense>
        </main>
      </div>
    );
  }

  // Show Admin Dashboard
  if (showAdminPanel && userProfile.role === UserRole.Admin && userProfile.institutionId) {
    return (
      <div className="min-h-screen neolink-app text-slate-900">
        <Header
          userRole={userProfile.role}
          onLogout={handleLogout}
          collegeName={userProfile.institutionName}
          onShowReferrals={() => {
            setShowReferralManagement(true);
            window.history.pushState({ page: 'referrals' }, '', window.location.pathname);
          }}
        />
        <main>
          <div className="container mx-auto p-4 sm:p-6">
            <Suspense fallback={<DashboardSkeleton title="Admin Dashboard" />}>
              <AdminDashboard
                institutionId={userProfile.institutionId}
                institutionName={userProfile.institutionName!}
                adminEmail={user.email!}
                onBack={() => setShowAdminPanel(false)}
              />
            </Suspense>
          </div>
        </main>
      </div>
    );
  }

  // Show Official Dashboard (view-only access to institutions)
  if (userProfile.role === UserRole.Official && officialData) {
    return (
      <Suspense fallback={
        <div className="bg-slate-100 dark:bg-slate-900 min-h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-indigo-600 mx-auto mb-4"></div>
            <p className="text-slate-600 dark:text-slate-400 text-lg">Loading Official Dashboard...</p>
          </div>
        </div>
      }>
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
      <Suspense fallback={
        <div className="neolink-app min-h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-medical-blue mx-auto mb-4"></div>
            <p className="text-slate-600 text-lg">Loading Institution Dashboard...</p>
          </div>
        </div>
      }>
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
    return (
      <div className="min-h-screen neolink-app text-slate-900 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <Header
          userRole={userProfile.role}
          onLogout={handleLogout}
          collegeName={userProfile.institutionName}
          onShowReferrals={() => { }} // Already on referrals page
        />
        <main>
          <div className="container mx-auto p-0 sm:p-6">
            <Suspense fallback={
              <div className="neolink-app min-h-screen flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
              </div>
            }>
              <ReferralManagementPage
                institutionId={userProfile.institutionId}
                institutionName={userProfile.institutionName || ''}
                userEmail={user.email || ''}
                userRole={userProfile.role}
                userName={userProfile.displayName || ''}
                onBack={() => {
                  setShowReferralManagement(false);
                  window.history.replaceState({ page: 'app' }, '', window.location.pathname);
                }}
              />
            </Suspense>
          </div>
        </main>
        <SharedBottomNav
          activeTab="more" // Referrals is kind of 'more' or we can just leave it unset
          onTabChange={handleBottomNavAction}
          onAddPatient={() => {
            if (userProfile.role === UserRole.Admin) {
              setPatientToEdit(null);
              setDefaultUnitForAdd(undefined);
              setShowAddPatientPage(true);
            }
          }}
          showAddButton={false} // Use FAB if desired, or here we can show FAB? 
        // Actually user removed Add button from bar, so keep false
        />
      </div>
    );
  }

  // Show Analytics Page - Full dedicated analytics view (lazy loaded with its own data fetching)
  if (showAnalyticsPage && userProfile.institutionId) {
    return (
      <div className="min-h-screen neolink-app text-slate-900">
        <Suspense fallback={
          <div className="neolink-app min-h-screen flex items-center justify-center">
            <div className="text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-slate-600 text-lg">Loading Analytics...</p>
            </div>
          </div>
        }>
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
    return (
      <div className="min-h-screen neolink-app text-slate-900">
        <Suspense fallback={
          <div className="neolink-app min-h-screen flex items-center justify-center">
            <div className="text-center">
              <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-sky-500 mx-auto mb-4"></div>
              <p className="text-slate-600 text-lg">Loading report builder...</p>
            </div>
          </div>
        }>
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
      <Suspense fallback={
        <div className="bg-slate-100 h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
            <p className="text-slate-600 text-lg">Loading Patient Form...</p>
          </div>
        </div>
      }>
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
                await setDoc(patientRef, patientData as any);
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
                // Update existing patient
                const patientRef = doc(db, 'patients', patientData.id);
                await updateDoc(patientRef, patientData as any);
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
              <div className="min-h-screen neolink-app text-slate-900 no-double-tap-zoom">
                <Header
                  userRole={userProfile.role}
                  onLogout={handleLogout}
                  collegeName={userProfile.institutionName}
                  onShowReferrals={() => {
            setShowReferralManagement(true);
            window.history.pushState({ page: 'referrals' }, '', window.location.pathname);
          }}
                />

                <main>
                  <div className="container mx-auto p-4 sm:p-6">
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
                        setShowAdminPanel={setShowAdminPanel}
                        onShowReferrals={() => {
            setShowReferralManagement(true);
            window.history.pushState({ page: 'referrals' }, '', window.location.pathname);
          }}
                        onShowAddPatient={(patient: any, unit?: Unit) => {
                          setPatientToEdit(patient || null);
                          setDefaultUnitForAdd(unit);
                          setShowAddPatientPage(true);
                        }}
                        onShowAnalytics={() => {
                          setShowAnalyticsPage(true);
                          window.history.pushState({ page: 'analytics' }, '', window.location.pathname);
                        }}
                        onShowAIReports={() => {
                          setShowAIReportsPage(true);
                          aiReportsOpenedFromRef.current = 'dashboard';
                          window.history.pushState({ page: 'aiReports', from: 'dashboard' }, '', window.location.pathname);
                        }}
                        onShowAIAnalysis={openAIAnalysis}
                        showPatientList={showPatientList}
                        setShowPatientList={setShowPatientList}
                        triggerAnalyticsScroll={triggerAnalyticsScroll}
                        triggerQuickActions={triggerQuickActions}
                        doctors={institutionDoctors}
                        onUnitChange={setDashboardSelectedUnit}
                        onFacilitiesLoaded={setDashboardEnabledFacilities}
                      />
                    </Suspense>
                  </div>
                </main>

                <SharedBottomNav
                  activeTab={showPatientList ? 'patients' : 'home'}
                  onTabChange={handleBottomNavAction}
                  onAddPatient={() => {
                    // Add button removed from bar per user request, but handler kept if we re-enable
                    setPatientToEdit(null);
                    setDefaultUnitForAdd(undefined);
                    setShowAddPatientPage(true);
                  }}
                  showAddButton={false}
                />
              </div>
            </MotionConfig>
          </ErrorBoundary>
        </ChatProvider>
      </BackgroundSaveProvider>
    </QueryProvider>
  );
}

export default App;
