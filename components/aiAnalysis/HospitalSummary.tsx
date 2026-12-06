/**
 * AI Analysis summary for real NeoLink admissions: a row of key numbers, an AI
 * summary, then one chart per question, each with a one-line takeaway.
 * Population rates (NMR, IMR, stillbirths) are not shown: admissions are not
 * all births in an area.
 */
import React, { useMemo, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { CalendarDays, Info, MapPin, Users } from 'lucide-react';
import type { AnalysisCase, Area as AreaRecord, Facility } from '../../services/aiAnalysis/types';
import { causesOfDeath, facilityDeathRates } from '../../services/aiAnalysis/metrics';
import {
  factorCompleteness, hospitalRates, monthlyUnitTrend, weightBandMortality, WEIGHT_BAND_LABEL,
} from '../../services/aiAnalysis/hospitalMetrics';
import { analyseAllFactors, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_FACTORS } from '../../services/aiAnalysis/riskFactors';
import {
  CAUSE_INFO, causesInsight, completenessInsight, fmt, fmtInt, gapsInsight, hospitalRatesInsight, hospitalsInsight,
  unitTrendInsight, weightBandInsight,
} from '../../services/aiAnalysis/insights';
import { ragForUnitDeathRate, UNIT_DEATH_BENCHMARK } from '../../services/aiAnalysis/targets';
import type { RateResult } from '../../services/aiAnalysis/stats';
import { Panel, RAG_STYLE, RiskForest, Stat, Takeaway } from './ui';
import AISummaryCard from './AISummaryCard';
import { hospitalFacts } from '../../services/aiAnalysis/summaryFacts';

interface Props {
  cases: AnalysisCase[];
  areas: AreaRecord[];
  facilities: Facility[];
  period: string;
  placeName: string;
}

const monthShort = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

const tooltipStyle = { borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12, boxShadow: '0 8px 24px -12px rgba(15,23,42,0.25)' };

/** Darker bars for smaller babies; grey when weight was not recorded. */
const WEIGHT_COLORS = ['#7f1d1d', '#b91c1c', '#ef4444', '#fca5a5'];

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <div className="flex h-full min-h-[120px] items-center justify-center rounded-xl bg-slate-50 px-4 text-center text-sm text-slate-500">{text}</div>
);

const Chip: React.FC<{ icon: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">
    {icon}{children}
  </span>
);

const CompareBar: React.FC<{ label: string; r: RateResult; max: number; color: string }> = ({ label, r, max, color }) => (
  <div className="text-[11px] text-slate-500">
    <div className="flex justify-between">
      <span>{label}</span>
      <span className="font-semibold tabular-nums text-slate-700">{r.denominator ? `${fmt(r.value)}%` : '–'}</span>
    </div>
    <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
      <div className="h-full rounded-full" style={{ width: `${Math.max(2, ((r.value ?? 0) / max) * 100)}%`, background: color }} />
    </div>
  </div>
);

