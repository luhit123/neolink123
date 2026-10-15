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
    <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-sky-50 p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-5 w-5 text-indigo-600" aria-hidden />
        <h3 className="mr-auto text-base font-semibold text-slate-900">AI summary</h3>
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as SummaryLanguage)}
          aria-label="Summary language"
          className="rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-sm text-slate-700"
        >
          {SUMMARY_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
        <button
          type="button"
          onClick={write}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Writing…' : summary ? 'Write again' : 'Write AI summary'}
        </button>
      </header>

      {!summary && !error && (
        <p className="mt-2 text-sm text-slate-600">
          Gemini reads the totals on this page and writes the main points and priorities in plain words.
          Only totals and rates are sent, never patient details. Every number it writes is checked against the statistics.
        </p>
      )}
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
            Written by Google Gemini ({summary.model}) from the totals on this page. An AI summary can miss or misread things;
            the charts and notes below are the reference.
          </p>
        </div>
      )}
    </section>
  );
};

export default AISummaryCard;
