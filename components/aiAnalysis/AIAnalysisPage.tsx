/**
 * AI Analysis: the mortality-reduction section of NeoLink.
 * Sections are grouped by the question they answer.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, Ambulance, ArrowLeft, Bell, Clock, Droplet, HeartPulse, Hospital,
  LayoutDashboard, Map as MapIcon, MapPin, RefreshCw,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AnalysisData, AnalysisScope, loadAnalysisData } from '../../services/aiAnalysis/repository';
import HospitalSummary from './HospitalSummary';
import Watchlist from './Watchlist';
import MapView from './MapView';
import AreaProfiles from './AreaProfiles';
import CausesView from './CausesView';
import RiskFactorsView from './RiskFactorsView';
import AnemiaView from './AnemiaView';
import ReferralView from './ReferralView';
import FacilitiesView from './FacilitiesView';
import CaseTimeline from './CaseTimeline';
import DateRangeFields from '../common/DateRangeFields';
import { inPeriod, PERIOD_OPTIONS, periodLabel, periodRange, PeriodPreset } from '../../services/aiAnalysis/period';
import { Card } from './ui';
import { Select, Spinner, cn } from '../ui';

type SectionId =
  | 'summary' | 'watchlist' | 'causes' | 'risk-factors' | 'anemia' | 'map' | 'areas' | 'referral' | 'facilities' | 'timeline';

interface SectionDef {
  id: SectionId;
  label: string;
  icon: LucideIcon;
}

const GROUPS: Array<{ label: string; sections: SectionDef[] }> = [
  { label: 'Overview', sections: [
    { id: 'summary', label: 'Summary', icon: LayoutDashboard },
    { id: 'watchlist', label: 'Watchlist & alerts', icon: Bell },
  ] },
  { label: 'Why babies die', sections: [
    { id: 'causes', label: 'Causes of death', icon: HeartPulse },
    { id: 'risk-factors', label: 'Risk factors', icon: Activity },
    { id: 'anemia', label: 'Explore any factor', icon: Droplet },
  ] },
  { label: 'Where and how', sections: [
    { id: 'map', label: 'Map', icon: MapIcon },
    { id: 'areas', label: 'Area profiles', icon: MapPin },
    { id: 'referral', label: 'Referral & delays', icon: Ambulance },
    { id: 'facilities', label: 'Facilities', icon: Hospital },
  ] },
  { label: 'Case review', sections: [
    { id: 'timeline', label: 'Case timeline', icon: Clock },
  ] },
];

const SECTIONS: SectionDef[] = GROUPS.flatMap((g) => g.sections);

interface Props {
  scope: AnalysisScope;
  onBack: () => void;
}

const monthLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

const AIAnalysisPage: React.FC<Props> = ({ scope: scopeProp, onBack }) => {
  // Keep the scope stable across parent re-renders so data is not reloaded.
  const scopeKey = scopeProp.kind === 'all' ? 'all' : scopeProp.ids.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scope = useMemo(() => scopeProp, [scopeKey]);
  const [section, setSection] = useState<SectionId>('summary');
  const [districtId, setDistrictId] = useState<string>('all');
  const [preset, setPreset] = useState<PeriodPreset>('all');
  const [profileDistrict, setProfileDistrict] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      // Real NeoLink patients only.
      setData(await loadAnalysisData(scope, { refresh }));
    } catch (e: any) {
      setError(e?.code === 'permission-denied' ? 'You do not have access to this data.' : e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => { load(); }, [load]);

  const districts = useMemo(
    () => (data?.areas ?? []).filter((a) => a.level === 'district').sort((a, b) => a.name.localeCompare(b.name)),
    [data]
  );
  const placeCases = useMemo(
    () => (data?.cases ?? []).filter((c) => districtId === 'all' || c.districtId === districtId),
    [data, districtId]
  );
  // Time period, by admission date. An unfinished custom range shows everything until both dates are set.
  const range = useMemo(() => periodRange(preset, customFrom, customTo) ?? { start: null, end: null }, [preset, customFrom, customTo]);
  const cases = useMemo(() => placeCases.filter((c) => inPeriod(c.unitStay?.admittedAt, range)), [placeCases, range]);
  // The map and area profiles compare districts, so they ignore the district filter.
  const periodCases = useMemo(() => (data?.cases ?? []).filter((c) => inPeriod(c.unitStay?.admittedAt, range)), [data, range]);
  const period = useMemo(() => {
    const chosen = periodLabel(range);
    if (chosen) return chosen;
    const dates = cases.map((c) => c.unitStay?.admittedAt).filter(Boolean).sort() as string[];
    return dates.length ? `${monthLabel(dates[0])} – ${monthLabel(dates[dates.length - 1])}` : '';
  }, [cases, range]);

  const placeName = districtId === 'all' ? 'All districts' : districts.find((d) => d.id === districtId)?.name;

  const renderBody = () => {
    if (loading) {
      return (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-6 text-ink-muted shadow-xs">
          <Spinner className="h-5 w-5 text-primary-600" />
          Loading cases…
        </div>
      );
    }
    if (error) return <Card title="Could not load the data"><p className="text-sm text-critical-700">{error}</p></Card>;
    // The watchlist is about babies in the unit now; its score learns from every finished stay.
    if (section === 'watchlist' && placeCases.length) return <Watchlist cases={placeCases} areas={data!.areas} />;
    if (section === 'map' && periodCases.length) {
      return <MapView cases={periodCases} areas={data!.areas} onOpenProfile={(id) => { setProfileDistrict(id); setSection('areas'); }} />;
    }
    if (section === 'areas' && periodCases.length) {
      return <AreaProfiles cases={periodCases} areas={data!.areas} districtId={profileDistrict} onSelect={setProfileDistrict} />;
    }
    if (!cases.length) {
      return (
        <Card title={placeCases.length ? 'No admissions in this period' : 'No admissions yet'}>
          <p className="text-sm text-ink-muted">
            {placeCases.length
              ? 'Choose a longer period, or "All time".'
              : 'No NICU/SNCU admissions (or PICU admissions under 1 year) are recorded in NeoLink for this selection yet.'}
          </p>
        </Card>
      );
    }
    if (section === 'causes') return <CausesView cases={cases} areas={data!.areas} />;
    if (section === 'risk-factors') return <RiskFactorsView cases={cases} areas={data!.areas} />;
    if (section === 'anemia') return <AnemiaView cases={cases} areas={data!.areas} />;
    if (section === 'referral') return <ReferralView cases={cases} />;
    if (section === 'facilities') return <FacilitiesView cases={cases} facilities={data!.facilities} />;
    if (section === 'timeline') return <CaseTimeline cases={cases} />;
    return <HospitalSummary cases={cases} areas={data!.areas} facilities={data!.facilities} period={period} placeName={placeName ?? ''} />;
  };

  const navButton = (sec: SectionDef, compact: boolean) => {
    const Icon = sec.icon;
    const active = section === sec.id;
    return (
      <button
        key={sec.id}
        type="button"
        onClick={() => setSection(sec.id)}
        aria-current={active ? 'page' : undefined}
        className={compact
          ? cn('h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors', active ? 'bg-primary-600 text-white' : 'bg-surface text-ink-muted ring-1 ring-inset ring-line hover:text-ink')
          : cn('flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors', active ? 'bg-primary-50 font-semibold text-primary-700' : 'text-ink-muted hover:bg-slate-100 hover:text-ink')}
      >
        {!compact && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
        <span className="min-w-0 flex-1 truncate">{sec.label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-[var(--screen-h)] bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-slate-100 hover:text-ink"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <div className="mr-auto min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-ink">AI Analysis</h1>
            <p className="truncate text-xs text-ink-muted">Finding what drives newborn and infant deaths</p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
              <Select value={districtId} onChange={(e) => setDistrictId(e.target.value)} aria-label="District">
                <option value="all">All districts</option>
                {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </div>
            <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
              <Select value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)} aria-label="Time period">
                {PERIOD_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </Select>
            </div>
            <button
              type="button"
              onClick={() => load(true)}
              aria-label="Reload data"
              title="Reload data"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted hover:bg-slate-50 hover:text-ink"
            >
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} aria-hidden />
            </button>
          </div>
        </div>
        {preset === 'custom' && (
          <div className="mx-auto max-w-[1440px] px-4 pb-3 sm:px-6">
            <DateRangeFields
              className="sm:max-w-md"
              from={customFrom}
              to={customTo}
              onChange={(from, to) => { setCustomFrom(from); setCustomTo(to); }}
            />
            {(!customFrom || !customTo) && <p className="mt-1 text-xs text-ink-subtle">Pick both dates to apply the range. Until then all admissions are shown.</p>}
          </div>
        )}
        {/* Section pills on small screens */}
        <nav className="flex gap-2 overflow-x-auto px-4 pb-3 lg:hidden" aria-label="AI Analysis sections">
          {SECTIONS.map((sec) => navButton(sec, true))}
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1440px] gap-6 px-4 py-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6">
        <nav className="sticky top-24 hidden h-fit w-56 shrink-0 space-y-5 lg:block" aria-label="AI Analysis sections">
          {GROUPS.map((g) => (
            <div key={g.label}>
              <p className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-ink-subtle">{g.label}</p>
              <div className="space-y-0.5">{g.sections.map((sec) => navButton(sec, false))}</div>
            </div>
          ))}
        </nav>

        <main className="min-w-0 flex-1 space-y-4">
          {section === 'watchlist' && placeCases.length > 0 && (
            <p className="text-sm text-ink-muted">
              {placeName} · babies in the unit now · the score learns from all {placeCases.length.toLocaleString('en-IN')} records, whatever period is chosen
            </p>
          )}
          {renderBody()}
        </main>
      </div>
    </div>
  );
};

export default AIAnalysisPage;
