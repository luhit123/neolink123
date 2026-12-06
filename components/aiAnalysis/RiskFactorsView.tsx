/**
 * Risk factors: every factor checked against death in the unit (or death
 * within 24 h of arrival), filterable by group, plus dangerous combinations
 * and the factors that cannot be analysed because they are not recorded.
 */
import React, { useMemo, useState } from 'react';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import { analyseAllFactors, dangerousCombinations, makeContext } from '../../services/aiAnalysis/riskAnalysis';
import { OUTCOME_BY_ID, RISK_DOMAINS, RISK_FACTORS, RiskDomain } from '../../services/aiAnalysis/riskFactors';
import { combinationsInsight, fmt, riskExplorerInsight, times } from '../../services/aiAnalysis/insights';
import { Panel, RiskForest } from './ui';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
}

const OUTCOME_IDS = ['death-in-unit', 'death-within-24h-of-arrival'] as const;
const SHOW_FIRST = 12;

const RiskFactorsView: React.FC<Props> = ({ cases, areas }) => {
  const [outcomeId, setOutcomeId] = useState<(typeof OUTCOME_IDS)[number]>('death-in-unit');
  const [domain, setDomain] = useState<RiskDomain | 'all'>('all');
  const [showAll, setShowAll] = useState(false);
  const outcome = OUTCOME_BY_ID[outcomeId];

  const a = useMemo(() => {
    const ctx = makeContext(areas);
    const all = analyseAllFactors(cases, outcome, ctx);
    const analysable = all.filter((f) => f.exposed.n >= 5 && f.unexposed.n >= 5 && f.relativeRisk !== null);
    const notRecorded = all.filter((f) => !analysable.includes(f));
    const combos = dangerousCombinations(cases, outcome, ctx, analysable.map((f) => f.factor), 10).slice(0, 4);
    return { analysable, notRecorded, combos };
  }, [cases, areas, outcome]);

  const shown = a.analysable
    .filter((f) => domain === 'all' || f.factor.domain === domain)
    .sort((x, y) => Number(y.clearlyHigher) - Number(x.clearlyHigher) || (y.relativeRisk ?? 0) - (x.relativeRisk ?? 0));
  const domains = (Object.keys(RISK_DOMAINS) as RiskDomain[]).filter((d) => a.analysable.some((f) => f.factor.domain === d));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {OUTCOME_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setOutcomeId(id)}
            aria-pressed={outcomeId === id}
            className={`rounded-xl px-3 py-1.5 text-sm font-semibold ${outcomeId === id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}
          >
            {OUTCOME_BY_ID[id].label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <Panel
          title="Every risk factor"
          subtitle={`${a.analysable.length} of ${RISK_FACTORS.length} factors have enough records · red = clearly raises the risk, grey = not clear`}
          insight={riskExplorerInsight(a.analysable, outcome.label, a.analysable.length)}
        >
          {domains.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-1">
              {(['all', ...domains] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => { setDomain(d); setShowAll(false); }}
                  aria-pressed={domain === d}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${domain === d ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-600'}`}
                >
                  {d === 'all' ? 'All groups' : RISK_DOMAINS[d]}
                </button>
              ))}
            </div>
          )}
          {shown.length ? (
            <>
              <RiskForest rows={(showAll ? shown : shown.slice(0, SHOW_FIRST)).map((f) => ({
                id: f.factor.id,
                label: f.factor.label,
                rr: f.relativeRisk ?? 1,
                low: f.ciLow ?? 1,
                high: f.ciHigh ?? 1,
                muted: !f.clearlyHigher,
                detail: `${f.factor.definition} With: ${fmt((f.exposed.risk ?? 0) * 100)}% (${f.exposed.events}/${f.exposed.n}). Without: ${fmt((f.unexposed.risk ?? 0) * 100)}% (${f.unexposed.events}/${f.unexposed.n}).`,
              }))} />
              {shown.length > SHOW_FIRST && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-semibold text-sky-700 hover:text-sky-900">
                  {showAll ? 'Show fewer' : `Show all ${shown.length}`}
                </button>
              )}
            </>
          ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">No factor in this group has enough records.</p>}
        </Panel>

        <div className="space-y-4">
          <Panel title="Dangerous combinations" subtitle="Pairs that are worse together than the two risks added up" insight={combinationsInsight(a.combos)}>
            {a.combos.length ? (
              <ul className="space-y-2">
                {a.combos.map((c) => (
                  <li key={`${c.a.id}-${c.b.id}`} className="rounded-xl bg-red-50/60 p-3 ring-1 ring-red-100">
                    <p className="text-[13px] font-semibold text-slate-900">{c.a.label} <span className="text-red-600">+</span> {c.b.label}</p>
                    <p className="mt-1 text-[12px] text-slate-600">
                      Together <strong className="text-red-700">{times(c.relativeRiskBoth)}</strong> the risk · alone {times(c.relativeRiskAOnly)} and {times(c.relativeRiskBOnly)} · {c.both.events} of {c.both.n} died
                    </p>
                  </li>
                ))}
              </ul>
            ) : <p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">No combination stands out with the records so far.</p>}
          </Panel>

          <Panel title="Not enough records" subtitle={`${a.notRecorded.length} factors can't be analysed yet`}>
            <div className="flex flex-wrap gap-1">
              {a.notRecorded.slice(0, 40).map((f) => (
                <span key={f.factor.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500" title={f.factor.definition}>{f.factor.label}</span>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-slate-500">
              Fill "Background for review" and "Lab results" on each baby's page to bring these in. Most are quick ticks about the mother, the birth and the journey.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
};

export default RiskFactorsView;
