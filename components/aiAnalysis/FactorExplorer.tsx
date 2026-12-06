/**
 * One risk factor in depth: how common it is (overall, by district, by month)
 * and how it links with each outcome. Used for the Anemia page and for
 * "any factor" exploration.
 */
import React, { useMemo, useState } from 'react';
import { Area as ChartArea, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { analyseFactor, factorPrevalence, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_DOMAINS, RISK_FACTOR_BY_ID, RISK_FACTORS, RiskDomain } from '../../services/aiAnalysis/riskFactors';
import { monthKey } from '../../services/aiAnalysis/derive';
import { factorExplorerInsight, fmt, fmtInt, times } from '../../services/aiAnalysis/insights';
import { Panel, RiskForest, Stat } from './ui';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
  /** Fixed factor (Anemia page) or free choice (any-factor explorer). */
  factorId?: string;
  intro?: React.ReactNode;
}

/** Outcomes a factor is checked against. Factors that define an outcome are not checked against it. */
const OUTCOME_LIST = ['death-in-unit', 'death-within-24h-of-arrival', 'low-birth-weight', 'preterm'] as const;
const SELF: Record<string, string[]> = {
  'low-birth-weight': ['low-birth-weight', 'very-low-birth-weight'],
  preterm: ['preterm', 'very-preterm', 'no-steroids-preterm'],
};

const monthShort = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

