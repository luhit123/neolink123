/**
 * Area profiles: home districts ranked by deaths, and a profile of one
 * district: its numbers, causes, birth weights, and the risk factors that are
 * unusually common among its babies.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { districtRows, hospitalRates, weightBandMortality, WEIGHT_BAND_LABEL } from '../../services/aiAnalysis/hospitalMetrics';
import { areaDrivers } from '../../services/aiAnalysis/areas';
import { analyseAllFactors, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID } from '../../services/aiAnalysis/riskFactors';
import { causesOfDeath } from '../../services/aiAnalysis/metrics';
import { CAUSE_INFO, districtProfileInsight, fmt, fmtInt, times } from '../../services/aiAnalysis/insights';
import { ragForUnitDeathRate } from '../../services/aiAnalysis/targets';
import { Panel, RAG_STYLE, Stat } from './ui';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
  districtId: string | null;
  onSelect: (districtId: string) => void;
}

const AreaProfiles: React.FC<Props> = ({ cases, areas, districtId, onSelect }) => {
  const a = useMemo(() => {
    const ctx = makeContext(areas);
    const rows = districtRows(cases, areas).filter((r) => r.rates.admissions > 0);
    const linked = analyseAllFactors(cases, OUTCOME_BY_ID['death-in-unit'], ctx)
      .filter((f) => f.clearlyHigher && f.reliability !== 'insufficient');
    return { ctx, rows, linked };
  }, [cases, areas]);

  const ranked = a.rows.filter((r) => r.districtId !== 'district:other');
  const fallback = ranked.find((r) => r.rates.deathRate.reliability !== 'insufficient') ?? ranked[0];
  const current = a.rows.find((r) => r.districtId === districtId) ?? fallback;
  useEffect(() => { if (!districtId && fallback) onSelect(fallback.districtId); }, [districtId, fallback, onSelect]);

  const profile = useMemo(() => {
    if (!current) return null;
    const subset = cases.filter((c) => c.districtId === current.districtId);
    // Home blocks within the district (finished stays), worst first.
    const blockNames = new Map(areas.filter((x) => x.level === 'block').map((x) => [x.id, x.name]));
    const byBlock = new Map<string, AnalysisCase[]>();
    for (const c of subset) {
      if (!c.blockId) continue;
      const list = byBlock.get(c.blockId);
      if (list) list.push(c); else byBlock.set(c.blockId, [c]);
    }
    const blocks = [...byBlock.entries()]
      .map(([id, list]) => ({ id, name: blockNames.get(id) ?? list[0].blockName ?? 'Block', rates: hospitalRates(list) }))
      .filter((b) => b.rates.admissions > 0)
      .sort((x, y) => (y.rates.deathRate.value ?? -1) - (x.rates.deathRate.value ?? -1) || y.rates.admissions - x.rates.admissions);
    return {
      drivers: areaDrivers(cases, current.districtId, 'district', a.linked, a.ctx),
      causes: causesOfDeath(subset.filter((c) => c.unitStay?.outcome === 'died'), false).slice(0, 4),
      bands: weightBandMortality(subset).filter((b) => b.band !== 'not recorded'),
      blocks,
      noBlock: subset.filter((c) => !!c.unitStay?.outcome && !c.blockId).length,
    };
  }, [cases, areas, current, a]);

  if (!ranked.length) {
    return <Panel title="No home districts recorded"><p className="text-sm text-slate-600">Babies' home district is not filled in for this selection.</p></Panel>;
  }
  const maxRate = Math.max(1, ...ranked.map((r) => r.rates.deathRate.value ?? 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <Panel title="Districts ranked" subtitle="Deaths per 100 finished stays, by baby's home district · tap one for its profile">
        <ul className="space-y-1">
          {ranked.map((r) => {
            const rag = ragForUnitDeathRate(r.rates.deathRate);
            const active = current?.districtId === r.districtId;
            return (
              <li key={r.districtId}>
                <button
                  type="button"
                  onClick={() => onSelect(r.districtId)}
                  aria-pressed={active}
                  className={`w-full rounded-xl px-2.5 py-2 text-left transition-colors ${active ? 'bg-sky-50 ring-1 ring-sky-200' : 'hover:bg-slate-50'}`}
                >
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="truncate font-medium text-slate-800">{r.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-500">
                      <strong className={rag === 'grey' ? 'text-slate-500' : RAG_STYLE[rag].text}>{fmt(r.rates.deathRate.value)}%</strong> · {r.rates.deaths}/{r.rates.admissions}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full" style={{ width: `${((r.rates.deathRate.value ?? 0) / maxRate) * 100}%`, background: rag === 'grey' ? '#cbd5e1' : RAG_STYLE[rag].bar }} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[11px] text-slate-500">Grey: too few babies to judge.</p>
      </Panel>

      {current && profile && (
        <Panel title={current.name} subtitle={`${fmtInt(current.rates.admissions)} finished stays · ${current.rates.stillAdmitted} in the unit now`} insight={districtProfileInsight(current, profile.drivers)}>
          <div className="grid grid-cols-2 gap-2.5">
            <Stat label="Died" value={`${fmt(current.rates.deathRate.value)}%`} tone={ragForUnitDeathRate(current.rates.deathRate) === 'grey' ? 'neutral' : ragForUnitDeathRate(current.rates.deathRate)} hint={`${current.rates.deaths} of ${current.rates.admissions}`} />
            <Stat label="Vs other districts" value={times(current.vsRest.relativeRisk)} tone={current.vsRest.clearlyHigher ? 'red' : 'neutral'} hint={current.vsRest.clearlyHigher ? 'clearly higher' : 'not clearly different'} />
            <Stat label="Born elsewhere" value={`${fmt(current.outborn.value, 0)}%`} bar={current.outborn.value ?? 0} />
            <Stat label="Small babies" value={`${fmt(current.rates.lowBirthWeight.value, 0)}%`} bar={current.rates.lowBirthWeight.value ?? 0} />
          </div>

          {profile.drivers.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">More common here than elsewhere</p>
              <ul className="mt-2 space-y-2">
                {profile.drivers.map((d) => (
                  <li key={d.factor.id} className="text-[13px]">
                    <div className="flex justify-between gap-2"><span className="font-medium text-slate-800">{d.factor.label}</span><span className="tabular-nums text-slate-500">{fmt(d.inside, 0)}% vs {fmt(d.outside, 0)}%</span></div>
                    <div className="relative mt-1 h-1.5 rounded-full bg-slate-100">
                      <div className="absolute inset-y-0 left-0 rounded-full bg-slate-300" style={{ width: `${d.outside}%` }} />
                      <div className="absolute inset-y-0 left-0 rounded-full bg-red-500/80" style={{ width: `${d.inside}%`, mixBlendMode: 'multiply' }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Causes of death</p>
              {profile.causes.length ? (
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {profile.causes.map((c) => (
                    <li key={c.cause} className="flex justify-between gap-2"><span className="truncate text-slate-700">{CAUSE_INFO[c.cause].label}</span><span className="tabular-nums font-semibold text-slate-800">{c.deaths}</span></li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-[13px] text-slate-500">No deaths.</p>}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Died, by birth weight</p>
              <ul className="mt-2 space-y-1.5 text-[13px]">
                {profile.bands.map((b) => (
                  <li key={b.band} className="flex justify-between gap-2"><span className="text-slate-700">{WEIGHT_BAND_LABEL[b.band]}</span><span className="tabular-nums text-slate-800">{b.deaths}/{b.admissions}</span></li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Died, by home block</p>
            {profile.blocks.length > 0 && (
              <ul className="mt-2 space-y-1.5 text-[13px]">
                {profile.blocks.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate text-slate-700">{b.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-800">
                      {b.rates.deaths}/{b.rates.admissions}
                      {b.rates.deathRate.reliability !== 'insufficient' && <span className="text-slate-500"> · {fmt(b.rates.deathRate.value)}%</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {profile.noBlock > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Block not recorded for {profile.noBlock} of {current.rates.admissions} babies. Add it in "Background for review" on the baby's page.
              </p>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
};

export default AreaProfiles;
