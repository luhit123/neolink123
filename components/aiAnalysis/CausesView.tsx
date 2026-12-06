/**
 * Causes of death: the main causes, how they spread by age, time after arrival,
 * birth weight, place of birth and season, and the risk factors behind each.
 */
import React, { useMemo, useState } from 'react';
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AnalysisCase, Area, CauseOfDeath } from '../../services/aiAnalysis/types';
import { causesOfDeath } from '../../services/aiAnalysis/metrics';
import { causeMatrix, CauseDimension, DIMENSION_LABEL } from '../../services/aiAnalysis/causeAnalysis';
import { factorsBehindCause, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { behindCauseInsight, CAUSE_INFO, causeMatrixInsight, causesInsight, fmt } from '../../services/aiAnalysis/insights';
import { reviewInsight, reviewSummary } from '../../services/aiAnalysis/reviewFindings';
import { HeatTable, Panel, RiskForest, Stat } from './ui';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
}

const DIMENSIONS: CauseDimension[] = ['age', 'afterArrival', 'weight', 'origin', 'season'];

/** Factors that restate the cause itself (a premature death is, by definition, in a preterm baby). */
const DEFINES_CAUSE: Partial<Record<CauseOfDeath, string[]>> = {
  prematurity: ['preterm', 'very-preterm', 'low-birth-weight', 'very-low-birth-weight', 'no-steroids-preterm'],
  'birth-asphyxia': ['low-apgar', 'needed-resuscitation'],
};
const tooltipStyle = { borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 };

