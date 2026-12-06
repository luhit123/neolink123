import React, { useMemo } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { coreRates, monthlyTrend, causesOfDeath } from '../../services/aiAnalysis/metrics';
import { areaRates, areaDrivers, AreaGrouping } from '../../services/aiAnalysis/areas';
import { analyseAllFactors, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_DOMAINS, RISK_FACTORS, RiskDomain } from '../../services/aiAnalysis/riskFactors';
import {
  CAUSE_INFO, causesInsight, fmt, fmtInt, gapsInsight, ratesInsight, times, trendInsight, zonesInsight,
} from '../../services/aiAnalysis/insights';
import { RATE_LABELS, RATE_TARGETS, RateKey, ragForRate } from '../../services/aiAnalysis/targets';
import type { RateResult } from '../../services/aiAnalysis/stats';
import { Card, InsightNote, RAG_STYLE, RagChip, ReliabilityFlag } from './ui';
import AISummaryCard from './AISummaryCard';
import { populationFacts } from '../../services/aiAnalysis/summaryFacts';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
  period: string;
  /** "All districts" or the chosen district, for the AI summary. */
  placeName: string;
  /** Sample (fictional) or field data. */
  dataLabel: string;
  /** Ranking unit for risk zones: blocks inside one district, districts for the whole state. */
  zoneLevel: AreaGrouping;
}

