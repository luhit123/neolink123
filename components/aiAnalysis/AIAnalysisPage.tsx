/**
 * AI Analysis: the mortality-reduction section of NeoLink.
 * Built step by step; sections not built yet say what they will contain.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, Ambulance, ArrowLeft, Bell, ClipboardList, Clock, Database, Droplet, FileText, HeartPulse, Hospital,
  LayoutDashboard, Map as MapIcon, MapPin, RefreshCw, ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Dataset } from '../../services/aiAnalysis/types';
import { AnalysisData, AnalysisScope, loadAnalysisData } from '../../services/aiAnalysis/repository';
import SummaryDashboard from './SummaryDashboard';
import HospitalSummary from './HospitalSummary';
import Watchlist from './Watchlist';
import ManageData from './ManageData';
import { Card, ComingNext } from './ui';

type SectionId =
  | 'summary' | 'map' | 'areas' | 'causes' | 'risk-factors' | 'anemia' | 'referral' | 'facilities'
  | 'watchlist' | 'timeline' | 'data-entry' | 'reports' | 'data-quality' | 'manage';

interface SectionDef {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  step: number;
  /** What the section will hold, shown until it is built. */
  plan?: string[];
  managersOnly?: boolean;
}

const SECTIONS: SectionDef[] = [
  { id: 'summary', label: 'Summary', icon: LayoutDashboard, step: 1 },
  { id: 'map', label: 'Map', icon: MapIcon, step: 2, plan: [
    'Map of districts, blocks and villages coloured red / amber / green by any rate.',
    'Clusters of deaths, a gap map of distance to the nearest working SNCU, and the top 10 zones.',
  ] },
  { id: 'areas', label: 'Area profiles', icon: MapPin, step: 2, plan: [
    'One page per district, block or village: rates, causes, risk factors and facilities, compared with the rest.',
  ] },
  { id: 'causes', label: 'Causes of death', icon: HeartPulse, step: 3, plan: [
    'Causes by age at death, place of death, area and season, with the factors behind each cause.',
  ] },
  { id: 'risk-factors', label: 'Risk factors', icon: Activity, step: 3, plan: [
    'Every risk factor against every outcome (death, stillbirth, low birth weight, prematurity, asphyxia, infection).',
    'How much each raises the risk, deaths that might be prevented, and dangerous combinations.',
  ] },
  { id: 'anemia', label: 'Anemia', icon: Droplet, step: 4, plan: [
    'Hb by trimester with adjustable cut-offs, Hb trend and treatment, hotspots, and the link with each outcome.',
    'The same detailed view for any other risk factor.',
  ] },
  { id: 'referral', label: 'Referral & delays', icon: Ambulance, step: 5, plan: [
    'The three delays, the travel time at which risk rises, arrival temperature and sugar, journey flow and unnecessary referrals.',
  ] },
  { id: 'facilities', label: 'Facilities', icon: Hospital, step: 6, plan: [
    'Facility performance adjusted for how sick their babies are: time to antibiotics, KMC, breastfeeding, steroids, overcrowding.',
  ] },
  { id: 'watchlist', label: 'Watchlist (AI risk)', icon: Bell, step: 7, plan: [
    'Pregnancies and babies at high risk now, with the reasons listed; trend alerts when a rate rises.',
  ] },
  { id: 'timeline', label: 'Case timeline', icon: Clock, step: 8, plan: [
    'One case from pregnancy to outcome, with red flags at each step.',
  ] },
  { id: 'data-entry', label: 'Data entry', icon: ClipboardList, step: 9, plan: [
    'Mobile forms that work offline, with checks for impossible values.',
  ] },
  { id: 'reports', label: 'Reports', icon: FileText, step: 10, plan: [
    'One-click district and facility reports; English, Assamese and Hindi.',
  ] },
  { id: 'data-quality', label: 'Data quality', icon: ShieldCheck, step: 10, plan: [
    'Missing and unlikely values by facility, late entries and completeness of death reviews.',
  ] },
  { id: 'manage', label: 'Manage data', icon: Database, step: 1, managersOnly: true },
];

const BUILT: SectionId[] = ['summary', 'watchlist', 'manage'];

interface Props {
  scope: AnalysisScope;
  /** SuperAdmin: may load and remove sample data. */
  canManageData: boolean;
  onBack: () => void;
}

const monthLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