const HospitalSummary: React.FC<Props> = ({ cases, areas, facilities, period, placeName }) => {
  const [aboutOpen, setAboutOpen] = useState(false);
  const a = useMemo(() => {
    const ctx = makeContext(areas);
    const rates = hospitalRates(cases);
    const bands = weightBandMortality(cases);
    const trend = monthlyUnitTrend(cases);
    const causes = causesOfDeath(cases.filter((c) => c.unitStay?.outcome === 'died'), false);
    const hospitals = facilityDeathRates(cases, facilities);
    const factors = analyseAllFactors(cases, OUTCOME_BY_ID['death-in-unit'], ctx);
    const analysable = factors.filter((f) => f.exposed.n > 0 && f.unexposed.n > 0);
    const linked = analysable.filter((f) => f.clearlyHigher && f.reliability !== 'insufficient');
    const completeness = factorCompleteness(cases, ctx);
    return { rates, bands, trend, causes, hospitals, analysable, linked, completeness };
  }, [cases, areas, facilities]);
  const facts = useMemo(() => hospitalFacts({
    period, place: placeName, rates: a.rates, bands: a.bands, trend: a.trend, causes: a.causes,
    hospitals: a.hospitals, linked: a.linked, completeness: a.completeness, factorsChecked: RISK_FACTORS.length,
  }), [a, period, placeName]);

  const r = a.rates;
  if (!r.admissions) {
    return (
      <Panel title="No finished stays yet">
        <p className="text-sm text-slate-600">
          {r.stillAdmitted
            ? `${r.stillAdmitted} babies are in the unit now. The analysis starts once their stays end (discharge, referral or death).`
            : 'No newborn or infant admissions are recorded in NeoLink for this selection yet.'}
        </p>
      </Panel>
    );
  }

  const deathRag = ragForUnitDeathRate(r.deathRate);
  const forest = a.linked.slice(0, 6).map((f) => ({
    id: f.factor.id,
    label: f.factor.label,
    rr: f.relativeRisk ?? 1,
    low: f.ciLow ?? 1,
    high: f.ciHigh ?? 1,
    detail: `${f.factor.definition} Died: ${fmt((f.exposed.risk ?? 0) * 100)}% with, ${fmt((f.unexposed.risk ?? 0) * 100)}% without. About ${fmt(f.preventableEvents, 0)} deaths linked.`,
  }));
  const done = a.completeness.filter((c) => (c.recorded.value ?? 0) >= 50).length;
  const partly = a.completeness.filter((c) => (c.recorded.value ?? 0) > 0 && (c.recorded.value ?? 0) < 50).length;
  const missing = a.completeness.length - done - partly;
  const maxOrigin = Math.max(r.inborn.value ?? 0, r.outborn.value ?? 0, 1);

  return (
    <div className="space-y-4">
      {/* ------------------------------------------------ context */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Chip icon={<MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden />}>{placeName}</Chip>
        <Chip icon={<CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden />}>{period}</Chip>
        <Chip icon={<Users className="h-3.5 w-3.5 text-slate-400" aria-hidden />}>{fmtInt(r.admissions)} finished stays</Chip>
        {r.stillAdmitted > 0 && (
          <span className="rounded-full bg-sky-50 px-2.5 py-1 font-medium text-sky-800 ring-1 ring-sky-100">{fmtInt(r.stillAdmitted)} in the unit now</span>
        )}
        <button
          type="button"
          onClick={() => setAboutOpen((v) => !v)}
          aria-expanded={aboutOpen}
          className="ml-auto inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-900"
        >
          <Info className="h-3.5 w-3.5" aria-hidden /> About this data
        </button>
      </div>
      {aboutOpen && (
        <p className="rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
          NeoLink admissions: every NICU/SNCU baby, and PICU babies under 1 year, without names. These are babies who were
          admitted, not all births in an area, so area rates (NMR, IMR, stillbirths) are not shown. Babies still in the unit are
          counted once their stay ends. Death-rate colours use a {UNIT_DEATH_BENCHMARK.source}: green up to {UNIT_DEATH_BENCHMARK.green}%,
          amber up to {UNIT_DEATH_BENCHMARK.amber}%.
        </p>
      )}

      {/* ------------------------------------------------ key numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Died in the unit"
          value={`${fmt(r.deathRate.value)}%`}
          tone={deathRag === 'grey' ? 'neutral' : deathRag}
          bar={((r.deathRate.value ?? 0) / (2 * UNIT_DEATH_BENCHMARK.amber)) * 100}
          hint={`${r.deaths} of ${fmtInt(r.admissions)} babies${r.deathRate.reliability !== 'ok' ? ' · small numbers' : ''}`}
        />
        <Stat
          label="Within 24 h of arrival"
          value={`${fmt(r.earlyDeathShare.value, 0)}%`}
          tone={(r.earlyDeathShare.value ?? 0) >= 30 ? 'amber' : 'neutral'}
          bar={r.earlyDeathShare.value ?? 0}
          hint={`${r.deathsWithin24hOfAdmission} of ${r.deaths} deaths`}
        />
        <Stat label="Died: born here vs elsewhere" value={r.outborn.denominator && r.inborn.denominator ? `${fmt((r.outborn.value ?? 0) / Math.max(r.inborn.value ?? 0, 0.1), 1)}×` : '–'}>
          <div className="mt-2 space-y-1.5">
            <CompareBar label="Born here" r={r.inborn} max={maxOrigin} color="#005dbc" />
            <CompareBar label="Elsewhere" r={r.outborn} max={maxOrigin} color="#dc2626" />
          </div>
        </Stat>
        <Stat
          label="Small babies"
          value={r.lowBirthWeight.denominator ? `${fmt(r.lowBirthWeight.value, 0)}%` : '–'}
          bar={r.lowBirthWeight.value ?? 0}
          hint={`under 2.5 kg · ${r.lowBirthWeight.denominator} weighed`}
        />
      </div>
      <div className="rounded-2xl bg-white px-4 py-3 ring-1 ring-slate-200/80">
        <Takeaway bare insight={hospitalRatesInsight(r, period, a.hospitals.length)} />
      </div>

      {/* ------------------------------------------------ AI summary */}
      <AISummaryCard facts={facts} />

      {/* ------------------------------------------------ one chart per question */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Month by month"
          subtitle={`Deaths per 100 finished stays · green up to ${UNIT_DEATH_BENCHMARK.green}%, amber up to ${UNIT_DEATH_BENCHMARK.amber}%`}
          insight={unitTrendInsight(a.trend)}
        >
          {a.trend.length > 1 ? (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={a.trend.map((m) => ({ month: monthShort(m.month), rate: m.deathRate.value, deaths: m.deaths, n: m.admissions }))}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="aiTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#dc2626" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="#dc2626" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <ReferenceArea y1={0} y2={UNIT_DEATH_BENCHMARK.green} fill="#10b981" fillOpacity={0.07} />
                  <ReferenceArea y1={UNIT_DEATH_BENCHMARK.green} y2={UNIT_DEATH_BENCHMARK.amber} fill="#f59e0b" fillOpacity={0.07} />
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.n})`, 'Died']} />
                  <Area isAnimationActive={false} type="monotone" dataKey="rate" stroke="#dc2626" strokeWidth={2.5} fill="url(#aiTrendFill)" dot={{ r: 2.5, fill: '#dc2626' }} activeDot={{ r: 4 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty text="Needs at least two months of admissions." />}
        </Panel>

        <Panel title="By birth weight" subtitle="Deaths per 100 finished stays in each weight group" insight={weightBandInsight(a.bands)}>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={a.bands.map((b) => ({ band: WEIGHT_BAND_LABEL[b.band].replace(' or more', '+'), rate: b.deathRate.value ?? 0, deaths: b.deaths, n: b.admissions }))}
                margin={{ top: 20, right: 4, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="band" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval={0} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.n})`, 'Died']} />
                <Bar isAnimationActive={false} dataKey="rate" radius={[8, 8, 0, 0]} maxBarSize={48}>
                  {a.bands.map((b, i) => <Cell key={b.band} fill={b.band === 'not recorded' ? '#cbd5e1' : WEIGHT_COLORS[i] ?? '#005dbc'} />)}
                  <LabelList dataKey="rate" position="top" formatter={(v: number) => `${fmt(v, 0)}%`} style={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Causes of death" subtitle="Underlying cause on the death certificate, or the diagnosis at death" insight={causesInsight(a.causes)}>
          {a.causes.length ? (
            <div style={{ height: Math.max(110, Math.min(6, a.causes.length) * 34) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={a.causes.slice(0, 6).map((c) => ({ cause: CAUSE_INFO[c.cause].label, share: c.share.value ?? 0, deaths: c.deaths }))}
                  margin={{ top: 0, right: 40, left: 0, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="cause" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={128} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${fmt(v, 0)}% (${item.payload.deaths} deaths)`, 'Share']} />
                  <Bar isAnimationActive={false} dataKey="share" fill="#0b71d7" radius={[0, 8, 8, 0]} barSize={18}>
                    <LabelList dataKey="share" position="right" formatter={(v: number) => `${fmt(v, 0)}%`} style={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty text="No deaths in this period." />}
        </Panel>

        <Panel
          title="Risk factors linked with death"
          subtitle={`All ${RISK_FACTORS.length} checked · ${a.analysable.length} have enough records`}
          insight={forest.length ? gapsInsight(a.linked.slice(0, 8), RISK_FACTORS.length, OUTCOME_BY_ID['death-in-unit'].label) : null}
        >
          {forest.length
            ? <RiskForest rows={forest} />
            : <Empty text="No factor is clearly linked yet. More finished stays, or more fields filled in, will show links here." />}
        </Panel>

        {a.hospitals.length > 1 && (
          <Panel title="Hospitals compared" subtitle="Deaths per 100 finished stays · not adjusted for how sick the babies were" insight={hospitalsInsight(a.hospitals)}>
            <div style={{ height: Math.max(110, Math.min(8, a.hospitals.length) * 32) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={a.hospitals.slice(0, 8).map((h) => ({ name: h.facility.name, rate: h.deathRate.value ?? 0, deaths: h.deaths, n: h.admissions }))}
                  margin={{ top: 0, right: 44, left: 0, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={140} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.n})`, 'Died']} />
                  <Bar isAnimationActive={false} dataKey="rate" radius={[0, 8, 8, 0]} barSize={16}>
                    {a.hospitals.slice(0, 8).map((h) => <Cell key={h.facility.id} fill={RAG_STYLE[ragForUnitDeathRate(h.deathRate)].bar} />)}
                    <LabelList dataKey="rate" position="right" formatter={(v: number) => `${fmt(v)}%`} style={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        )}

        <Panel title="What the records allow" subtitle="How many risk factors NeoLink records well enough to analyse" insight={completenessInsight(a.completeness)}>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
            <div className="bg-emerald-500" style={{ width: `${(done / a.completeness.length) * 100}%` }} />
            <div className="bg-amber-400" style={{ width: `${(partly / a.completeness.length) * 100}%` }} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {([['Well recorded', done, 'text-emerald-700'], ['Partly', partly, 'text-amber-700'], ['Not recorded', missing, 'text-slate-500']] as const).map(([label, n, cls]) => (
              <div key={label} className="rounded-xl bg-slate-50 py-2">
                <p className={`text-xl font-bold tabular-nums ${cls}`}>{n}</p>
                <p className="text-[11px] text-slate-500">{label}</p>
              </div>
            ))}
          </div>
          <details className="mt-3 text-xs text-slate-600">
            <summary className="cursor-pointer font-medium text-sky-700">See each factor</summary>
            <div className="mt-2 flex flex-wrap gap-1">
              {[...a.completeness].sort((x, y) => (y.recorded.value ?? 0) - (x.recorded.value ?? 0)).map((c) => {
                const v = c.recorded.value ?? 0;
                const tone = v >= 50 ? 'bg-emerald-50 text-emerald-800' : v > 0 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-500';
                return <span key={c.factor.id} className={`rounded-full px-2 py-0.5 text-[11px] ${tone}`}>{c.factor.label} · {fmt(v, 0)}%</span>;
              })}
            </div>
          </details>
        </Panel>
      </div>
    </div>
  );
};

export default HospitalSummary;
