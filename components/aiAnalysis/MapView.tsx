/**
 * Tile map of Assam: one square per district, coloured by a chosen measure for
 * babies from that district. Positions are approximate (see assamDistricts.ts).
 */
import React, { useMemo, useState } from 'react';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { ASSAM_DISTRICTS, MAP_COLS, MAP_ROWS } from '../../services/aiAnalysis/assamDistricts';
import { districtRows, DistrictRow } from '../../services/aiAnalysis/hospitalMetrics';
import { districtMapInsight, fmt, fmtInt, times } from '../../services/aiAnalysis/insights';
import { UNIT_DEATH_BENCHMARK } from '../../services/aiAnalysis/targets';
import { Panel, RAG_STYLE } from './ui';

type Metric = 'deathRate' | 'admissions' | 'outborn' | 'lowBirthWeight';

const METRICS: Array<{ id: Metric; label: string }> = [
  { id: 'deathRate', label: 'Died %' },
  { id: 'admissions', label: 'Babies' },
  { id: 'outborn', label: 'Born elsewhere %' },
  { id: 'lowBirthWeight', label: 'Small babies %' },
];

/** Light-to-dark steps for count and share measures. */
const SCALES: Record<Exclude<Metric, 'deathRate'>, string[]> = {
  admissions: ['#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7', '#075985'],
  outborn: ['#fef3c7', '#fcd34d', '#f59e0b', '#d97706', '#92400e'],
  lowBirthWeight: ['#ede9fe', '#c4b5fd', '#a78bfa', '#7c3aed', '#4c1d95'],
};
const DARK_TEXT_STEPS = 2; // first steps are light: dark text
const MIN_COLOURED = 10;

const valueOf = (row: DistrictRow, m: Metric): number | null => {
  switch (m) {
    case 'deathRate': return row.rates.deathRate.value;
    case 'admissions': return row.rates.admissions;
    case 'outborn': return row.outborn.value;
    case 'lowBirthWeight': return row.rates.lowBirthWeight.value;
  }
};

const label = (row: DistrictRow, m: Metric) => {
  const v = valueOf(row, m);
  if (v === null) return '–';
  return m === 'admissions' ? fmtInt(v) : `${fmt(v, 0)}%`;
};

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
  onOpenProfile: (districtId: string) => void;
}

const MapView: React.FC<Props> = ({ cases, areas, onOpenProfile }) => {
  const [metric, setMetric] = useState<Metric>('deathRate');
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useMemo(() => districtRows(cases, areas), [cases, areas]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.districtId, r])), [rows]);
  const other = byId.get('district:other');
  const max = Math.max(1, ...rows.filter((r) => r.districtId !== 'district:other').map((r) => valueOf(r, metric) ?? 0));

  /** Colour from 10 babies; faded under 30 (numbers that small can swing a lot). */
  const tileStyle = (row: DistrictRow | undefined): { bg: string; fg: string; faded: boolean } => {
    if (!row || (metric !== 'admissions' && row.rates.admissions < MIN_COLOURED)) return { bg: '#f1f5f9', fg: '#94a3b8', faded: false };
    const faded = metric !== 'admissions' && row.rates.admissions < 30;
    if (metric === 'deathRate') {
      const v = row.rates.deathRate.value ?? 0;
      const rag = v <= UNIT_DEATH_BENCHMARK.green ? 'green' : v <= UNIT_DEATH_BENCHMARK.amber ? 'amber' : 'red';
      return { bg: RAG_STYLE[rag].bar, fg: '#ffffff', faded };
    }
    const steps = SCALES[metric];
    const i = Math.min(steps.length - 1, Math.floor(((valueOf(row, metric) ?? 0) / max) * steps.length));
    return { bg: steps[i], fg: i < DARK_TEXT_STEPS ? '#0f172a' : '#ffffff', faded };
  };

  const sel = selected ? byId.get(selected) : undefined;
  const selDistrict = ASSAM_DISTRICTS.find((d) => `district:${d.id}` === selected);

  return (
    <div className="space-y-4">
      <Panel
        title="Map of Assam"
        subtitle="Babies' home districts · each square is one district, placed roughly where it lies"
        insight={districtMapInsight(rows)}
        right={(
          <div className="flex flex-wrap justify-end gap-1">
            {METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                aria-pressed={metric === m.id}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${metric === m.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      >
        <div
          className="grid gap-1 sm:gap-1.5"
          style={{ gridTemplateColumns: `repeat(${MAP_COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${MAP_ROWS}, auto)` }}
          role="list"
        >
          {ASSAM_DISTRICTS.map((d) => {
            const row = byId.get(`district:${d.id}`);
            const { bg, fg, faded } = tileStyle(row);
            const isSel = selected === `district:${d.id}`;
            return (
              <button
                key={d.id}
                type="button"
                role="listitem"
                onClick={() => setSelected(isSel ? null : `district:${d.id}`)}
                title={`${d.name}: ${row ? `${row.rates.deaths} of ${row.rates.admissions} died` : 'no babies'}`}
                aria-label={`${d.name}${row ? `, ${label(row, metric)}` : ', no babies'}`}
                className={`flex aspect-square flex-col items-center justify-center rounded-md text-center leading-none transition-transform sm:rounded-lg ${isSel ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                style={{ gridColumn: d.col + 1, gridRow: d.row + 1, background: bg, color: fg, opacity: faded ? 0.55 : 1 }}
              >
                <span className="text-[8px] font-bold tracking-tight sm:text-[10px]">{d.short}</span>
                {row && <span className="mt-0.5 text-[8px] font-semibold tabular-nums sm:text-[10px]">{label(row, metric)}</span>}
              </button>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {metric === 'deathRate' ? (
            <>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: RAG_STYLE.green.bar }} />up to {UNIT_DEATH_BENCHMARK.green}%</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: RAG_STYLE.amber.bar }} />up to {UNIT_DEATH_BENCHMARK.amber}%</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: RAG_STYLE.red.bar }} />above {UNIT_DEATH_BENCHMARK.amber}%</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />under {MIN_COLOURED} babies</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm opacity-55" style={{ background: RAG_STYLE.red.bar, opacity: 0.55 }} />faded: under 30, less certain</span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1">
              low {SCALES[metric].map((c) => <span key={c} className="h-2.5 w-4 first:rounded-l-sm last:rounded-r-sm" style={{ background: c }} />)} high
            </span>
          )}
          {other && (
            <span className="ml-auto">Outside Assam or not recorded: {fmtInt(other.rates.admissions + other.rates.stillAdmitted)} babies</span>
          )}
        </div>

        {/* Selected district */}
        {selDistrict && (
          <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-slate-900">{selDistrict.name}</p>
              {sel && (
                <button type="button" onClick={() => onOpenProfile(sel.districtId)} className="text-xs font-semibold text-sky-700 hover:text-sky-900">
                  Open profile →
                </button>
              )}
            </div>
            {sel ? (
              <p className="mt-1 text-[13px] text-slate-600">
                {sel.rates.deaths} of {sel.rates.admissions} babies died ({fmt(sel.rates.deathRate.value)}%) · {times(sel.vsRest.relativeRisk)} elsewhere
                {' '}· born elsewhere {fmt(sel.outborn.value, 0)}% · small babies {fmt(sel.rates.lowBirthWeight.value, 0)}%
              </p>
            ) : <p className="mt-1 text-[13px] text-slate-500">No babies from this district in the selection.</p>}
          </div>
        )}
      </Panel>
    </div>
  );
};

export default MapView;
