import React, { useMemo, useState } from 'react';
import { AlertTriangle, Brain, Siren } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buildAlerts, controlChart } from '../../services/aiAnalysis/alerts';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { pregnancyWatchlist, unitWatchlist } from '../../services/aiAnalysis/watchlist';
import type { RiskBand, RiskModel } from '../../services/aiAnalysis/riskModel';
import { fmt, fmtInt, times } from '../../services/aiAnalysis/insights';
import { Panel, Takeaway } from './ui';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
}

const BAND_STYLE: Record<RiskBand, string> = {
  high: 'bg-red-50 text-red-700 ring-red-200',
  medium: 'bg-amber-50 text-amber-800 ring-amber-200',
  low: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};
const BAND_LABEL: Record<RiskBand, string> = { high: 'High', medium: 'Medium', low: 'Low' };

// A tracking ID when NeoLink has one; otherwise the record number. Never a name.
const ref = (c: AnalysisCase) => c.displayRef ?? `#${c.id.split('-').pop()?.slice(-6).toUpperCase()}`;
const ageText = (hours?: number) =>
  hours === undefined ? '' : hours < 48 ? `${Math.round(hours)} h` : hours < 24 * 60 ? `${Math.round(hours / 24)} d` : `${Math.round(hours / 24 / 30.4)} mo`;
const dateText = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

