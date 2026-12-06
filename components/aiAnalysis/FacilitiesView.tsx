/**
 * Facilities: observed vs expected deaths (case-mix adjusted) by hospital, or
 * by unit when only one hospital is in view, and crowding against beds.
 */
import React, { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisCase, Facility } from '../../services/aiAnalysis/types';
import {
  byFacility, byUnit, caseMixModel, crowding, performanceRows, PerformanceRow,
} from '../../services/aiAnalysis/facilityAnalysis';
import { crowdingInsight, fmt, performanceInsight } from '../../services/aiAnalysis/insights';
import { Panel, Stat } from './ui';

interface Props {
  cases: AnalysisCase[];
  facilities: Facility[];
}

const VERDICT_STYLE: Record<PerformanceRow['verdict'], { dot: string; line: string; text: string; label: string }> = {
  higher: { dot: 'bg-red-600', line: 'bg-red-200', text: 'text-red-700', label: 'More deaths than expected' },
  lower: { dot: 'bg-emerald-600', line: 'bg-emerald-200', text: 'text-emerald-700', label: 'Fewer than expected' },
  'as-expected': { dot: 'bg-slate-500', line: 'bg-slate-200', text: 'text-slate-600', label: 'As expected' },
};

/** O/E ratio chart: dot = observed ÷ expected deaths, line = 95% range, centre line = as expected. */
const RatioChart: React.FC<{ rows: PerformanceRow[] }> = ({ rows }) => {
  const max = Math.min(5, Math.max(2, ...rows.map((r) => r.high ?? 1)));
  const pos = (v: number) => (Math.min(max, Math.max(0, v)) / max) * 100;
  return (
    <div>
      <ul className="space-y-3">
        {rows.map((r) => {
          const st = VERDICT_STYLE[r.verdict];
          return (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="truncate font-medium text-slate-800">{r.label}</span>
                <span className={`shrink-0 tabular-nums font-semibold ${st.text}`}>{fmt(r.ratio, 2)}×</span>
              </div>
              <div className="relative mt-1 h-3" title={`${r.observed} deaths, ${fmt(r.expected, 1)} expected for its babies`}>
                <div className="absolute inset-y-1/2 left-0 right-0 h-px bg-slate-200" />
                <div className="absolute top-0 h-3 w-px bg-slate-400" style={{ left: `${pos(1)}%` }} />
                <div className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${st.line}`} style={{ left: `${pos(r.low ?? 0)}%`, width: `${Math.max(1, pos(r.high ?? 0) - pos(r.low ?? 0))}%` }} />
                <div className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${st.dot}`} style={{ left: `${pos(r.ratio ?? 0)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {r.observed} died · {fmt(r.expected, 1)} expected · {r.babies} babies · small {fmt(r.smallBabies, 0)}% · born elsewhere {fmt(r.outborn, 0)}%
              </p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-slate-500">Dot = deaths ÷ deaths expected for its babies · line = 95% range · centre line = as expected (1×)</p>
    </div>
  );
};

const FacilitiesView: React.FC<Props> = ({ cases, facilities }) => {
  const multi = useMemo(() => new Set(cases.map((c) => c.unitStay?.facilityId).filter(Boolean)).size > 1, [cases]);
  const [crowdFacility, setCrowdFacility] = useState<string | null>(null);

  const a = useMemo(() => {
    const model = caseMixModel(cases);
    const rows = model ? performanceRows(cases, model, multi ? byFacility(facilities) : byUnit) : [];
    const withBeds = facilities.filter((f) => f.newbornBeds > 0 && cases.some((c) => c.unitStay?.facilityId === f.id));
    return { model, rows, withBeds };
  }, [cases, facilities, multi]);

  const chosen = a.withBeds.find((f) => f.id === crowdFacility) ?? a.withBeds[0];
  const crowd = useMemo(() => (chosen ? crowding(cases, chosen) : null), [cases, chosen]);
  const noun = multi ? 'hospital' : 'unit';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label={multi ? 'Hospitals' : 'Units'} value={String(a.rows.length)} hint={multi ? 'compared fairly' : 'NICU, SNCU, PICU…'} />
        <Stat label="Above expected" value={String(a.rows.filter((r) => r.verdict === 'higher').length)} tone={a.rows.some((r) => r.verdict === 'higher') ? 'red' : 'neutral'} hint="more deaths than their babies' case mix predicts" />
        <Stat label="Below expected" value={String(a.rows.filter((r) => r.verdict === 'lower').length)} tone={a.rows.some((r) => r.verdict === 'lower') ? 'green' : 'neutral'} hint="fewer deaths than predicted" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title={multi ? 'Hospitals compared fairly' : 'Units compared fairly'}
          subtitle="Deaths compared with what each one's babies would be expected to have (birth weight, gestation, born elsewhere, age on arrival)"
          insight={performanceInsight(a.rows, multi ? 'hospital' : 'unit')}
        >
          {!a.model ? (
            <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">Needs at least 10 deaths and 10 survivors to estimate expected deaths.</p>
          ) : a.rows.length < 2 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">Only one {noun} has enough babies to compare.</p>
          ) : <RatioChart rows={a.rows} />}
        </Panel>

        <Panel
          title="Crowding"
          subtitle="Newborn babies in the unit each day vs newborn beds set up in NeoLink"
          insight={crowd && chosen ? crowdingInsight(crowd, chosen.name) : null}
          right={a.withBeds.length > 1 ? (
            <select
              value={chosen?.id}
              onChange={(e) => setCrowdFacility(e.target.value)}
              aria-label="Hospital"
              className="max-w-[10rem] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
            >
              {a.withBeds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          ) : undefined}
        >
          {crowd ? (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={crowd.days.map((d) => ({ day: d.day.slice(5), inUnit: d.inUnit }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="crowdFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#005dbc" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#005dbc" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={28} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} formatter={(v: number) => [`${v} babies (${fmt((v / crowd.beds) * 100, 0)}% of beds)`, 'In the unit']} />
                  <ReferenceLine y={crowd.beds} stroke="#dc2626" strokeDasharray="6 4" label={{ value: `${crowd.beds} beds`, position: 'insideTopRight', fontSize: 10, fill: '#dc2626' }} />
                  <Area isAnimationActive={false} type="stepAfter" dataKey="inUnit" stroke="#005dbc" strokeWidth={2} fill="url(#crowdFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
              Set the NICU/SNCU bed numbers in the hospital's Admin dashboard (Beds) to see crowding.
            </p>
          )}
        </Panel>
      </div>

      <p className="rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
        Time to first antibiotic, kangaroo mother care hours, breastfeeding, antenatal steroids and nurses per shift are not recorded in
        NeoLink admissions yet. They come with data entry (step 9) and will then be compared here too.
      </p>
    </div>
  );
};

export default FacilitiesView;
