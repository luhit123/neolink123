/**
 * Summary for real NeoLink admissions: deaths among admitted babies, by birth
 * weight, month, cause, hospital and risk factor. Population rates (NMR, IMR,
 * stillbirths) are not shown: admissions are not all births in an area.
 */
import React, { useMemo } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { AnalysisCase, Area, Facility } from '../../services/aiAnalysis/types';
import { causesOfDeath, facilityDeathRates } from '../../services/aiAnalysis/metrics';
import {
  factorCompleteness, hospitalRates, monthlyUnitTrend, weightBandMortality, WEIGHT_BAND_LABEL,
} from '../../services/aiAnalysis/hospitalMetrics';
import { analyseAllFactors, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_DOMAINS, RISK_FACTORS } from '../../services/aiAnalysis/riskFactors';
import {
  CAUSE_INFO, causesInsight, completenessInsight, fmt, fmtInt, gapsInsight, hospitalRatesInsight, hospitalsInsight,
  times, unitTrendInsight, weightBandInsight,
} from '../../services/aiAnalysis/insights';
import { ragForUnitDeathRate, UNIT_DEATH_BENCHMARK } from '../../services/aiAnalysis/targets';
import type { RateResult } from '../../services/aiAnalysis/stats';
import { Card, InsightNote, RAG_STYLE, RagChip, ReliabilityFlag } from './ui';
import AISummaryCard from './AISummaryCard';
import { hospitalFacts } from '../../services/aiAnalysis/summaryFacts';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
  facilities: Facility[];
  period: string;
  placeName: string;
}

const Figure: React.FC<{ label: string; sub: string; value: string; detail: string; r?: RateResult; rag?: ReturnType<typeof ragForUnitDeathRate> }> = ({
  label, sub, value, detail, r, rag,
}) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-xs font-semibold tracking-wide text-slate-500">{label}</p>
    <p className="text-[11px] leading-tight text-slate-500">{sub}</p>
    <p className={`mt-2 text-3xl font-bold tabular-nums ${rag ? RAG_STYLE[rag].text : 'text-slate-800'}`}>{value}</p>
    <p className="mt-1 text-xs text-slate-600">{detail}</p>
    <div className="mt-2 flex flex-wrap gap-1">
      {rag && rag !== 'grey' && <RagChip rag={rag} label={rag === 'green' ? 'Low' : rag === 'amber' ? 'Moderate' : 'High'} />}
      {r && <ReliabilityFlag reliability={r.reliability} />}
    </div>
  </div>
);

