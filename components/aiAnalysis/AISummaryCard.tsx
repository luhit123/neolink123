import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import {
  AISummary, hasAIConsent, SummaryFacts, SummaryLanguage, SUMMARY_LANGUAGES, writeAISummary,
} from '../../services/aiAnalysis/aiNarrative';

interface Props {
  facts: SummaryFacts;
}

/**
 * On request, Gemini writes a short summary from the page's totals. Only the
 * numbers shown on the page are sent; every number in the answer is checked.
 */
const AISummaryCard: React.FC<Props> = ({ facts }) => {
  const [language, setLanguage] = useState<SummaryLanguage>('English');
  const [summary, setSummary] = useState<AISummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A different selection makes an old summary wrong; clear it.
  useEffect(() => { setSummary(null); setError(null); }, [facts]);

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!(await hasAIConsent())) {
        setError('AI summaries are off for your account. To turn them on, sign out and tick "Optional AI features" when signing in.');
        return;
      }
      setSummary(await writeAISummary(facts, language));
    } catch (e: any) {
      setError(e?.code === 'functions/resource-exhausted'
        ? 'Too many AI requests just now. Please try again in a minute.'
        : 'The AI summary could not be written right now. The statistics below are unaffected.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-sky-600 p-[1px] shadow-[0_12px_32px_-18px_rgba(79,70,229,0.6)]">
      <div className="rounded-[15px] bg-white/95 p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div className="mr-auto min-w-0 flex-1 basis-40">
          <h3 className="text-[15px] font-semibold tracking-tight text-slate-900">AI summary</h3>
          <p className="text-[11px] text-slate-500">Key points and priorities from this page · no patient details sent</p>
        </div>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs" role="group" aria-label="Summary language">
          {SUMMARY_LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLanguage(l.id)}
              aria-pressed={language === l.id}
              className={`rounded-md px-2 py-1 font-medium ${language === l.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
            >
              {l.id === 'English' ? 'EN' : l.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={write}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Writing…' : summary ? 'Rewrite' : 'Write summary'}
        </button>
      </header>
      {error && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</p>}

      {summary && (
        <div className="mt-3 space-y-3 text-sm text-slate-800" lang={summary.language === 'Assamese' ? 'as' : summary.language === 'Hindi' ? 'hi' : 'en'}>
          <p className="text-base font-semibold text-slate-900">{summary.headline}</p>
          {summary.findings.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {summary.findings.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          )}
          {summary.priorities.length > 0 && (
            <div className="space-y-2">
              {summary.priorities.map((p, i) => (
                <div key={i} className="rounded-xl border border-indigo-100 bg-white p-3">
                  <p className="font-semibold text-slate-900">{i + 1}. {p.action}</p>
                  <p className="mt-0.5 text-xs text-slate-600"><strong>Who:</strong> {p.who}</p>
                  <p className="mt-0.5 text-xs text-slate-600"><strong>Why:</strong> {p.why}</p>
                </div>
              ))}
            </div>
          )}
          {summary.caution && <p className="text-xs text-slate-600">{summary.caution}</p>}
          {summary.unverifiedNumbers.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Every number above matches the statistics.
            </p>
          ) : (
            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              These numbers are not in the statistics and may be wrong: {summary.unverifiedNumbers.join(', ')}. Rely on the charts below.
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            Written by Google Gemini ({summary.model}) from the totals on this page. It can miss things; the charts below are the reference.
          </p>
        </div>
      )}
      </div>
    </section>
  );
};

export default AISummaryCard;