const CausesView: React.FC<Props> = ({ cases, areas }) => {
  const [dim, setDim] = useState<CauseDimension>('age');
  const deaths = useMemo(() => cases.filter((c) => c.unitStay?.outcome === 'died'), [cases]);
  const causes = useMemo(() => causesOfDeath(deaths, false), [deaths]);
  const [picked, setPicked] = useState<CauseOfDeath | null>(null);
  const cause = picked ?? causes.find((c) => c.cause !== 'unknown' && c.cause !== 'other')?.cause ?? causes[0]?.cause ?? null;
  const matrix = useMemo(() => causeMatrix(cases, dim), [cases, dim]);
  const reviews = useMemo(() => reviewSummary(cases), [cases]);
  const behind = useMemo(() => {
    if (!cause) return [];
    // Babies who died of this cause vs all other admitted babies whose stay ended.
    const pool = cases.filter((c) => !!c.unitStay?.outcome);
    const skip = DEFINES_CAUSE[cause] ?? [];
    return factorsBehindCause(pool, cause, makeContext(areas))
      .filter((f) => f.clearlyHigher && f.reliability !== 'insufficient' && !skip.includes(f.factor.id));
  }, [cases, areas, cause]);

  if (!deaths.length) {
    return <Panel title="No deaths in this selection"><p className="text-sm text-slate-600">There are no deaths in the unit for the chosen period and place.</p></Panel>;
  }
  const certified = deaths.filter((c) => c.death?.certified).length;
  const unexplained = deaths.filter((c) => !c.death || c.death.mainCause === 'unknown' || c.death.mainCause === 'other').length;
  const causeDeaths = cause ? deaths.filter((c) => c.death?.mainCause === cause).length : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Deaths in the unit" value={String(deaths.length)} />
        <Stat label="With a death certificate" value={`${fmt((certified / deaths.length) * 100, 0)}%`} bar={(certified / deaths.length) * 100} hint={`${certified} of ${deaths.length}`} />
        <Stat label="Cause unclear" value={`${fmt((unexplained / deaths.length) * 100, 0)}%`} tone={unexplained / deaths.length > 0.15 ? 'amber' : 'neutral'} hint="other or not known" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Main causes" subtitle="Underlying cause on the death certificate, or the diagnosis at death" insight={causesInsight(causes)}>
          <div style={{ height: Math.max(120, Math.min(8, causes.length) * 32) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" data={causes.slice(0, 8).map((c) => ({ cause: CAUSE_INFO[c.cause].label, n: c.deaths, share: c.share.value ?? 0 }))} margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="cause" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={128} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number, _n, item) => [`${v} deaths (${fmt(item.payload.share, 0)}%)`, 'Deaths']} />
                <Bar isAnimationActive={false} dataKey="n" fill="#0b71d7" radius={[0, 8, 8, 0]} barSize={16}>
                  <LabelList dataKey="n" position="right" style={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          title="When and in whom"
          subtitle="Deaths by main cause, split by the chosen detail · darker = more deaths"
          insight={causeMatrixInsight(matrix, dim)}
          right={null}
        >
          <div className="mb-3 flex flex-wrap gap-1">
            {DIMENSIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDim(d)}
                aria-pressed={dim === d}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${dim === d ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
              >
                {DIMENSION_LABEL[d]}
              </button>
            ))}
          </div>
          <HeatTable
            columns={matrix.columns}
            rows={matrix.rows.slice(0, 8).map((r) => ({ key: r.cause, label: CAUSE_INFO[r.cause].label, counts: r.counts, total: r.total }))}
            columnTotals={matrix.columnTotals}
            total={matrix.total}
          />
        </Panel>
      </div>

      {cause && (
        <Panel
          title="What lies behind each cause"
          subtitle="Risk factors much more common among babies who died of this cause than among all other babies"
          insight={behindCauseInsight(cause, behind, causeDeaths)}
        >
          <div className="mb-3 flex flex-wrap gap-1">
            {causes.filter((c) => c.cause !== 'unknown').slice(0, 7).map((c) => (
              <button
                key={c.cause}
                type="button"
                onClick={() => setPicked(c.cause)}
                aria-pressed={cause === c.cause}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${cause === c.cause ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}
              >
                {CAUSE_INFO[c.cause].label} · {c.deaths}
              </button>
            ))}
          </div>
          {behind.length ? (
            <RiskForest rows={behind.slice(0, 6).map((f) => ({
              id: f.factor.id, label: f.factor.label, rr: f.relativeRisk ?? 1, low: f.ciLow ?? 1, high: f.ciHigh ?? 1,
              detail: f.factor.definition,
            }))} />
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
              No recorded factor is clearly more common among these deaths yet.
            </p>
          )}
        </Panel>
      )}

      <Panel
        title="What death reviews found"
        subtitle="From the review findings ticked on each death certificate"
        insight={reviewInsight(reviews)}
      >
        {reviews.reviewed > 0 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
              <Stat label="Reviewed" value={`${reviews.reviewed}/${reviews.deaths}`} bar={(reviews.reviewed / reviews.deaths) * 100} />
              <Stat
                label="Could have been prevented"
                value={reviews.judged ? `${fmt((reviews.preventable / reviews.judged) * 100, 0)}%` : '–'}
                tone={reviews.judged && reviews.preventable / reviews.judged >= 0.5 ? 'red' : 'neutral'}
                hint={reviews.judged ? `${reviews.preventable} of ${reviews.judged}, incl. "possibly"` : 'not answered'}
              />
              <Stat className="col-span-2 sm:col-span-1" label="Avoidable factors named" value={String(reviews.factors.reduce((n, f) => n + f.deaths, 0))} hint={`${reviews.factors.length} different`} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Delays</p>
                <ul className="mt-2 space-y-2">
                  {reviews.delays.map((d) => (
                    <li key={d.id} className="text-[13px]">
                      <div className="flex justify-between gap-2"><span className="min-w-0 truncate text-slate-700">{d.label}</span><span className="shrink-0 tabular-nums font-semibold text-slate-800">{d.deaths}</span></div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-500" style={{ width: `${(d.deaths / reviews.reviewed) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Avoidable factors named most</p>
                {reviews.factors.length ? (
                  <ul className="mt-2 space-y-2">
                    {reviews.factors.slice(0, 6).map((f) => (
                      <li key={f.id} className="text-[13px]">
                        <div className="flex justify-between gap-2">
                          <span className="min-w-0 truncate text-slate-700" title={`${f.label} · ${f.levelLabel}`}>{f.label}</span>
                          <span className="shrink-0 tabular-nums font-semibold text-slate-800">{f.deaths}</span>
                        </div>
                        <p className="text-[11px] text-slate-500">{f.levelLabel}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-[13px] text-slate-500">None ticked yet.</p>}
              </div>
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">No death in this selection has review findings yet.</p>
        )}
      </Panel>
    </div>
  );
};

export default CausesView;