const RateCard: React.FC<{ k: RateKey; r: RateResult }> = ({ k, r }) => {
  const target = RATE_TARGETS[k];
  const rag = ragForRate(r, target.value);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500">{RATE_LABELS[k].short}</p>
          <p className="text-[11px] leading-tight text-slate-500">{RATE_LABELS[k].long}</p>
        </div>
        <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${RAG_STYLE[rag].dot}`} title={rag} aria-hidden />
      </div>
      <p className={`mt-2 text-3xl font-bold tabular-nums ${RAG_STYLE[rag].text}`}>{fmt(r.value)}</p>
      <p className="text-[11px] text-slate-500">{RATE_LABELS[k].per}</p>
      <p className="mt-2 text-xs text-slate-600">
        {fmtInt(r.events)} of {fmtInt(r.denominator)} · range {fmt(r.low)}–{fmt(r.high)}
      </p>
      <p className="mt-1 text-[11px] text-slate-500" title={target.source}>Target {target.value}</p>
      <div className="mt-2 flex flex-wrap gap-1"><RagChip rag={rag} /><ReliabilityFlag reliability={r.reliability} /></div>
    </div>
  );
};

const SummaryDashboard: React.FC<Props> = ({ cases, areas, period, placeName, dataLabel, zoneLevel }) => {
  const a = useMemo(() => {
    const ctx = makeContext(areas);
    const core = coreRates(cases);
    const trend = monthlyTrend(cases).filter((p) => p.liveBirths > 0);
    const causes = causesOfDeath(cases);
    const zones = areaRates(cases, areas, zoneLevel);
    const factors = analyseAllFactors(cases, OUTCOME_BY_ID['neonatal-death'], ctx);
    const linked = factors.filter((f) => f.clearlyHigher && f.reliability !== 'insufficient');
    const drivers = zones[0] ? areaDrivers(cases, zones[0].area.id, zoneLevel, linked, ctx) : [];
    const linkedByDomain = (Object.keys(RISK_DOMAINS) as RiskDomain[]).map((d) => ({
      domain: d,
      checked: RISK_FACTORS.filter((f) => f.domain === d).length,
      linked: linked.filter((f) => f.factor.domain === d).length,
    }));
    return { core, trend, causes, zones, factors, linked, drivers, linkedByDomain };
  }, [cases, areas, zoneLevel]);

  const zoneLabel = zoneLevel === 'block' ? 'Block' : 'District';
  const topGaps = a.linked.slice(0, 8);
  const facts = useMemo(() => populationFacts({
    label: dataLabel, period, place: placeName, core: a.core, trend: a.trend, causes: a.causes,
    zones: a.zones, drivers: a.drivers, linked: a.linked, factorsChecked: RISK_FACTORS.length,
  }), [a, dataLabel, period, placeName]);

  return (
    <div className="space-y-5">
      <AISummaryCard facts={facts} />

      {/* ------------------------------------------------ key rates */}
      <Card title="Key rates" subtitle={`${period} · green = at or below target, amber = up to twice the target, red = more than twice`}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {(['nmr', 'enmr', 'imr', 'sbr', 'pmr'] as RateKey[]).map((k) => <RateCard key={k} k={k} r={a.core[k]} />)}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold tracking-wide text-slate-500">FIRST 24 H</p>
            <p className="text-[11px] leading-tight text-slate-500">Newborn deaths on the day of birth</p>
            <p className="mt-2 text-3xl font-bold tabular-nums text-slate-800">{fmt(a.core.first24hShare.value, 0)}%</p>
            <p className="text-[11px] text-slate-500">of newborn deaths</p>
            <p className="mt-2 text-xs text-slate-600">{a.core.deathsFirst24h} of {a.core.neonatalDeaths} deaths</p>
            <div className="mt-2"><ReliabilityFlag reliability={a.core.first24hShare.reliability} /></div>
          </div>
        </div>
        <InsightNote insight={ratesInsight(a.core, period)} />
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        {/* ------------------------------------------------ trend */}
        <Card title="Newborn deaths month by month" subtitle="Deaths in the first 28 days per 1,000 live births · dashed line = target">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={a.trend.map((p) => ({ month: p.month, nmr: p.nmr.value, deaths: p.neonatalDeaths, births: p.liveBirths }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} stroke="#64748b" interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} stroke="#64748b" width={32} />
                <Tooltip
                  formatter={(v: number, _n, item) => [`${fmt(v)} per 1,000 (${item.payload.deaths} of ${item.payload.births})`, 'Newborn deaths']}
                />
                <ReferenceLine y={RATE_TARGETS.nmr.value} stroke="#059669" strokeDasharray="6 4" />
                <Line isAnimationActive={false} type="monotone" dataKey="nmr" stroke="#dc2626" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <InsightNote insight={trendInsight(a.trend)} />
        </Card>

        {/* ------------------------------------------------ causes */}
        <Card title="Main causes of newborn death" subtitle="Share of newborn deaths by recorded main cause">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={a.causes.slice(0, 7).map((c) => ({ cause: CAUSE_INFO[c.cause].label, share: c.share.value, deaths: c.deaths }))}
                margin={{ left: 8, right: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }} stroke="#64748b" unit="%" />
                <YAxis type="category" dataKey="cause" tick={{ fontSize: 11 }} stroke="#64748b" width={150} />
                <Tooltip formatter={(v: number, _n, item) => [`${fmt(v, 0)}% (${item.payload.deaths} deaths)`, 'Share']} />
                <Bar isAnimationActive={false} dataKey="share" fill="#005dbc" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <InsightNote insight={causesInsight(a.causes)} />
        </Card>
      </div>

      {/* ------------------------------------------------ risk zones */}
      <Card title={`Highest-risk ${zoneLabel.toLowerCase()}s`} subtitle="Ranked by newborn death rate · × rest = compared with all other areas">
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2">{zoneLabel}</th>
                <th className="px-2 py-2 text-right">NMR</th>
                <th className="px-2 py-2 text-right">Deaths / births</th>
                <th className="px-2 py-2 text-right">× rest</th>
                <th className="px-2 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {a.zones.slice(0, 10).map((z) => (
                <tr key={z.area.id}>
                  <td className="px-2 py-2 font-medium text-slate-800">{z.area.name}</td>
                  <td className={`px-2 py-2 text-right font-semibold tabular-nums ${RAG_STYLE[z.status].text}`}>{fmt(z.rates.nmr.value)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-600">{z.rates.neonatalDeaths} / {fmtInt(z.rates.liveBirths)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                    {times(z.vsRest.relativeRisk)}{z.vsRest.clearlyHigher && <span className="ml-1 text-red-600" title="Clearly higher than elsewhere">▲</span>}
                  </td>
                  <td className="px-2 py-2"><div className="flex flex-wrap gap-1"><RagChip rag={z.status} /><ReliabilityFlag reliability={z.rates.nmr.reliability} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <InsightNote insight={zonesInsight(a.zones, a.drivers, zoneLabel)} />
      </Card>

      {/* ------------------------------------------------ top gaps (all risk factors) */}
      <Card
        title="Biggest gaps: risk factors linked with the most newborn deaths"
        subtitle={`All ${RISK_FACTORS.length} risk factors checked · ranked by deaths that might be prevented`}
      >
        <div className="mb-4 flex flex-wrap gap-2">
          {a.linkedByDomain.map((d) => (
            <span key={d.domain} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
              {RISK_DOMAINS[d.domain]}: <strong className={d.linked ? 'text-red-700' : 'text-slate-500'}>{d.linked}</strong> of {d.checked} linked
            </span>
          ))}
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={topGaps.map((f) => ({ label: f.factor.label, preventable: f.preventableEvents, rr: f.relativeRisk }))}
              margin={{ left: 8, right: 16 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 10 }} stroke="#64748b" />
              <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} stroke="#64748b" width={190} />
              <Tooltip formatter={(v: number, _n, item) => [`about ${fmt(v, 0)} deaths · ${times(item.payload.rr)} the risk`, 'Linked']} />
              <Bar isAnimationActive={false} dataKey="preventable" radius={[0, 6, 6, 0]}>
                {topGaps.map((f) => <Cell key={f.factor.id} fill={(f.relativeRisk ?? 0) >= 3 ? '#dc2626' : '#d97706'} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="-mx-1 mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2">Risk factor</th>
                <th className="px-2 py-2">Group</th>
                <th className="px-2 py-2 text-right">How common</th>
                <th className="px-2 py-2 text-right">Risk ×</th>
                <th className="px-2 py-2 text-right">Deaths linked</th>
                <th className="px-2 py-2">Who acts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topGaps.map((f) => (
                <tr key={f.factor.id} title={f.factor.definition}>
                  <td className="px-2 py-2 font-medium text-slate-800">{f.factor.label}</td>
                  <td className="px-2 py-2 text-slate-600">{RISK_DOMAINS[f.factor.domain]}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-600">{fmt((f.prevalence ?? 0) * 100, 0)}%</td>
                  <td className="px-2 py-2 text-right tabular-nums font-semibold text-slate-800">
                    {times(f.relativeRisk)} <span className="text-xs font-normal text-slate-500">({fmt(f.ciLow)}–{fmt(f.ciHigh)})</span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-800">≈ {fmt(f.preventableEvents, 0)}</td>
                  <td className="px-2 py-2 text-xs text-slate-600">{f.factor.actors.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <InsightNote insight={gapsInsight(topGaps, RISK_FACTORS.length, OUTCOME_BY_ID['neonatal-death'].label)} />
      </Card>
    </div>
  );
};

export default SummaryDashboard;
