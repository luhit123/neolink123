import React from 'react';
import { AlertTriangle, CheckCircle2, Mic } from 'lucide-react';
import type { VoiceNoteSource } from '../../types';

/**
 * Shows how an AI-written note compares with the dictation it came from:
 * what to check, the wording standards applied, and what was actually said.
 */
const NoteCheckPanel: React.FC<{ voice: VoiceNoteSource; className?: string }> = ({ voice, className = '' }) => {
  const issues = voice.issues || [];
  const fixes = voice.fixes || [];
  return (
    <div className={`no-print rounded-lg border text-sm ${issues.length ? 'border-warning-200 bg-warning-50' : 'border-success-200 bg-success-50'} ${className}`}>
      <div className="flex items-start gap-2 px-3 py-2.5">
        {issues.length ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-600" aria-hidden />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-600" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${issues.length ? 'text-warning-900' : 'text-success-900'}`}>
            {issues.length
              ? `Check ${issues.length === 1 ? '1 item' : `${issues.length} items`} against the dictation`
              : 'Every number and drug matches the dictation'}
          </p>
          {issues.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-warning-900">
              {issues.map((issue, i) => (
                <li key={i} className="break-words">• {issue.message}</li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-xs text-ink-muted">
            Written by AI from voice dictation{fixes.length ? `. Standard wording applied: ${fixes.join(', ')}` : ''}.
          </p>
        </div>
      </div>
      {voice.dictation && (
        <details className="border-t border-black/5 px-3 py-2">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <Mic className="h-3.5 w-3.5" aria-hidden />
            What was said
          </summary>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{voice.dictation}</p>
        </details>
      )}
    </div>
  );
};

export default NoteCheckPanel;
