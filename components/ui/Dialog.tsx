import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from './cn';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Bottom sheet on phones (default) or always centred. */
  mobile?: 'sheet' | 'center';
  className?: string;
}

const SIZES = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' };

/**
 * Modal dialog. On phones it slides up as a bottom sheet (thumb reach);
 * from 640 px it is a centred dialog. Esc and the backdrop close it.
 */
export const Dialog: React.FC<DialogProps> = ({
  open, onClose, title, description, children, footer, size = 'md', mobile = 'sheet', className,
}) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Parents often pass a new onClose each render; keep the latest in a ref so
  // the open/close effect (focus, scroll lock) runs only when `open` changes.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className={cn('fixed inset-0 z-[90] flex justify-center', mobile === 'sheet' ? 'items-end sm:items-center' : 'items-center p-4', 'sm:p-6')}>
      <div className="nl-fade-in absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cn(
          'nl-sheet-in relative flex max-h-[calc(var(--screen-h)-2rem)] w-full flex-col overflow-hidden bg-white shadow-2xl outline-none',
          mobile === 'sheet' ? 'rounded-t-2xl pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0' : 'rounded-2xl',
          SIZES[size],
          className,
        )}
      >
        {mobile === 'sheet' && (
          <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-slate-300" />
          </div>
        )}
        {title && (
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 pb-3 pt-3 sm:pt-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold text-ink">{title}</h2>
              {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-subtle hover:bg-slate-100 hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-line bg-surface-muted px-5 py-3 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
};
