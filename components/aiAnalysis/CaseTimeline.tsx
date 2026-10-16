/**
 * Case timeline: pick one baby (by NeoLink ID) and see the journey from birth
 * to outcome with red flags at each step. No names are shown.
 */
import React, { useMemo, useState } from 'react';
import { Baby, Flag, Hospital, HeartPulse, Search, Truck } from 'lucide-react';
import type { AnalysisCase } from '../../services/aiAnalysis/types';
import { caseTimeline, redFlagCount, TimelineStep } from '../../services/aiAnalysis/timeline';
import { CAUSE_INFO } from '../../services/aiAnalysis/insights';
import { Panel } from './ui';

interface Props {
  cases: AnalysisCase[];
}

type Filter = 'died' | 'in-unit' | 'all';
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'died', label: 'Deaths' },
  { id: 'in-unit', label: 'In the unit now' },
  { id: 'all', label: 'Everyone' },
];

const ref = (c: AnalysisCase) => c.displayRef ?? `#${c.id.split('-').pop()?.slice(-6).toUpperCase()}`;
const dateText = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ICON: Record<TimelineStep['key'], React.FC<{ className?: string }>> = { birth: Baby, arrival: Truck, stay: Hospital, outcome: HeartPulse };

const CaseTimeline: React.FC<Props> = ({ cases }) => {
  const [filter, setFilter] = useState<Filter>('died');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases
      .filter((c) => c.unitStay)
      .filter((c) => (filter === 'died' ? c.unitStay!.outcome === 'died' : filter === 'in-unit' ? !c.unitStay!.outcome : true))
      .filter((c) => !q || ref(c).toLowerCase().includes(q))
      .map((c) => ({ c, flags: redFlagCount(caseTimeline(c)) }))
      .sort((a, b) => (b.c.unitStay!.admittedAt ?? '').localeCompare(a.c.unitStay!.admittedAt ?? ''))
      .slice(0, 60);
  }, [cases, filter, search]);

  const current = list.find((x) => x.c.id === selected)?.c ?? list[0]?.c;
  const steps = useMemo(() => (current ? caseTimeline(current) : []), [current]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <Panel title="Choose a baby" subtitle="By NeoLink ID · newest admissions first · no names are shown">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => { setFilter(f.id); setSelected(null); }}
              aria-pressed={filter === f.id}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${filter === f.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className="relative mt-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search NeoLink ID"
            aria-label="Search NeoLink ID"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900"
          />
        </label>
        <ul className="mt-3 max-h-[26rem] space-y-1 overflow-y-auto pr-1">
          {list.map(({ c, flags }) => {
            const active = current?.id === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelected(c.id)}
                  aria-pressed={active}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left ${active ? 'bg-sky-50 ring-1 ring-sky-200' : 'hover:bg-slate-50'}`}
                >
                  <span className="min-w-0">
                    <span className="block font-mono text-xs font-semibold text-slate-800">{ref(c)}</span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {dateText(c.unitStay!.admittedAt)}{c.unitStay!.unitName ? ` · ${c.unitStay!.unitName}` : ''}
                      {c.death ? ` · ${CAUSE_INFO[c.death.mainCause].label}` : ''}
                    </span>
                  </span>
                  {flags > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                      <Flag className="h-3 w-3" aria-hidden />{flags}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {!list.length && <li className="px-2 py-6 text-center text-sm text-slate-500">No babies match.</li>}
        </ul>
      </Panel>

      {current ? (
        <Panel title={`Journey of ${ref(current)}`} subtitle="Birth → arrival → stay → outcome · red flags marked at each step">
          <ol className="relative space-y-5 border-l-2 border-slate-100 pl-6">
            {steps.map((st) => {
              const Icon = ICON[st.key];
              const red = st.flags.some((f) => f.level === 'red');
              return (
                <li key={st.key} className="relative">
                  <span className={`absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white ${red ? 'bg-red-600 text-white' : st.flags.length ? 'bg-amber-400 text-white' : 'bg-sky-600 text-white'}`}>
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p className="text-sm font-semibold text-slate-900">{st.title}</p>
                    {st.at && <p className="text-[11px] text-slate-500">{dateText(st.at)}</p>}
                  </div>
                  {st.facts.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[13px] text-slate-600">
                      {st.facts.map((f) => <li key={f}>{f}</li>)}
                    </ul>
                  )}
                  {st.flags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {st.flags.map((f) => (
                        <span key={f.label} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${f.level === 'red' ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
                          {f.label}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-[11px] text-slate-500">
            Built from the baby's NeoLink record. Details not filled in (mother's history, transport, birth weight) cannot be flagged.
          </p>
        </Panel>
      ) : (
        <Panel title="No baby selected"><p className="text-sm text-slate-600">Choose a baby from the list.</p></Panel>
      )}
    </div>
  );
};

export default CaseTimeline;
