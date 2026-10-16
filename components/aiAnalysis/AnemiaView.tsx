/**
 * Anemia, and the same in-depth view for any other risk factor.
 */
import React, { useState } from 'react';
import { Droplet } from 'lucide-react';
import type { AnalysisCase, Area } from '../../services/aiAnalysis/types';
import FactorExplorer from './FactorExplorer';

interface Props {
  cases: AnalysisCase[];
  areas: Area[];
}

const AnemiaView: React.FC<Props> = ({ cases, areas }) => {
  const [mode, setMode] = useState<'anemia' | 'any'>('anemia');
  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl bg-white p-0.5 ring-1 ring-slate-200" role="group" aria-label="View">
        {([['anemia', 'Anemia'], ['any', 'Any risk factor']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMode(id)}
            aria-pressed={mode === id}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'anemia' ? (
        <FactorExplorer
          key="anemia"
          cases={cases}
          areas={areas}
          factorId="any-anemia"
          intro={(
            <p className="flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
              <Droplet className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden />
              <span>
                Mothers with "Maternal anemia" ticked in the maternal history of their baby's NeoLink record. Hb values by trimester,
                with adjustable cut-offs (normal from 11, mild 10–10.9, moderate 7–9.9, severe below 7 g/dL), come with data entry (step 9).
              </span>
            </p>
          )}
        />
      ) : (
        <FactorExplorer key="any" cases={cases} areas={areas} />
      )}
    </div>
  );
};

export default AnemiaView;
