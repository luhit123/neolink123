/**
 * Referral & delays: how babies born elsewhere reach the unit and how they
 * fare, and where this unit refers babies on to.
 */
import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock } from 'lucide-react';
import type { AnalysisCase } from '../../services/aiAnalysis/types';
import {
  arrivalAgeRows, dangerBand, GroupRow, outgoingReferrals, referralTypeRows, sourceRows, transportRows,
} from '../../services/aiAnalysis/referralAnalysis';
import { hospitalRates } from '../../services/aiAnalysis/hospitalMetrics';
import { arrivalInsight, fmt, outgoingInsight, sourcesInsight, times, transportInsight } from '../../services/aiAnalysis/insights';
import { relativeRisk } from '../../services/aiAnalysis/stats';
import { Panel, Stat } from './ui';

interface Props {
  cases: AnalysisCase[];
}

const tooltipStyle = { borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 };

/** Horizontal bars of death rate per group, with babies and deaths in the tooltip. */
const RateBars: React.FC<{ rows: GroupRow[]; highlight?: string; labelWidth?: number }> = ({ rows, highlight, labelWidth = 130 }) => (
  <div style={{ height: Math.max(100, rows.length * 34) }}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart layout="vertical" data={rows.map((r) => ({ label: r.label, rate: r.deathRate.value ?? 0, babies: r.babies, deaths: r.deaths, key: r.key }))} margin={{ top: 0, right: 64, left: 0, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={labelWidth} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${fmt(v)}% (${item.payload.deaths} of ${item.payload.babies})`, 'Died']} />
        <Bar isAnimationActive={false} dataKey="rate" radius={[0, 8, 8, 0]} barSize={16}>
          {rows.map((r) => <Cell key={r.key} fill={r.key === highlight ? '#dc2626' : r.key === 'not-recorded' ? '#cbd5e1' : '#0b71d7'} />)}
          <LabelList
            dataKey="rate"
            position="right"
            content={({ x, y, width, height, index }) => {
              const r = rows[index as number];
              return (
                <text x={Number(x) + Number(width) + 6} y={Number(y) + Number(height) / 2 + 4} fontSize={11} fill="#334155" fontWeight={600}>
                  {`${fmt(r.deathRate.value)}%`} <tspan fill="#94a3b8" fontWeight={400}>{`n=${r.babies}`}</tspan>
                </text>
              );
            }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>
);

const ReferralView: React.FC<Props> = ({ cases }) => {
  const a = useMemo(() => {
    const rates = hospitalRates(cases);
    const arrival = arrivalAgeRows(cases);
    const danger = dangerBand(arrival);
    const sources = sourceRows(cases);
    const transport = transportRows(cases);
    const types = referralTypeRows(cases);
    const outgoing = outgoingReferrals(cases);
    const finishedOut = cases.filter((c) => c.unitStay?.outcome && c.unitStay.inborn === false);
    const lateArrivals = finishedOut.filter((c) => (c.unitStay?.ageAtAdmissionHours ?? 0) >= 24).length;
    return { rates, arrival, danger, sources, transport, types, outgoing, finishedOut, lateArrivals };
  }, [cases]);

  const r = a.rates;
  if (!a.finishedOut.length) {
    return <Panel title="No babies from elsewhere"><p className="text-sm text-slate-600">No finished stays of babies born elsewhere in this selection.</p></Panel>;
  }
  const outVsIn = relativeRisk(r.outborn.events, r.outborn.denominator, r.inborn.events, r.inborn.denominator);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Born elsewhere" value={`${fmt((r.outborn.denominator / Math.max(1, r.admissions)) * 100, 0)}%`} bar={(r.outborn.denominator / Math.max(1, r.admissions)) * 100} hint={`${r.outborn.denominator} of ${r.admissions} babies`} />
        <Stat label="Died: elsewhere vs here" value={r.inborn.denominator ? times(outVsIn.relativeRisk) : '–'} tone={outVsIn.clearlyHigher ? 'red' : 'neutral'} hint={`${fmt(r.outborn.value)}% vs ${fmt(r.inborn.value)}%`} />
        <Stat label="Arrived after day 1" value={`${fmt((a.lateArrivals / a.finishedOut.length) * 100, 0)}%`} bar={(a.lateArrivals / a.finishedOut.length) * 100} tone={a.lateArrivals / a.finishedOut.length > 0.3 ? 'amber' : 'neutral'} hint={`${a.lateArrivals} babies were over 24 h old`} />
        <Stat label="Referred on" value={`${fmt(a.outgoing.referredOut.value, 0)}%`} hint={`${a.outgoing.referredOut.events} babies sent elsewhere`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Age on arrival" subtitle="Babies born elsewhere · deaths per 100, by how old they were on reaching the unit" insight={arrivalInsight(a.arrival, a.danger)}>
          {a.arrival.length ? <RateBars rows={a.arrival} highlight={a.danger?.key} labelWidth={70} /> : <p className="text-sm text-slate-500">Age on arrival is not recorded.</p>}
        </Panel>

        <Panel title="How they came" subtitle="Deaths per 100, by type of referral and by transport" insight={transportInsight(a.transport)}>
          <RateBars rows={a.types} labelWidth={150} />
          <div className="my-3 border-t border-slate-100" />
          <RateBars rows={a.transport} labelWidth={150} />
        </Panel>

        <Panel title="Who sends babies" subtitle="Referring facility as written in the record · deaths per 100" insight={sourcesInsight(a.sources)}>
          <RateBars rows={a.sources.slice(0, 10)} highlight={a.sources.find((s) => s.babies >= 10 && s.vsRest?.clearlyHigher)?.key} labelWidth={150} />
        </Panel>

        <Panel title="Referred on from this unit" subtitle="Where babies were sent, and why" insight={outgoingInsight(a.outgoing)}>
          {a.outgoing.destinations.length || a.outgoing.reasons.length ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Where to</p>
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {a.outgoing.destinations.map((d) => <li key={d.name} className="flex justify-between gap-2"><span className="truncate text-slate-700">{d.name}</span><span className="font-semibold tabular-nums">{d.n}</span></li>)}
                </ul>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Why</p>
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {a.outgoing.reasons.map((d) => <li key={d.reason} className="flex justify-between gap-2"><span className="truncate text-slate-700">{d.reason}</span><span className="font-semibold tabular-nums">{d.n}</span></li>)}
                </ul>
              </div>
            </div>
          ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">No onward referrals with a destination recorded.</p>}
        </Panel>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span>
          The three delays (deciding to seek care, reaching the unit, getting treatment) and temperature, sugar and oxygen on arrival need
          the journey to be timed. These fields come with data entry (step 9).
        </span>
      </p>
    </div>
  );
};

export default ReferralView;
