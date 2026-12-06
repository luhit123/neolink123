/**
 * AppSkeleton - loading screens that show the shape of the content.
 * Uses the design-system tokens (canvas, surface, line, primary).
 */

import React from 'react';

const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
    <div aria-hidden="true" className={`animate-pulse rounded-lg bg-slate-200/80 ${className}`} />
);

const Spinner: React.FC = () => (
    <span aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-primary-100 border-t-primary-600" />
);

// Initial app loading screen, shown before auth is known (no shell yet).
export const AppLoadingSkeleton: React.FC = () => (
    <div className="flex min-h-[var(--screen-h)] flex-col items-center justify-center gap-4 bg-canvas px-6" role="status" aria-live="polite">
        <img src="/neolink-logo.png" alt="" className="h-14 w-14 rounded-2xl object-cover shadow-sm" />
        <div className="flex items-center gap-2.5 text-sm font-medium text-ink-muted">
            <Spinner />
            <span>Loading NeoLink…</span>
        </div>
    </div>
);

// In-shell skeleton for lazy-loaded pages; the shell's nav stays visible around it.
export const DashboardSkeleton: React.FC<{ title?: string }> = ({ title = 'Dashboard' }) => (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8" role="status" aria-live="polite">
        <div className="mb-5 flex items-center gap-2.5 text-sm font-medium text-ink-muted">
            <Spinner />
            <span>Loading {title}…</span>
        </div>
        <Bone className="mb-2 h-7 w-48" />
        <Bone className="mb-6 h-4 w-64 max-w-full" />
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-xl border border-line bg-surface p-4 shadow-xs">
                    <Bone className="mb-3 h-3 w-20" />
                    <Bone className="h-7 w-14" />
                </div>
            ))}
        </div>
        <div className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-xs">
            {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3">
                    <Bone className="h-10 w-10 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1">
                        <Bone className="mb-2 h-4 w-3/4" />
                        <Bone className="h-3 w-1/2" />
                    </div>
                </div>
            ))}
        </div>
    </div>
);

// Login page skeleton
export const LoginSkeleton: React.FC = () => (
    <div className="flex min-h-[var(--screen-h)] items-center justify-center bg-canvas p-4" role="status" aria-live="polite">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 shadow-sm">
            <Bone className="mx-auto mb-6 h-14 w-14 rounded-2xl" />
            <Bone className="mx-auto mb-2 h-7 w-48" />
            <Bone className="mx-auto mb-8 h-4 w-64 max-w-full" />
            <div className="space-y-4">
                <Bone className="h-11 w-full" />
                <Bone className="h-11 w-full" />
            </div>
            <Bone className="mt-6 h-12 w-full" />
        </div>
    </div>
);

export default AppLoadingSkeleton;
