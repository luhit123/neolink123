import React, { useEffect, useRef, useState } from 'react';
import { DialogRequest, registerConfirmDialogHost } from '../../utils/confirmDialog';

/**
 * Renders confirmDialog / alertDialog / promptDialog requests as in-app modals.
 * Mount once at the root. Requests are queued, so dialogs never overlap.
 */
const ConfirmDialogHost: React.FC = () => {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const [text, setText] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => registerConfirmDialogHost((request) => setQueue((current) => [...current, request])), []);

  const current = queue[0];
  const danger = current?.options.tone === 'danger';
  const isPrompt = current?.kind === 'prompt';
  const promptRequired = current?.kind === 'prompt' && current.options.required === true;

  const close = (confirmed: boolean) => {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(confirmed);
    else if (current.kind === 'alert') current.resolve();
    else current.resolve(confirmed ? text.trim() : null);
    setQueue((rest) => rest.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    setText(current.kind === 'prompt' ? current.options.defaultValue || '' : '');
    // Safer default for destructive actions: focus Cancel.
    if (current.kind === 'prompt') setTimeout(() => inputRef.current?.focus(), 0);
    else (danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  if (!current) return null;
  const { title, message } = current.options;
  const confirmLabel = current.options.confirmLabel || (current.kind === 'alert' ? 'OK' : 'Confirm');
  const cancelLabel = current.options.cancelLabel || 'Cancel';
  const confirmDisabled = promptRequired && !text.trim();

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center"
      onClick={() => close(false)}
    >
      <form
        role={current.kind === 'alert' ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={message ? 'confirm-dialog-message' : undefined}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!confirmDisabled) close(true);
        }}
      >
        <h2 id="confirm-dialog-title" className={`whitespace-pre-line text-lg font-bold ${danger ? 'text-rose-700' : 'text-slate-900'}`}>
          {title}
        </h2>
        {message && (
          <p id="confirm-dialog-message" className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">
            {message}
          </p>
        )}
        {isPrompt && (
          current.kind === 'prompt' && current.options.multiline ? (
            <textarea
              ref={inputRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={current.options.placeholder}
              rows={3}
              className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-400/20"
            />
          ) : (
            <input
              ref={inputRef}
              type="text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={current.kind === 'prompt' ? current.options.placeholder : undefined}
              className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-400/20"
            />
          )
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {current.kind !== 'alert' && (
            <button
              ref={cancelRef}
              type="button"
              onClick={() => close(false)}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            type="submit"
            disabled={confirmDisabled}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-sky-600 hover:bg-sky-700'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ConfirmDialogHost;
