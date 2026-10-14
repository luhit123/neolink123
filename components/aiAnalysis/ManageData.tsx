import React, { useEffect, useState } from 'react';
import { Database, Trash2 } from 'lucide-react';
import { countSampleCases, loadSampleData, removeSampleData } from '../../services/aiAnalysis/repository';
import { confirmDialog } from '../../utils/confirmDialog';
import { Card } from './ui';

interface Props {
  /** Called after sample data is loaded or removed, so the page reloads. */
  onChanged: () => void;
}

/** SuperAdmin only: put the sample districts on the server, or take them off. */
const ManageData: React.FC<Props> = ({ onChanged }) => {
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState<null | 'loading' | 'removing'>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshCount = () => countSampleCases().then(setCount).catch((e) => setError(String(e?.message ?? e)));
  useEffect(() => { refreshCount(); }, []);

  const load = async () => {
    setBusy('loading'); setError(null); setMessage(null); setProgress({ done: 0, total: 1 });
    try {
      const r = await loadSampleData((done, total) => setProgress({ done, total }));
      setMessage(`Loaded ${r.cases.toLocaleString('en-IN')} sample cases, ${r.areas} areas and ${r.facilities} facilities.`);
      await refreshCount();
      onChanged();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null); setProgress(null);
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Remove sample data?',
      message: 'This deletes every sample record (fictional districts, facilities and cases). Real records are not touched.',
      confirmLabel: 'Remove sample data',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy('removing'); setError(null); setMessage(null); setProgress({ done: 0, total: 0 });
    try {
      const n = await removeSampleData((done) => setProgress({ done, total: 0 }));
      setMessage(`Removed ${n.toLocaleString('en-IN')} sample records.`);
      await refreshCount();
      onChanged();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null); setProgress(null);
    }
  };

  return (
    <Card title="Sample data" subtitle="Three fictional districts for trying out the analysis">
      <div className="space-y-3 text-sm text-slate-700">
        <p>
          The sample has 3 districts, 9 blocks, about 4,300 births over two years and these built-in patterns, so you can check that
          the analysis finds them:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Char Block</strong> (Dighalbari): an anemia hotspot, with most mothers moderately or severely anemic.</li>
          <li><strong>Hill Block</strong> (Kalapani): remote villages, 2–4 hours from the newborn unit, with long referral journeys.</li>
          <li><strong>Winter</strong>: deaths from cold rise every December to February.</li>
          <li><strong>Dighalbari District Hospital</strong>: an overcrowded newborn unit with fewer nurses per baby.</li>
        </ul>
        <p className="text-slate-500">
          Every sample record is marked as sample and can be removed in one step. Names in the sample are made up.
        </p>
        <p>
          Stored now: <strong>{count === null ? '…' : `${count.toLocaleString('en-IN')} sample cases`}</strong>
        </p>
        {progress && (
          <div aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-sky-600 transition-all"
                style={{ width: progress.total ? `${Math.round((progress.done / progress.total) * 100)}%` : '100%' }}
              />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {busy === 'loading' ? `Writing ${progress.done.toLocaleString('en-IN')} of ${progress.total.toLocaleString('en-IN')} records…`
                : `Removed ${progress.done.toLocaleString('en-IN')} records…`}
            </p>
          </div>
        )}
        {message && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">{message}</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={load}
            disabled={!!busy || (count ?? 0) > 0}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Database className="h-4 w-4" aria-hidden />
            {busy === 'loading' ? 'Loading…' : 'Load sample data'}
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={!!busy || !count}
            className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {busy === 'removing' ? 'Removing…' : 'Remove sample data'}
          </button>
        </div>
      </div>
    </Card>
  );
};

export default ManageData;