const AIAnalysisPage: React.FC<Props> = ({ scope: scopeProp, canManageData, onBack }) => {
  // Keep the scope stable across parent re-renders so data is not reloaded.
  const scopeKey = scopeProp.kind === 'all' ? 'all' : scopeProp.ids.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scope = useMemo(() => scopeProp, [scopeKey]);
  const [section, setSection] = useState<SectionId>('summary');
  // Real hospital data first; sample districts stay one tap away.
  const [dataset, setDataset] = useState<Dataset>('live');
  const [districtId, setDistrictId] = useState<string>('all');
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadAnalysisData(dataset, scope, { refresh }));
    } catch (e: any) {
      setError(e?.code === 'permission-denied' ? 'You do not have access to this data.' : e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [dataset, scope]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setDistrictId('all'); }, [dataset]);

  const districts = useMemo(
    () => (data?.areas ?? []).filter((a) => a.level === 'district').sort((a, b) => a.name.localeCompare(b.name)),
    [data]
  );
  const cases = useMemo(
    () => (data?.cases ?? []).filter((c) => districtId === 'all' || c.districtId === districtId),
    [data, districtId]
  );
  const period = useMemo(() => {
    // Real data is admissions, so its period runs by admission date.
    const dates = (dataset === 'live'
      ? cases.map((c) => c.unitStay?.admittedAt)
      : cases.map((c) => c.delivery?.birthAt)).filter(Boolean).sort() as string[];
    return dates.length ? `${monthLabel(dates[0])} – ${monthLabel(dates[dates.length - 1])}` : '';
  }, [cases, dataset]);

  const visibleSections = SECTIONS.filter((s) => !s.managersOnly || canManageData);
  const current = SECTIONS.find((s) => s.id === section)!;
  const placeName = districtId === 'all' ? 'All districts' : districts.find((d) => d.id === districtId)?.name;

  const renderBody = () => {
    if (section === 'manage') return <ManageData onChanged={() => load(true)} />;
    if (!BUILT.includes(section)) return <ComingNext step={current.step} title={current.label} points={current.plan ?? []} />;
    if (loading) {
      return (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-slate-600">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" aria-hidden />
          Loading cases…
        </div>
      );
    }
    if (error) return <Card title="Could not load the data"><p className="text-sm text-red-700">{error}</p></Card>;
    if (!cases.length) {
      return (
        <Card title={dataset === 'sample' ? 'No sample data yet' : 'No admissions yet'}>
          <p className="text-sm text-slate-600">
            {dataset === 'sample'
              ? canManageData
                ? 'Open "Manage data" and load the sample districts to see the analysis working.'
                : 'Ask the SuperAdmin to load the sample districts.'
              : 'No NICU/SNCU admissions (or PICU admissions under 1 year) are recorded in NeoLink for this selection yet.'}
          </p>
        </Card>
      );
    }
    if (section === 'watchlist') return <Watchlist cases={cases} areas={data!.areas} />;
    if (dataset === 'live') {
      return <HospitalSummary cases={cases} areas={data!.areas} facilities={data!.facilities} period={period} placeName={placeName ?? ''} />;
    }
    return (
      <SummaryDashboard
        cases={cases} areas={data!.areas} period={period} placeName={placeName ?? ''} zoneLevel="block"
        dataLabel="Sample districts: fictional data made up for demonstration, not real patients"
      />
    );
  };

  return (
    <div className="min-h-screen neolink-app text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:px-3"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Back</span>
          </button>
          <div className="mr-auto min-w-0 flex-1 sm:flex-none">
            <h1 className="text-lg font-semibold tracking-tight text-slate-950">AI Analysis</h1>
            <p className="truncate text-xs text-slate-500">Newborn and infant mortality reduction</p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-sm" role="group" aria-label="Data">
              {(['sample', 'live'] as Dataset[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDataset(d)}
                  aria-pressed={dataset === d}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium sm:px-3 ${dataset === d ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  {d === 'sample' ? 'Sample data' : 'Real data'}
                </button>
              ))}
            </div>
            <select
              value={districtId}
              onChange={(e) => setDistrictId(e.target.value)}
              aria-label="District"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 sm:flex-none"
            >
              <option value="all">All districts</option>
              {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button
              type="button"
              onClick={() => load(true)}
              aria-label="Reload data"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            </button>
          </div>
        </div>
        {/* Section tabs on small screens */}
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 lg:hidden" aria-label="AI Analysis sections">
          {visibleSections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${section === s.id ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-600'}`}
            >
              {s.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1600px] gap-6 px-4 py-5 sm:px-6">
        <nav className="sticky top-20 hidden h-fit w-56 shrink-0 space-y-0.5 lg:block" aria-label="AI Analysis sections">
          {visibleSections.map((s) => {
            const Icon = s.icon;
            const built = BUILT.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ${section === s.id
                  ? 'bg-sky-700 font-semibold text-white'
                  : built ? 'text-slate-700 hover:bg-white' : 'text-slate-400 hover:bg-white'}`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1">{s.label}</span>
                {!built && <span className="text-[10px] font-medium">step {s.step}</span>}
              </button>
            );
          })}
        </nav>

        <main className="min-w-0 flex-1 space-y-4">
          {dataset === 'sample' && section !== 'manage' && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <strong>Sample data:</strong> fictional districts and made-up cases, for trying out the analysis. Not real patients.
            </p>
          )}
          {BUILT.includes(section) && section !== 'manage' && cases.length > 0 && (
            <p className="text-sm text-slate-500">
              {placeName} · {cases.length.toLocaleString('en-IN')} records · {period}
            </p>
          )}
          {renderBody()}
        </main>
      </div>
    </div>
  );
};

export default AIAnalysisPage;