/** How good the AI score is, in plain words. */
const ModelQuality: React.FC<{ model: RiskModel; unit: string; per: number }> = ({ model, unit, per }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
    <p className="flex items-center gap-1.5 font-semibold text-slate-900"><Brain className="h-4 w-4 text-indigo-600" aria-hidden /> How good is the AI score?</p>
    {model.auc !== null ? (
      <p className="mt-1">
        Tested on cases it did not learn from, it ranks a baby who died above one who survived
        <strong> {Math.round(model.auc * 100)} times in 100</strong> (50 would be guessing).
        Learned from {fmtInt(model.trainedOn)} finished cases with {model.events} deaths, using {model.features.length} risk factors.
      </p>
    ) : (
      <p className="mt-1">Not enough finished cases to test it yet.</p>
    )}
    {model.calibration.some((c) => c.cases > 0) && (
      <div className="mt-2">
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500"><tr><th className="py-1">Group</th><th className="py-1 text-right">Cases</th><th className="py-1 text-right">Predicted</th><th className="py-1 text-right">Died</th></tr></thead>
          <tbody>
            {model.calibration.filter((c) => c.cases > 0).map((c) => (
              <tr key={c.band}>
                <td className="py-0.5">{BAND_LABEL[c.band]}</td>
                <td className="py-0.5 text-right tabular-nums">{fmtInt(c.cases)}</td>
                <td className="py-0.5 text-right tabular-nums">{fmt(c.predicted * per)} {unit}</td>
                <td className="py-0.5 text-right tabular-nums">{fmt(c.observed * per)} {unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {!model.usable && model.reason && (
      <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900">Score not shown: {model.reason}</p>
    )}
  </div>
);

const monthShort = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

/** Alerts: unusual months and clusters of deaths, newest first. */
const AlertsPanel: React.FC<{ cases: AnalysisCase[] }> = ({ cases }) => {
  const [showAll, setShowAll] = useState(false);
  const { alerts, chart } = useMemo(() => ({ alerts: buildAlerts(cases), chart: controlChart(cases) }), [cases]);
  const shown = showAll ? alerts : alerts.slice(0, 4);
  const red = alerts.filter((x) => x.level === 'red').length;
  return (
    <Panel
      title="Alerts"
      subtitle="Unusual months and clusters of deaths · prompts to review, not conclusions"
      right={alerts.length ? (
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${red ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>
          {alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'}
        </span>
      ) : undefined}
    >
      {alerts.length ? (
        <ul className="space-y-2">
          {shown.map((x) => (
            <li key={x.id} className={`rounded-xl p-3 ring-1 ${x.level === 'red' ? 'bg-red-50 ring-red-200' : 'bg-amber-50 ring-amber-200'}`}>
              <p className={`flex items-start gap-1.5 text-[13px] font-semibold ${x.level === 'red' ? 'text-red-800' : 'text-amber-900'}`}>
                {x.level === 'red' ? <Siren className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                {x.title}
              </p>
              <p className="mt-1 text-[12px] text-slate-700">{x.detail}</p>
              <p className="mt-1 text-[12px] text-slate-700"><span className="font-semibold text-sky-700">Do: </span>{x.action}</p>
              <p className="mt-1 text-[11px] text-slate-500">{x.who}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-emerald-50 px-3 py-4 text-center text-sm font-medium text-emerald-800">No alerts: no unusual month and no cluster of deaths.</p>
      )}
      {alerts.length > 4 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-semibold text-sky-700 hover:text-sky-900">
          {showAll ? 'Show fewer' : `Show all ${alerts.length}`}
        </button>
      )}
      {chart.length > 2 && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Deaths per 100 by month, with the normal range</p>
          <div className="mt-2 h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart.map((p) => ({ ...p, month: monthShort(p.month) }))} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} formatter={(v: number, name) => [`${fmt(v, 1)}%`, name === 'rate' ? 'Died' : name === 'upper3' ? 'Alarm line' : name === 'upper2' ? 'Warning line' : 'Usual']} />
                <Line isAnimationActive={false} dataKey="centre" stroke="#94a3b8" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                <Line isAnimationActive={false} dataKey="upper2" stroke="#f59e0b" strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="stepAfter" />
                <Line isAnimationActive={false} dataKey="upper3" stroke="#dc2626" strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="stepAfter" />
                <Line
                  isAnimationActive={false}
                  dataKey="rate"
                  stroke="#0f172a"
                  strokeWidth={2}
                  dot={(props: { cx?: number; cy?: number; index?: number }) => {
                    const pt = chart[props.index ?? 0];
                    const fill = pt?.flag === 'red' ? '#dc2626' : pt?.flag === 'amber' ? '#f59e0b' : '#0f172a';
                    return <circle key={props.index} cx={props.cx} cy={props.cy} r={pt?.flag ? 4.5 : 2.5} fill={fill} stroke="#fff" strokeWidth={1} />;
                  }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] text-slate-500">Grey dashes = usual rate · amber = warning line · red = alarm line. Months with few babies have wider lines.</p>
        </div>
      )}
    </Panel>
  );
};

const Watchlist: React.FC<Props> = ({ cases, areas }) => {
  const w = useMemo(() => {
    const ctx = makeContext(areas);
    return { unit: unitWatchlist(cases, ctx), preg: pregnancyWatchlist(cases, ctx) };
  }, [cases, areas]);
  const { unit, preg } = w;
  const high = unit.scores.filter((s) => s.band === 'high');

  return (
    <div className="space-y-5">
      <AlertsPanel cases={cases} />
      <Panel
        title={unit.showingRecent ? 'Babies admitted in the last 30 days: AI risk score' : 'Babies in the unit now: AI risk score'}
        subtitle="Chance of dying in the unit, learned from finished stays in this data · High = at least twice the usual risk"
      >
        <ModelQuality model={unit.model} unit="%" per={100} />
        {unit.model.usable && (
          unit.scores.length ? (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {unit.scores.slice(0, 40).map((s) => (
                <li key={s.case.id} className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-slate-800">{ref(s.case)}</p>
                      <p className="text-xs text-slate-500">
                        {[ageText(s.case.unitStay?.ageAtAdmissionHours) && `age ${ageText(s.case.unitStay?.ageAtAdmissionHours)} at admission`, `admitted ${dateText(s.case.unitStay?.admittedAt)}`].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${BAND_STYLE[s.band]}`}>{BAND_LABEL[s.band]} · {fmt(s.risk * 100, 0)}%</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {s.reasons.length ? s.reasons.map((r) => (
                      <span key={r.factor.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700" title={r.factor.action}>{r.factor.label}</span>
                    )) : <span className="text-xs text-slate-400">No single factor stands out</span>}
                    {s.unknownFactors > unit.model.features.length / 2 && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">Many details not recorded</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-slate-600">No babies are in the unit now.</p>
        )}
        <Takeaway insight={{
          headline: unit.model.usable
            ? `${high.length} ${high.length === 1 ? 'baby needs' : 'babies need'} close watching: at least twice the usual risk`
            : 'AI score not shown yet: not accurate enough on this data',
          what: unit.model.usable
            ? `${high.length} of ${unit.scores.length} babies have at least twice the usual risk of dying in the unit (usual: ${fmt(unit.model.baseRisk * 100)}%). Each row lists the recorded factors that raise that baby's score most.`
            : 'The AI score is not shown because it is not yet accurate enough on this data.',
          why: 'A score helps the team notice the babies most likely to deteriorate, especially on busy shifts.',
          action: 'Senior review of every high-risk baby on each shift; act on the listed reasons (warmth, feeding, infection control, oxygen).',
          who: 'Facility in-charges and medical officers.',
          basis: `Learned from ${fmtInt(unit.model.trainedOn)} finished stays with ${unit.model.events} deaths.`,
          caution: 'A score is a prompt for attention, not a diagnosis: clinical judgement comes first. It reflects patterns in past records, including their gaps.',
        }} />
      </Panel>

      {preg.total > 0 && (
        <Panel title="Pregnancies to watch" subtitle={`${fmtInt(preg.total)} ongoing pregnancies · flagged when they have risk factors this data links with newborn deaths`}>
          <ModelQuality model={preg.model} unit="per 1,000" per={1000} />
          {!preg.model.usable && (
            <p className="mt-3 text-xs text-slate-500">
              Before birth, most newborn deaths cannot be predicted well from the mother's details alone, so pregnancies are listed by their
              risk factors instead of an AI score.
            </p>
          )}
          {preg.flagged.length ? (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {preg.flagged.slice(0, 30).map((p) => (
                <li key={p.case.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-xs font-semibold text-slate-800">
                      {ref(p.case)}
                      {p.score && <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 font-sans text-[11px] ring-1 ${BAND_STYLE[p.score.band]}`}>{BAND_LABEL[p.score.band]}</span>}
                    </p>
                    {p.case.expectedDeliveryAt && <span className="shrink-0 text-xs text-slate-500">due {dateText(p.case.expectedDeliveryAt)}</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {p.factors.map((f) => (
                      <span key={f.factor.id} className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-800 ring-1 ring-red-100" title={`${times(f.relativeRisk)} the risk · ${f.factor.action}`}>
                        {f.factor.label}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-slate-600">No ongoing pregnancy has a risk factor linked with newborn deaths in this data.</p>}
          <Takeaway insight={{
            headline: `${preg.flagged.length} pregnancies have risk factors linked with newborn deaths`,
            what: `${preg.flagged.length} of ${fmtInt(preg.total)} ongoing pregnancies have at least one of ${preg.linked.length} risk factors that this data clearly links with newborn deaths.`,
            why: 'These mothers benefit most from birth planning: delivery at a facility with a newborn unit, and transport arranged in advance.',
            action: 'Line-list flagged mothers; birth plan, facility delivery, steroids if preterm labour, and an ASHA visit within 24 hours of birth.',
            who: 'ASHAs and ANMs, with medical officers for high-risk referrals.',
            basis: `Based on ${fmtInt(preg.total)} ongoing pregnancies and the links found in this data's finished births.`,
          }} />
        </Panel>
      )}
    </div>
  );
};

export default Watchlist;
