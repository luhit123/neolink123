import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { collection, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { BedCapacity, ObservationOutcome, ObservationPatient, Patient, Unit } from '../types';
import { DateFilterValue } from './DateFilter';
import DateFilter from './DateFilter';
import UnitSelection from './UnitSelection';
import NicuViewSelection from './NicuViewSelection';
import ReportsWorkspace from './ReportsWorkspace';
import { IconArrowLeft, IconChartBar, IconTrendingUp, IconCalendarStats, IconReportAnalytics } from '@tabler/icons-react';
import {
  calculatePercentage,
  getCanonicalOutcome,
  getPatientAdmissionDate,
  getPatientDeathDate,
  isPatientActiveDuringRange,
  matchesAdmissionTypeFilter,
  parseAnalyticsDate,
  toAnalyticsPatients,
} from '../utils/analytics';

// Lazy load heavy analytics components - only load when their tab is active
const AdvancedAnalytics = React.lazy(() => import('./AdvancedAnalytics'));
const TimeBasedAnalytics = React.lazy(() => import('./TimeBasedAnalytics'));

interface AnalyticsPageProps {
  institutionId: string;
  selectedUnit: Unit;
  onSelectUnit: (unit: Unit) => void;
  enabledFacilities: Unit[];
  onBack: () => void;
  institutionName?: string;
  onOpenDetailedBuilder?: () => void;
}

type AnalyticsView = 'overview' | 'trends' | 'mortality' | 'reports';

const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  institutionId,
  selectedUnit,
  onSelectUnit,
  enabledFacilities,
  onBack,
  institutionName,
  onOpenDetailedBuilder,
}) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [observationPatients, setObservationPatients] = useState<ObservationPatient[]>([]);
  const [bedCapacity, setBedCapacity] = useState<BedCapacity | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ period: 'This Month' });
  const [nicuView, setNicuView] = useState<'All' | 'Inborn' | 'Outborn'>('All');
  const [activeView, setActiveView] = useState<AnalyticsView>('overview');
  const [institutionShiftStartTime, setInstitutionShiftStartTime] = useState<string>('00:00');

  const normalizedPatients = useMemo(() => toAnalyticsPatients(patients), [patients]);

  // Load institution settings (shift start time)
  useEffect(() => {
    if (!institutionId) return;

    const loadSettings = async () => {
      try {
        const instDoc = await getDoc(doc(db, 'institutions', institutionId));
        if (instDoc.exists()) {
          const data = instDoc.data();
          if (data.shiftStartTime) {
            setInstitutionShiftStartTime(data.shiftStartTime);
          }
          if (data.bedCapacity) {
            setBedCapacity(data.bedCapacity as BedCapacity);
          }
        }
      } catch (err) {
        console.error('Error loading institution settings:', err);
      }
    };
    loadSettings();
  }, [institutionId]);

  // Load active observation records for occupancy and observation-gap context.
  // The query intentionally uses institutionId only; filtering the outcome in
  // memory avoids requiring a new composite index for the redesigned dashboard.
  useEffect(() => {
    if (!institutionId) {
      setObservationPatients([]);
      return;
    }

    const observationsRef = collection(db, 'observationPatients');
    const q = query(observationsRef, where('institutionId', '==', institutionId));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const active = snapshot.docs
          .map((snapshotDoc) => ({ ...snapshotDoc.data(), id: snapshotDoc.id } as ObservationPatient))
          .filter((observation) => observation.outcome === ObservationOutcome.InObservation);
        setObservationPatients(active);
      },
      (error) => {
        console.error('❌ Analytics: Error loading observation records:', error);
        setObservationPatients([]);
      }
    );

    return () => unsubscribe();
  }, [institutionId]);

  // Load patients only when analytics page is opened
  useEffect(() => {
    if (!institutionId) {
      setPatients([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    console.log('📊 Analytics: Loading patients for institution:', institutionId);

    const patientsRef = collection(db, 'patients');
    const q = query(patientsRef, where('institutionId', '==', institutionId));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const allPatients = snapshot.docs.map(doc => ({
          ...doc.data(),
          id: doc.id,
        } as Patient));

        setPatients(allPatients);
        setLoading(false);
        console.log('📊 Analytics: Loaded', allPatients.length, 'patients');
      },
      (error) => {
        console.error('❌ Analytics: Error loading patients:', error);
        setPatients([]);
        setLoading(false);
      }
    );

    return () => {
      console.log('📊 Analytics: Cleanup - unsubscribing from patients');
      unsubscribe();
    };
  }, [institutionId]);

  const getDateRange = (period: string, customDates?: { startDate?: string; endDate?: string }) => {
    let startDate: Date;
    let endDate: Date;
    const now = new Date();
    const [shiftHour, shiftMinute] = institutionShiftStartTime.split(':').map(Number);

    const periodIsMonth = /\d{4}-\d{2}/.test(period);

    if (periodIsMonth) {
      const [year, month] = period.split('-').map(Number);
      startDate = new Date(year, month - 1, 1, 0, 0, 0, 0);
      endDate = new Date(year, month, 0, 23, 59, 59, 999);
    } else {
      switch (period) {
        case 'Today':
          if (institutionShiftStartTime === '00:00') {
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
          } else {
            const currentHour = now.getHours();
            const currentMinute = now.getMinutes();
            if (currentHour < shiftHour || (currentHour === shiftHour && currentMinute < shiftMinute)) {
              startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, shiftHour, shiftMinute, 0, 0);
            } else {
              startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), shiftHour, shiftMinute, 0, 0);
            }
          }
          endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000 - 1);
          break;
        case 'This Week':
          if (institutionShiftStartTime === '00:00') {
            const day = now.getDay();
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day, 0, 0, 0, 0);
          } else {
            const day = now.getDay();
            startDate = new Date(now.getTime() - day * 24 * 60 * 60 * 1000);
            startDate.setHours(shiftHour, shiftMinute, 0, 0);
          }
          endDate = new Date();
          break;
        case 'This Month':
          startDate = new Date(now.getFullYear(), now.getMonth(), 1, shiftHour, shiftMinute, 0, 0);
          endDate = new Date();
          break;
        case 'Custom':
          if (customDates?.startDate && customDates?.endDate) {
            startDate = new Date(customDates.startDate);
            startDate.setHours(shiftHour, shiftMinute, 0, 0);
            endDate = new Date(customDates.endDate);
            endDate.setHours(shiftHour, shiftMinute, 0, 0);
            endDate = new Date(endDate.getTime() + 24 * 60 * 60 * 1000 - 1);
          } else {
            startDate = new Date(0);
            endDate = new Date();
          }
          break;
        default:
          startDate = new Date(0);
          endDate = new Date();
      }
    }

    return { startDate, endDate };
  };

  const baseUnitPatients = useMemo(() => {
    let filtered = normalizedPatients.filter(p => p.unit === selectedUnit);

    if ((selectedUnit === Unit.NICU || selectedUnit === Unit.SNCU) && nicuView !== 'All') {
      filtered = filtered.filter(p => matchesAdmissionTypeFilter(p, nicuView));
    }

    return filtered;
  }, [normalizedPatients, selectedUnit, nicuView]);

  // Keep analytics operational counts aligned with dashboard/registry:
  // include anyone active during the selected period (overlap), not only admitted within period.
  const unitPatients = useMemo(() => {
    if (dateFilter.period === 'All Time') return baseUnitPatients;

    if (dateFilter.period === 'Custom' && (!dateFilter.startDate || !dateFilter.endDate)) {
      return baseUnitPatients;
    }

    let filtered = baseUnitPatients;

    if (dateFilter.period !== 'All Time') {
      const { startDate, endDate } = getDateRange(dateFilter.period, {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });

      filtered = filtered.filter(p => {
        return isPatientActiveDuringRange(p, { startDate, endDate });
      });
    }

    return filtered;
  }, [baseUnitPatients, dateFilter, institutionShiftStartTime]);

  // Calculate stats
  const stats = useMemo(() => {
    const total = unitPatients.length;
    const deceased = unitPatients.filter(p => getCanonicalOutcome(p) === 'Deceased').length;
    const discharged = unitPatients.filter(p => getCanonicalOutcome(p) === 'Discharged').length;
    const referred = unitPatients.filter(p => getCanonicalOutcome(p) === 'Referred').length;
    const inProgress = unitPatients.filter(p => getCanonicalOutcome(p) === 'In Progress').length;
    let stepDown = 0;
    if (dateFilter.period === 'All Time') {
      stepDown = unitPatients.filter(p => p.stepDownDate).length;
    } else {
      const { startDate, endDate } = getDateRange(dateFilter.period, {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });
      stepDown = unitPatients.filter(p => {
        const d = parseAnalyticsDate(p.stepDownDate);
        return d ? d >= startDate && d <= endDate : false;
      }).length;
    }
    const mortalityRate = calculatePercentage(deceased, total, 1);
    const dischargeRate = calculatePercentage(discharged, total, 1);
    const referralRate = calculatePercentage(referred, total, 1);
    const survivalRate = calculatePercentage(total - deceased, total, 1);

    return { total, deceased, discharged, referred, inProgress, stepDown, mortalityRate, dischargeRate, referralRate, survivalRate };
  }, [unitPatients, dateFilter, institutionShiftStartTime]);

  const viewTabs = [
    { id: 'overview' as const, label: 'Overview', icon: IconChartBar },
    { id: 'trends' as const, label: 'Trends', icon: IconTrendingUp },
    { id: 'mortality' as const, label: 'Quality & Mortality', icon: IconCalendarStats },
    { id: 'reports' as const, label: 'Reports', icon: IconReportAnalytics },
  ];

  // Loading skeleton
  if (loading) {
    return (
      <div className="min-h-screen neolink-app">
        <div className="sticky top-0 z-40 border-b border-sky-100 bg-white/95 backdrop-blur">
          <div className="mx-auto max-w-7xl px-4 py-4">
            <div className="flex items-center gap-3">
              <button onClick={onBack} className="rounded-xl border border-sky-100 bg-sky-50 p-2 text-sky-700 transition hover:bg-sky-100">
                <IconArrowLeft size={22} />
              </button>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">Clinical intelligence</p>
                <h1 className="text-xl font-bold text-slate-900">Analytics</h1>
              </div>
            </div>
          </div>
        </div>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
            <p className="text-sm text-slate-500">Loading analytics…</p>
          </div>
        </div>
      </div>
    );
  }

  const snapshotMetrics = [
    { label: 'Total', value: stats.total, tone: 'text-slate-900' },
    { label: 'Active', value: stats.inProgress, tone: 'text-sky-700' },
    { label: 'Discharged', value: stats.discharged, tone: 'text-emerald-700' },
    { label: 'Referred', value: stats.referred, tone: 'text-amber-700' },
    { label: 'Step down', value: stats.stepDown, tone: 'text-cyan-700' },
    { label: 'Deaths', value: stats.deceased, tone: 'text-rose-700' },
    { label: 'Mortality', value: `${stats.mortalityRate.toFixed(1)}%`, tone: 'text-rose-700' },
    { label: 'Survival', value: `${stats.survivalRate.toFixed(1)}%`, tone: 'text-emerald-700' },
  ];

  return (
    <div className="min-h-screen neolink-app">
      <div className="sticky top-0 z-40 border-b border-sky-100 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={onBack}
                className="rounded-xl border border-sky-100 bg-sky-50 p-2 text-sky-700 transition hover:bg-sky-100"
              >
                <IconArrowLeft size={22} />
              </button>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">Clinical intelligence</p>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Analytics dashboard</h1>
                {institutionName && <p className="truncate text-xs text-slate-500">{institutionName}</p>}
              </div>
            </div>
            {activeView !== 'overview' && <DateFilter value={dateFilter} onChange={setDateFilter} />}
          </div>

          {activeView !== 'overview' && (
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <UnitSelection
                selectedUnit={selectedUnit}
                onSelectUnit={onSelectUnit}
                availableUnits={enabledFacilities}
              />
              {selectedUnit === Unit.NICU && (
                <>
                  <div className="h-5 w-px bg-sky-100" />
                  <NicuViewSelection selectedView={nicuView} onSelectView={setNicuView} />
                </>
              )}
            </div>
          )}

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {viewTabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveView(tab.id)}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  activeView === tab.id
                    ? 'bg-sky-500 text-white shadow-md shadow-sky-500/20'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                <tab.icon size={17} />
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="border-b border-sky-100 bg-sky-50/50">
        <div className="mx-auto max-w-7xl px-4 py-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Operational snapshot</h2>
              <p className="text-xs text-slate-500">Filtered cohort for the current unit and period</p>
            </div>
            <span className="rounded-lg border border-sky-100 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700">
              {dateFilter.period}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {snapshotMetrics.map((metric) => (
              <div key={metric.label} className="rounded-xl border border-sky-100 bg-white px-3 py-2.5 text-center shadow-sm">
                <p className={`text-lg font-bold tracking-tight sm:text-xl ${metric.tone}`}>{metric.value}</p>
                <p className="text-[11px] font-medium text-slate-500">{metric.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <motion.div
          key={activeView}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          {activeView === 'overview' && (
            <React.Suspense fallback={
              <div className="flex items-center justify-center min-h-[40vh]">
                <div className="text-center">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-sky-500 mx-auto mb-3"></div>
                  <p className="text-sm text-slate-500">Loading analytics overview...</p>
                </div>
              </div>
            }>
              <AdvancedAnalytics
                patients={unitPatients}
                selectedUnit={selectedUnit}
                dateFilter={dateFilter}
              />
            </React.Suspense>
          )}

          {activeView === 'trends' && (
            <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-sky-600">Trends</p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">Time-based patterns</h2>
                <p className="mt-1 text-sm text-slate-500">Admissions, discharges, and outcomes across the selected period.</p>
              </div>
              <React.Suspense fallback={
                <div className="flex min-h-[30vh] items-center justify-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                </div>
              }>
                <TimeBasedAnalytics
                  patients={unitPatients}
                  period={dateFilter.period}
                  startDate={dateFilter.startDate}
                  endDate={dateFilter.endDate}
                />
              </React.Suspense>
            </div>
          )}

          {activeView === 'mortality' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-rose-600">Quality</p>
                  <h2 className="mt-1 text-xl font-bold text-slate-900">Mortality & survival</h2>
                  <p className="mt-1 text-sm text-slate-500">Filter-aware quality metrics for the current cohort.</p>
                </div>

                <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    { label: 'Total deaths', value: stats.deceased, tone: 'text-rose-700' },
                    { label: 'Mortality rate', value: `${stats.mortalityRate.toFixed(1)}%`, tone: 'text-rose-700' },
                    { label: 'Total admitted', value: stats.total, tone: 'text-slate-900' },
                    { label: 'Survival rate', value: `${stats.survivalRate.toFixed(1)}%`, tone: 'text-emerald-700' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-sky-100 bg-sky-50/40 p-4">
                      <p className={`text-3xl font-bold tracking-tight ${item.tone}`}>{item.value}</p>
                      <p className="mt-1 text-sm text-slate-600">{item.label}</p>
                    </div>
                  ))}
                </div>

                <div className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
                  stats.total === 0
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : stats.deceased === 0
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-sky-100 bg-sky-50/60 text-slate-700'
                }`}>
                  <p className="font-semibold">
                    {stats.total === 0
                      ? 'No admissions in current filters.'
                      : stats.deceased === 0
                        ? 'No deaths detected in current filters.'
                        : 'Survival and mortality are calculated from the filtered cohort.'}
                  </p>
                  <p className="mt-1 text-xs opacity-80">
                    {stats.total === 0
                      ? 'Adjust date or unit filters to review quality metrics.'
                      : `Survival = (${stats.total} − ${stats.deceased}) / ${stats.total} = ${stats.survivalRate.toFixed(1)}%`}
                  </p>
                </div>

                {stats.deceased > 0 && (
                  <div>
                    <h3 className="mb-3 text-base font-bold text-slate-900">Recent deaths</h3>
                    <div className="max-h-96 space-y-2 overflow-y-auto">
                      {unitPatients
                        .filter(p => getCanonicalOutcome(p) === 'Deceased')
                        .sort((a, b) => {
                          const dateA = getPatientDeathDate(a)?.getTime() || 0;
                          const dateB = getPatientDeathDate(b)?.getTime() || 0;
                          return dateB - dateA;
                        })
                        .slice(0, 10)
                        .map((patient, index) => (
                          <div key={patient.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-6 text-xs font-mono text-slate-400">{index + 1}</span>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900">{patient.name}</p>
                                <p className="text-xs text-slate-500">
                                  {patient.age} {patient.ageUnit} · {patient.gender}
                                </p>
                              </div>
                            </div>
                            <div className="ml-3 text-right">
                              <p className="text-xs text-slate-500">
                                {getPatientDeathDate(patient)?.toLocaleDateString() || 'N/A'}
                              </p>
                              {patient.diagnosisAtDeath && (
                                <p className="max-w-48 truncate text-xs text-rose-600">{patient.diagnosisAtDeath}</p>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeView === 'reports' && (
            <ReportsWorkspace
              patients={normalizedPatients}
              bedCapacity={bedCapacity}
              observationPatients={observationPatients}
              selectedUnit={selectedUnit}
              institutionName={institutionName}
              onOpenDetailedBuilder={onOpenDetailedBuilder}
            />
          )}

        </motion.div>
      </div>
    </div>
  );
};

export default AnalyticsPage;
