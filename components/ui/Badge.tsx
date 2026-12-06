import React from 'react';
import { cn } from './cn';

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'critical' | 'info' | 'dark';

const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  primary: 'bg-primary-50 text-primary-700 ring-primary-200',
  success: 'bg-success-50 text-success-800 ring-success-200',
  warning: 'bg-warning-50 text-warning-800 ring-warning-200',
  critical: 'bg-critical-50 text-critical-700 ring-critical-200',
  info: 'bg-teal-50 text-teal-800 ring-teal-200',
  dark: 'bg-slate-800 text-white ring-slate-800',
};

const DOTS: Record<Tone, string> = {
  neutral: 'bg-slate-400',
  primary: 'bg-primary-500',
  success: 'bg-success-500',
  warning: 'bg-warning-500',
  critical: 'bg-critical-500',
  info: 'bg-teal-500',
  dark: 'bg-white',
};

export interface BadgeProps {
  tone?: Tone;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
  title?: string;
}

export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', size = 'sm', dot, className, children, title }) => (
  <span
    title={title}
    className={cn(
      'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ring-1 ring-inset',
      size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm',
      TONES[tone],
      className,
    )}
  >
    {dot && <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', DOTS[tone])} />}
    {children}
  </span>
);

/** One mapping from patient outcome to colour and label, used everywhere. */
export const OUTCOME_STYLE: Record<string, { tone: Tone; label: string }> = {
  'In Progress': { tone: 'primary', label: 'Active' },
  Discharged: { tone: 'success', label: 'Discharged' },
  Referred: { tone: 'warning', label: 'Referred' },
  'Step Down': { tone: 'info', label: 'Step down' },
  Deceased: { tone: 'dark', label: 'Deceased' },
  Observation: { tone: 'warning', label: 'Observation' },
};

export const outcomeTone = (outcome?: string): Tone => (outcome && OUTCOME_STYLE[outcome]?.tone) || 'neutral';
export const outcomeLabel = (outcome?: string): string => (outcome && OUTCOME_STYLE[outcome]?.label) || outcome || 'Unknown';

export const StatusPill: React.FC<{ outcome?: string; size?: 'sm' | 'md'; className?: string }> = ({ outcome, size = 'sm', className }) => (
  <Badge tone={outcomeTone(outcome)} size={size} dot className={className}>
    {outcomeLabel(outcome)}
  </Badge>
);