const FactorExplorer: React.FC<Props> = ({ cases, areas, factorId, intro }) => {
  const ctx = useMemo(() => makeContext(areas), [areas]);
  // Factors recorded for at least 20 babies can be explored.
  const recorded = useMemo(() => RISK_FACTORS.filter((f) => cases.filter((c) => f.test(c, ctx) != null).length >= 20), [cases, ctx]);
  const [chosen, setChosen] = useState<string>(factorId ?? recorded[0]?.id ?? 'any-anemia');
  const factor = RISK_FACTOR_BY_ID[factorId ?? chosen] ?? RISK_FACTORS[0];

  const a = useMemo(() => {
    const assessed = cases.filter((c) => factor.test(c, ctx) != null);
    const withIt = assessed.filter((c) => factor.test(c, ctx) === true);
    const links = OUTCOME_LIST
      .filter((id) => !(SELF[id] ?? []).includes(factor.id))
      .map((id) => analyseFactor(cases, factor, OUTCOME_BY_ID[id], ctx))
      .filter((r) => r.exposed.n > 0 && r.unexposed.n > 0 && r.relativeRisk !== null);
    const names = new Map(areas.filter((x) => x.level === 'district').map((x) => [x.id, x.name]));
    const byDistrict = factorPrevalence(cases, factor, (c) => c.districtId, ctx)
      .filter((r) => r.assessed >= 10)
      .map((r) => ({ name: names.get(r.key) ?? 'Outside Assam / not recorded', share: r.share.value ?? 0, n: r.assessed, yes: r.withFactor }))
      .sort((x, y) => y.share - x.share)
      .slice(0, 10);
    const byMonth = factorPrevalence(cases, factor, (c) => (c.unitStay?.admittedAt ? monthKey(c.unitStay.admittedAt) : null), ctx)
      .map((r) => ({ month: monthShort(r.key), share: r.share.value ?? 0, n: r.assessed, yes: r.withFactor }));
    return { assessed: assessed.length, withIt: withIt.length, links, byDistrict, byMonth };
  }, [cases, factor, ctx, areas]);

  const prevalence = a.assessed ? (a.withIt / a.assessed) * 100 : null;
  const recordedShare = cases.length ? (a.assessed / cases.length) * 100 : 0;
  const death = a.links.find((l) => l.outcome.id === 'death-in-unit');
  const domains = (Object.keys(RISK_DOMAINS) as RiskDomain[]).filter((d) => recorded.some((f) => f.domain === d));

  return (
    <div className="space-y-4">
      {intro}
      {!factorId && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-slate-700">Risk factor</span>
          <select
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 sm:flex-none"
          >
            {domains.map((d) => (
              <optgroup key={d} label={RISK_DOMAINS[d]}>
                {recorded.filter((f) => f.domain === d).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      )}

      {a.assessed === 0 ? (
        <Panel title={factor.label}>
          <p className="text-sm text-slate-600">This factor is not recorded for any baby in the selection yet.</p>
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <Stat label="How common" value={`${fmt(prevalence, 0)}%`} bar={prevalence ?? 0} hint={`${fmtInt(a.withIt)} of ${fmtInt(a.assessed)} babies`} />
            <Stat label="Recorded for" value={`${fmt(recordedShare, 0)}%`} bar={recordedShare} tone={recordedShare < 50 ? 'amber' : 'neutral'} hint={`${fmtInt(a.assessed)} of ${fmtInt(cases.length)}`} />
            <Stat
              label="Died: with vs without"
              value={death ? times(death.relativeRisk) : '–'}
              tone={death?.clearlyHigher ? 'red' : 'neutral'}
              hint={death ? `${fmt((death.exposed.risk ?? 0) * 100)}% vs ${fmt((death.unexposed.risk ?? 0) * 100)}%` : 'too few'}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel
              title="Linked with"
              subtitle="Each outcome: babies with the factor vs without · red = clearly higher"
              insight={factorExplorerInsight(factor, prevalence, a.links, a.assessed)}
            >
              {a.links.length ? (
                <RiskForest footnote="Dot = how many times more likely each outcome is with the factor · line = 95% range · 1× = no difference" rows={a.links.map((l) => ({
                  id: l.outcome.id, label: l.outcome.label, rr: l.relativeRisk ?? 1, low: l.ciLow ?? 1, high: l.ciHigh ?? 1,
                  muted: !l.clearlyHigher,
                  detail: `${fmt((l.exposed.risk ?? 0) * 100)}% with (${l.exposed.events}/${l.exposed.n}) vs ${fmt((l.unexposed.risk ?? 0) * 100)}% without (${l.unexposed.events}/${l.unexposed.n})`,
                }))} />
              ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">Too few babies with and without it to compare.</p>}
            </Panel>

            <Panel title="Month by month" subtitle="Share of babies with the factor, by month of admission">
              {a.byMonth.length > 1 ? (
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={a.byMonth} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <defs>
                        <linearGradient id="factorFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#7c3aed" stopOpacity={0.25} />
                          <stop offset="100%" stopColor="#7c3aed" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                      <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} formatter={(v: number, _n, item) => [`${fmt(v, 0)}% (${item.payload.yes} of ${item.payload.n})`, factor.label]} />
                      <ChartArea type="monotone" dataKey="share" stroke="#7c3aed" strokeWidth={2.5} fill="url(#factorFill)" dot={{ r: 2.5, fill: '#7c3aed' }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">Needs at least two months of records.</p>}
            </Panel>

            <Panel title="By home district" subtitle="Share of babies with the factor · districts with 10+ babies recorded" className="lg:col-span-2">
              {a.byDistrict.length ? (
                <div style={{ height: Math.max(110, a.byDistrict.length * 30) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart layout="vertical" data={a.byDistrict} margin={{ top: 0, right: 44, left: 0, bottom: 0 }}>
                      <XAxis type="number" hide domain={[0, 100]} />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={140} />
                      <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} formatter={(v: number, _n, item) => [`${fmt(v, 0)}% (${item.payload.yes} of ${item.payload.n})`, factor.label]} />
                      <Bar isAnimationActive={false} dataKey="share" fill="#8b5cf6" radius={[0, 8, 8, 0]} barSize={14}>
                        <LabelList dataKey="share" position="right" formatter={(v: number) => `${fmt(v, 0)}%`} style={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">No district has 10 or more babies with this recorded.</p>}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};

export default FactorExplorer;
