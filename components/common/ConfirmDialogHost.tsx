import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialogRequest, registerConfirmDialogHost } from '../../utils/confirmDialog';

/**
 * Renders confirmDialog() requests as an in-app modal. Mount once at the root.
 * Requests are queued, so two confirmations never overlap.
 */
const ConfirmDialogHost: React.FC = () => {
  const [queue, setQueue] = useState<ConfirmDialogRequest[]>([]);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => registerConfirmDialogHost((request) => setQueue((current) => [...current, request])), []);

  const current = queue[0];
  const danger = current?.options.tone === 'danger';

  const answer = (confirmed: boolean) => {
    if (!current) return;
    current.resolve(confirmed);
    setQueue((rest) => rest.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    // Safer default for destructive actions: focus Cancel.
    (danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') answer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  if (!current) return null;
  const { title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel' } = current.options;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center"
      onClick={() => answer(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={message ? 'confirm-dialog-message' : undefined}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-dialog-title" className={`text-lg font-bold ${danger ? 'text-rose-700' : 'text-slate-900'}`}>
          {title}
        </h2>
        {message && (
          <p id="confirm-dialog-message" className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">
            {message}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => answer(false)}
            className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => answer(true)}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-sky-600 hover:bg-sky-700'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDialogHost;
