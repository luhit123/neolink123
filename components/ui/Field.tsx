import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from './cn';

// 16 px text on phones stops iOS zooming into the field; 14 px from sm up.
const CONTROL =
  'w-full rounded-lg border border-line-strong bg-white text-base text-ink shadow-xs outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-slate-400 sm:text-sm ' +
  'focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/15 ' +
  'disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle ' +
  'aria-[invalid=true]:border-critical-500 aria-[invalid=true]:focus:ring-critical-500/15';

export interface FieldProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  className?: string;
  /** Render-prop receives the generated id and aria props for the control. */
  children: (control: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }) => React.ReactNode;
}

/** Label + control + hint/error, wired for screen readers. */
export const Field: React.FC<FieldProps> = ({ label, hint, error, required, className, children }) => {
  const id = useId();
  const hintId = `${id}-hint`;
  const describedBy = error || hint ? hintId : undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline gap-0.5">
        <label htmlFor={id} className="block text-sm font-medium text-ink">{label}</label>
        {required && <span className="text-sm font-medium text-critical-600" aria-hidden="true">*</span>}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, 'aria-required': required || undefined })}
      {error ? (
        <p id={hintId} role="alert" className="text-sm font-medium text-critical-700">{error}</p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-ink-subtle">{hint}</p>
      ) : null}
    </div>
  );
};

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { leadingIcon?: React.ReactNode }>(
  ({ className, leadingIcon, ...rest }, ref) =>
    leadingIcon ? (
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">{leadingIcon}</span>
        <input ref={ref} className={cn(CONTROL, 'h-11 pl-10 pr-3.5', className)} {...rest} />
      </div>
    ) : (
      <input ref={ref} className={cn(CONTROL, 'h-11 px-3.5', className)} {...rest} />
    ),
);
Input.displayName = 'Input';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...rest }, ref) => (
    <div className="relative">
      <select ref={ref} className={cn(CONTROL, 'h-11 appearance-none pl-3.5 pr-10', className)} {...rest}>
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
  ),
);
Select.displayName = 'Select';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, rows = 4, ...rest }, ref) => (
    <textarea ref={ref} rows={rows} className={cn(CONTROL, 'px-3.5 py-2.5', className)} {...rest} />
  ),
);
Textarea.displayName = 'Textarea';

/** Inline message banner for success / error / info feedback. */
export const Alert: React.FC<{
  tone?: 'success' | 'critical' | 'warning' | 'info';
  children: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}> = ({ tone = 'info', children, onDismiss, className }) => {
  const tones = {
    success: 'border-success-200 bg-success-50 text-success-800',
    critical: 'border-critical-200 bg-critical-50 text-critical-800',
    warning: 'border-warning-200 bg-warning-50 text-warning-800',
    info: 'border-primary-200 bg-primary-50 text-primary-800',
  };
  return (
    <div role={tone === 'critical' ? 'alert' : 'status'} className={cn('flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm', tones[tone], className)}>
      <div className="min-w-0">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="-my-1 shrink-0 rounded-md px-2 py-1 font-semibold hover:bg-black/5">
          Dismiss
        </button>
      )}
    </div>
  );
};
