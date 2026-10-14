/**
 * In-app dialogs: confirm, message (alert) and text input (prompt).
 *
 * Use these instead of window.confirm / window.prompt: many embedded and in-app
 * browsers (e.g. links opened from WhatsApp, or desktop app web views) never show
 * the browser's own dialogs and silently answer "Cancel", so the guarded action
 * just does nothing. window.alert is routed here globally (installInAppAlert).
 *
 *   if (!(await confirmDialog({ title: 'Remove login?', tone: 'danger' }))) return;
 *   const reason = await promptDialog({ title: 'Reason for rejection' }); // null = cancelled
 *   void alertDialog('Saved');
 *
 * Rendered by <ConfirmDialogHost /> (mounted once in index.tsx).
 */
export interface ConfirmDialogOptions {
  title: string;
  /** Plain text; line breaks are kept. */
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 'danger' styles the confirm button red and focuses Cancel by default. */
  tone?: 'default' | 'danger';
}

export interface PromptDialogOptions extends ConfirmDialogOptions {
  defaultValue?: string;
  placeholder?: string;
  /** Disallow confirming with an empty answer. */
  required?: boolean;
  multiline?: boolean;
}

export type DialogRequest =
  | { kind: 'confirm'; options: ConfirmDialogOptions; resolve: (confirmed: boolean) => void }
  | { kind: 'alert'; options: ConfirmDialogOptions; resolve: () => void }
  | { kind: 'prompt'; options: PromptDialogOptions; resolve: (value: string | null) => void };

/** @deprecated name kept for the original confirm-only host API */
export type ConfirmDialogRequest = DialogRequest;

type Host = (request: DialogRequest) => void;
let host: Host | null = null;
let nativeAlert: ((message?: unknown) => void) | null = null;

/** Called by ConfirmDialogHost; returns an unregister function. */
export const registerConfirmDialogHost = (next: Host): (() => void) => {
  host = next;
  return () => {
    if (host === next) host = null;
  };
};

const joined = (options: ConfirmDialogOptions) => [options.title, options.message].filter(Boolean).join('\n\n');

/** Resolves true if the user confirms, false if they cancel or dismiss. */
export const confirmDialog = (options: ConfirmDialogOptions): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    if (host) {
      host({ kind: 'confirm', options, resolve });
      return;
    }
    // No host mounted (should not happen in the app): fall back to the browser dialog.
    resolve(typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(joined(options)) : false);
  });

/** Shows a message with an OK button. Resolves when dismissed. */
export const alertDialog = (messageOrOptions: string | ConfirmDialogOptions): Promise<void> => {
  const options: ConfirmDialogOptions = typeof messageOrOptions === 'string'
    ? { title: messageOrOptions }
    : messageOrOptions;
  return new Promise<void>((resolve) => {
    if (host) {
      host({ kind: 'alert', options, resolve });
      return;
    }
    (nativeAlert || (typeof window !== 'undefined' ? window.alert : null))?.call(window, joined(options));
    resolve();
  });
};

/** Asks for text. Resolves with the (trimmed) answer, or null if cancelled. */
export const promptDialog = (options: PromptDialogOptions): Promise<string | null> =>
  new Promise<string | null>((resolve) => {
    if (host) {
      host({ kind: 'prompt', options, resolve });
      return;
    }
    const value = typeof window !== 'undefined' && typeof window.prompt === 'function'
      ? window.prompt(joined(options), options.defaultValue)
      : null;
    resolve(value === null ? null : value.trim());
  });

/**
 * Route window.alert() to the in-app dialog, so every existing message box also
 * works in browsers that suppress native dialogs. Messages no longer block the
 * code that follows (they rarely need to).
 */
export const installInAppAlert = (): void => {
  if (typeof window === 'undefined' || nativeAlert) return;
  nativeAlert = window.alert.bind(window);
  window.alert = (message?: unknown) => {
    const text = message === undefined || message === null ? '' : String(message);
    // Multi-line alerts: first line as the title, the rest as the message.
    const [first, ...rest] = text.split('\n');
    void alertDialog(rest.length ? { title: first, message: rest.join('\n').trim() } : { title: text });
  };
};
