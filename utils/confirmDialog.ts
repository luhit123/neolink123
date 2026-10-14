/**
 * In-app confirmation dialog.
 *
 * Use instead of window.confirm(): many embedded and in-app browsers (e.g. links
 * opened from WhatsApp, or desktop app web views) never show the browser's own
 * dialog and silently answer "Cancel", so the guarded action just does nothing.
 *
 *   if (!(await confirmDialog({ title: 'Remove login?', tone: 'danger' }))) return;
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

export interface ConfirmDialogRequest {
  options: ConfirmDialogOptions;
  resolve: (confirmed: boolean) => void;
}

type Host = (request: ConfirmDialogRequest) => void;
let host: Host | null = null;

/** Called by ConfirmDialogHost; returns an unregister function. */
export const registerConfirmDialogHost = (next: Host): (() => void) => {
  host = next;
  return () => {
    if (host === next) host = null;
  };
};

/** Resolves true if the user confirms, false if they cancel or dismiss. */
export const confirmDialog = (options: ConfirmDialogOptions): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    if (host) {
      host({ options, resolve });
      return;
    }
    // No host mounted (should not happen in the app): fall back to the browser dialog.
    resolve(typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm([options.title, options.message].filter(Boolean).join('\n\n'))
      : false);
  });
