import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { Button, cn } from '../ui';
import {
  AISummary, hasAIConsent, SummaryFacts, SummaryLanguage, SUMMARY_LANGUAGES, writeAISummary,
} from '../../services/aiAnalysis/aiNarrative';

interface Props {
  facts: SummaryFacts;
  title?: string;
  subtitle?: string;
  className?: string;
}

/**
 * On request, the AI writes a short summary from the page's totals (OpenAI,
 * Gemini as fallback, through NeoLink's server). Only the numbers shown on
 * the page are sent; every number in the answer is checked.
 */
const AISummaryCard: React.FC<Props> = ({
  facts,
  title = 'AI summary',
  subtitle = 'Key points and priorities from this page · no patient details sent',
  className,
}) => {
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
    <section className={cn('rounded-xl border border-primary-200 bg-surface p-4 shadow-xs sm:p-5', className)}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-600 text-white">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div className="mr-auto min-w-0 flex-1 basis-48">
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <p className="text-[13px] text-ink-muted">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[13px]" role="group" aria-label="Summary language">
            {SUMMARY_LANGUAGES.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLanguage(l.id)}
                aria-pressed={language === l.id}
                className={cn('h-8 rounded-md px-2.5 font-medium', language === l.id ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink')}
              >
                {l.id === 'English' ? 'EN' : l.label}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={write} loading={busy}>
            {busy ? 'Writing…' : summary ? 'Rewrite' : 'Write summary'}
          </Button>
        </div>
      </header>
      {error && <p className="mt-3 rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-800">{error}</p>}

      {summary && (
        <div className="mt-4 space-y-3 text-sm text-ink" lang={summary.language === 'Assamese' ? 'as' : summary.language === 'Hindi' ? 'hi' : 'en'}>
          <p className="text-base font-semibold text-ink">{summary.headline}</p>
          {summary.findings.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-ink-muted">
              {summary.findings.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          )}
          {summary.priorities.length > 0 && (
            <ol className="space-y-2">
              {summary.priorities.map((p, i) => (
                <li key={i} className="rounded-lg border border-line bg-surface-muted p-3">
                  <p className="font-semibold text-ink">{i + 1}. {p.action}</p>
                  <p className="mt-0.5 text-xs text-ink-muted"><span className="font-semibold">Who:</span> {p.who}</p>
                  <p className="mt-0.5 text-xs text-ink-muted"><span className="font-semibold">Why:</span> {p.why}</p>
                </li>
              ))}
            </ol>
          )}
          {summary.caution && <p className="text-xs text-ink-muted">{summary.caution}</p>}
          {summary.unverifiedNumbers.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-success-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Every number above matches the statistics.
            </p>
          ) : (
            <p className="flex items-start gap-1.5 rounded-lg bg-warning-50 px-2 py-1.5 text-xs font-medium text-warning-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              These numbers are not in the statistics and may be wrong: {summary.unverifiedNumbers.join(', ')}. Rely on the figures on this page.
            </p>
          )}
          <p className="text-xs text-ink-subtle">
            Written by {summary.provider} from the totals on this page. It can miss things; the figures on this page are the reference.
          </p>
        </div>
      )}
    </section>
  );
};

export default AISummaryCard;