const HospitalSummary: React.FC<Props> = ({ cases, areas, facilities, period, placeName }) => {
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
      <Card title="No finished stays yet">
        <p className="text-sm text-slate-600">
          {r.stillAdmitted
            ? `${r.stillAdmitted} babies are admitted now. The analysis starts once their stays end (discharge, referral or death).`
            : 'No newborn or infant admissions are recorded in NeoLink for this selection yet.'}
        </p>
      </Card>
    );
  }
  const deathRag = ragForUnitDeathRate(r.deathRate);
  const topLinked = a.linked.slice(0, 8);

  return (
    <div className="space-y-5">
      <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
        <strong>Real data from NeoLink admissions</strong> (NICU/SNCU babies and PICU children under 1 year).
        These are babies who were admitted, not every birth in an area, so area rates such as NMR, IMR and stillbirths
        are not shown here; they need field data entry (step 9).
      </p>

      <AISummaryCard facts={facts} />

      {/* ------------------------------------------------ key figures */}
      <Card title="Key figures" subtitle={`${period} · death-rate colours use a ${UNIT_DEATH_BENCHMARK.source}: green ≤ ${UNIT_DEATH_BENCHMARK.green}%, amber ≤ ${UNIT_DEATH_BENCHMARK.amber}%`}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Figure label="DEATHS IN UNIT" sub="Per 100 finished stays" value={`${fmt(r.deathRate.value)}%`}
            detail={`${r.deaths} of ${fmtInt(r.admissions)} · range ${fmt(r.deathRate.low)}–${fmt(r.deathRate.high)}`} r={r.deathRate} rag={deathRag} />
          <Figure label="WITHIN 24 H" sub="Deaths within a day of admission" value={`${fmt(r.earlyDeathShare.value, 0)}%`}
            detail={`${r.deathsWithin24hOfAdmission} of ${r.deaths} deaths`} r={r.earlyDeathShare} />
          <Figure label="INBORN" sub="Born here: deaths per 100" value={r.inborn.denominator ? `${fmt(r.inborn.value)}%` : '–'}
            detail={`${r.inborn.events} of ${r.inborn.denominator}`} r={r.inborn.denominator ? r.inborn : undefined} />
          <Figure label="OUTBORN" sub="Born elsewhere: deaths per 100" value={r.outborn.denominator ? `${fmt(r.outborn.value)}%` : '–'}
            detail={`${r.outborn.events} of ${r.outborn.denominator}`} r={r.outborn.denominator ? r.outborn : undefined} />
          <Figure label="SMALL BABIES" sub="Under 2.5 kg (of those weighed)" value={r.lowBirthWeight.denominator ? `${fmt(r.lowBirthWeight.value, 0)}%` : '–'}
            detail={`${r.lowBirthWeight.events} of ${r.lowBirthWeight.denominator} weighed`} />
          <Figure label="STILL ADMITTED" sub="Not counted until the stay ends" value={fmtInt(r.stillAdmitted)}
            detail={`${fmt(r.referredOut.value, 0)}% of finished stays referred out`} />
        </div>
        <InsightNote insight={hospitalRatesInsight(r, period, a.hospitals.length)} />
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        {/* ------------------------------------------------ birth weight */}
        <Card title="Deaths by birth weight" subtitle="Deaths per 100 finished stays in each weight group">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.bands.map((b) => ({ band: WEIGHT_BAND_LABEL[b.band], rate: b.deathRate.value, deaths: b.deaths, n: b.admissions }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="band" tick={{ fontSize: 10 }} stroke="#64748b" interval={0} />
                <YAxis tick={{ fontSize: 10 }} stroke="#64748b" width={32} unit="%" />
                <Tooltip formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.n})`, 'Deaths']} />
                <Bar dataKey="rate" radius={[6, 6, 0, 0]}>
                  {a.bands.map((b) => <Cell key={b.band} fill={b.band === 'not recorded' ? '#94a3b8' : '#0284c7'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <InsightNote insight={weightBandInsight(a.bands)} />
        </Card>

        {/* ------------------------------------------------ trend */}
        <Card title="Deaths month by month" subtitle={`Deaths per 100 finished stays, by month of admission · dashed = ${UNIT_DEATH_BENCHMARK.amber}%`}>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={a.trend.map((m) => ({ month: m.month, rate: m.deathRate.value, deaths: m.deaths, n: m.admissions }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} stroke="#64748b" interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} stroke="#64748b" width={32} unit="%" />
                <Tooltip formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.n})`, 'Deaths']} />
                <ReferenceLine y={UNIT_DEATH_BENCHMARK.amber} stroke="#d97706" strokeDasharray="6 4" />
                <Line type="monotone" dataKey="rate" stroke="#dc2626" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <InsightNote insight={unitTrendInsight(a.trend)} />
        </Card>
      </div>

      {/* ------------------------------------------------ causes */}
      {a.causes.length > 0 && (
        <Card title="Main causes of death" subtitle="From the death certificate's underlying cause, or the diagnosis written at death">
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" margin={{ left: 8, right: 16 }}
                data={a.causes.slice(0, 7).map((c) => ({ cause: CAUSE_INFO[c.cause].label, share: c.share.value, deaths: c.deaths }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }} stroke="#64748b" unit="%" />
                <YAxis type="category" dataKey="cause" tick={{ fontSize: 11 }} stroke="#64748b" width={150} />
                <Tooltip formatter={(v: number, _n, item) => [`${fmt(v, 0)}% (${item.payload.deaths} deaths)`, 'Share']} />
                <Bar dataKey="share" fill="#0284c7" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <InsightNote insight={causesInsight(a.causes)} />
        </Card>
      )}

      {/* ------------------------------------------------ hospitals */}
      {a.hospitals.length > 1 && (
        <Card title="Hospitals compared" subtitle="Deaths per 100 finished stays · not yet adjusted for how sick the babies were">
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2">Hospital</th>
                  <th className="px-2 py-2 text-right">Deaths</th>
                  <th className="px-2 py-2 text-right">Inborn</th>
                  <th className="px-2 py-2 text-right">Outborn</th>
                  <th className="px-2 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {a.hospitals.map((h) => {
                  const rag = ragForUnitDeathRate(h.deathRate);
                  return (
                    <tr key={h.facility.id}>
                      <td className="px-2 py-2 font-medium text-slate-800">{h.facility.name}</td>
                      <td className={`px-2 py-2 text-right tabular-nums font-semibold ${RAG_STYLE[rag].text}`}>
                        {fmt(h.deathRate.value)}% <span className="text-xs font-normal text-slate-500">({h.deaths}/{h.admissions})</span>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{h.inborn.admissions ? `${fmt(h.inborn.rate.value)}%` : '–'}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{h.outborn.admissions ? `${fmt(h.outborn.rate.value)}%` : '–'}</td>
                      <td className="px-2 py-2"><div className="flex flex-wrap gap-1">{rag !== 'grey' && <RagChip rag={rag} label={rag === 'green' ? 'Low' : rag === 'amber' ? 'Moderate' : 'High'} />}<ReliabilityFlag reliability={h.deathRate.reliability} /></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <InsightNote insight={hospitalsInsight(a.hospitals)} />
        </Card>
      )}

      {/* ------------------------------------------------ risk factors */}
      <Card
        title="Risk factors linked with death in the unit"
        subtitle={`All ${RISK_FACTORS.length} risk factors checked · ${a.analysable.length} have enough records to analyse`}
      >
        {topLinked.length ? (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2">Risk factor</th>
                  <th className="px-2 py-2">Group</th>
                  <th className="px-2 py-2 text-right">Deaths with / without</th>
                  <th className="px-2 py-2 text-right">Risk ×</th>
                  <th className="px-2 py-2 text-right">Deaths linked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topLinked.map((f) => (
                  <tr key={f.factor.id} title={f.factor.definition}>
                    <td className="px-2 py-2 font-medium text-slate-800">{f.factor.label}</td>
                    <td className="px-2 py-2 text-slate-600">{RISK_DOMAINS[f.factor.domain]}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                      {fmt((f.exposed.risk ?? 0) * 100)}% / {fmt((f.unexposed.risk ?? 0) * 100)}%
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-semibold text-slate-800">
                      {times(f.relativeRisk)} <span className="text-xs font-normal text-slate-500">({fmt(f.ciLow)}–{fmt(f.ciHigh)})</span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">≈ {fmt(f.preventableEvents, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-600">
            No risk factor is clearly linked with deaths yet. With more finished stays, or more fields filled in, links will show here.
          </p>
        )}
        {topLinked.length > 0 && <InsightNote insight={gapsInsight(topLinked, RISK_FACTORS.length, OUTCOME_BY_ID['death-in-unit'].label)} />}
      </Card>

      {/* ------------------------------------------------ completeness */}
      <Card title="What the records allow us to analyse" subtitle="Share of babies for whom each risk factor is recorded">
        <div className="flex flex-wrap gap-1.5">
          {[...a.completeness]
            .sort((x, y) => (y.recorded.value ?? 0) - (x.recorded.value ?? 0))
            .map((c) => {
              const v = c.recorded.value ?? 0;
              const tone = v >= 50 ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : v > 0 ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-100 text-slate-500 ring-slate-200';
              return (
                <span key={c.factor.id} className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${tone}`} title={c.factor.definition}>
                  {c.factor.label} · {fmt(v, 0)}%
                </span>
              );
            })}
        </div>
        <InsightNote insight={completenessInsight(a.completeness)} />
      </Card>
    </div>
  );
};

export default HospitalSummary;
