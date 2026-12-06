import React, { useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronRight, LogOut, Menu, Plus, RefreshCw } from 'lucide-react';
import { cn } from '../ui/cn';
import { Button, IconButton } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { haptics } from '../../utils/haptics';

/**
 * NeoLink navigation shell.
 *
 *  - Desktop/tablet landscape (≥1024 px): fixed left sidebar with every
 *    destination, an "Add patient" primary action and the account block.
 *  - Phones/tablet portrait: slim top bar (hospital, role, notifications)
 *    and a bottom bar: Home · Patients · [Add] · Referrals · More.
 *    "More" opens a sheet with every other destination plus account actions,
 *    so nothing is hidden behind page-specific menus.
 */

export interface ShellNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  section: 'ward' | 'insights' | 'manage';
  /** Phones: show in the bottom bar ("tab") or in the More sheet ("more"). */
  mobile: 'tab' | 'more';
  description?: string;
  badge?: number;
}

export interface AppShellProps {
  items: ShellNavItem[];
  active: string;
  onAdd?: () => void;
  addLabel?: string;
  user: { name: string; role: string; email?: string };
  institutionName?: string;
  onLogout: () => void;
  onRefresh?: () => void;
  /** Notification bell (desktop sidebar header and phone top bar). */
  renderBell?: (placement: 'sidebar' | 'topbar') => React.ReactNode;
  children: React.ReactNode;
}

const SECTION_LABEL: Record<ShellNavItem['section'], string> = {
  ward: 'Ward',
  insights: 'Insights',
  manage: 'Manage',
};

export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 36, className }) => (
  <span
    aria-hidden="true"
    className={cn('inline-flex shrink-0 items-center justify-center rounded-lg bg-primary-600 text-white shadow-xs', className)}
    style={{ width: size, height: size }}
  >
    <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 18V6l12 12V6" />
    </svg>
  </span>
);

export const initialsOf = (name: string) =>
  name
    .replace(/^dr\.?\s+/i, '')
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'U';

const Avatar: React.FC<{ name: string; size?: 'sm' | 'md' }> = ({ name, size = 'md' }) => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-flex shrink-0 items-center justify-center rounded-full bg-primary-100 font-semibold text-primary-800',
      size === 'md' ? 'h-9 w-9 text-sm' : 'h-8 w-8 text-xs',
    )}
  >
    {initialsOf(name)}
  </span>
);

const CountBadge: React.FC<{ count?: number; className?: string }> = ({ count, className }) =>
  count ? (
    <span className={cn('inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-critical-600 px-1.5 text-[11px] font-bold leading-5 text-white', className)}>
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

const AppShell: React.FC<AppShellProps> = ({
  items, active, onAdd, addLabel = 'Add patient', user, institutionName, onLogout, onRefresh, renderBell, children,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const sections = useMemo(() => {
    const order: ShellNavItem['section'][] = ['ward', 'insights', 'manage'];
    return order
      .map((section) => ({ section, items: items.filter((i) => i.section === section) }))
      .filter((s) => s.items.length > 0);
  }, [items]);

  const tabs = items.filter((i) => i.mobile === 'tab').slice(0, 4);
  const moreItems = items.filter((i) => i.mobile === 'more');
  const moreActive = moreItems.some((i) => i.key === active);
  const moreBadge = moreItems.reduce((sum, i) => sum + (i.badge || 0), 0);

  const select = (item: ShellNavItem) => {
    haptics.tap();
    setMoreOpen(false);
    item.onSelect();
  };

  const leftTabs = tabs.slice(0, Math.ceil(tabs.length / 2));
  const rightTabs = tabs.slice(Math.ceil(tabs.length / 2));

  const renderTab = (item: ShellNavItem) => {
    const isActive = item.key === active;
    const Icon = item.icon;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => select(item)}
        aria-current={isActive ? 'page' : undefined}
        className={cn('flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-primary-700' : 'text-ink-subtle')}
      >
        <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', isActive && 'bg-primary-100')}>
          <Icon className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.2 : 1.8} />
          {item.badge ? <CountBadge count={item.badge} className="absolute -right-0.5 -top-1 ring-2 ring-white" /> : null}
        </span>
        <span className="max-w-full truncate px-0.5">{item.label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-[var(--screen-h)] bg-canvas text-ink">
      {/* ── Desktop sidebar ─────────────────────────────────────────── */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-line bg-white lg:flex" aria-label="Main navigation">
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4">
          <BrandMark />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold leading-tight text-ink">NeoLink</p>
            <p className="truncate text-xs text-ink-subtle" title={institutionName}>{institutionName || 'Clinical records'}</p>
          </div>
          {renderBell?.('sidebar')}
        </div>

        {onAdd && (
          <div className="px-3 pt-4">
            <Button fullWidth leadingIcon={<Plus className="h-4 w-4" />} onClick={() => { haptics.tap(); onAdd(); }}>
              {addLabel}
            </Button>
          </div>
        )}

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {sections.map(({ section, items: sectionItems }) => (
            <div key={section}>
              <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-subtle">{SECTION_LABEL[section]}</p>
              <ul className="space-y-0.5">
                {sectionItems.map((item) => {
                  const isActive = item.key === active;
                  const Icon = item.icon;
                  return (
                    <li key={item.key}>
                      <button
                        type="button"
                        onClick={() => select(item)}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                          isActive ? 'bg-primary-50 font-semibold text-primary-700' : 'text-ink-muted hover:bg-slate-100 hover:text-ink',
                        )}
                      >
                        <Icon className={cn('h-[18px] w-[18px] shrink-0', isActive ? 'text-primary-600' : 'text-slate-400')} strokeWidth={1.9} />
                        <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                        <CountBadge count={item.badge} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-line p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <Avatar name={user.name} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink" title={user.email}>{user.name}</p>
              <p className="truncate text-xs text-ink-subtle">{user.role}</p>
            </div>
            {onRefresh && (
              <IconButton label="Reload latest data" size="sm" onClick={onRefresh}>
                <RefreshCw className="h-4 w-4" />
              </IconButton>
            )}
            <IconButton label="Sign out" size="sm" onClick={onLogout} className="hover:text-critical-700">
              <LogOut className="h-4 w-4" />
            </IconButton>
          </div>
        </div>
      </aside>

      {/* ── Phone top bar ───────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
        <div className="flex h-14 items-center gap-3 px-4">
          <BrandMark size={32} />
          {/* min-w-0 + truncate: the name shortens instead of pushing the buttons off a 375 px screen */}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold leading-tight text-ink">{institutionName || 'NeoLink'}</p>
            <p className="truncate text-xs text-ink-subtle">{user.role}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {renderBell?.('topbar')}
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-label="Account and settings"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full"
            >
              <Avatar name={user.name} size="sm" />
            </button>
          </div>
        </div>
      </header>

      {/* ── Content ─────────────────────────────────────────────────── */}
      <div className="pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-64">{children}</div>

      {/* ── Phone bottom bar ────────────────────────────────────────── */}
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="mx-auto flex h-16 max-w-xl items-stretch px-1">
          {leftTabs.map(renderTab)}
          {onAdd && (
            <button
              type="button"
              onClick={() => { haptics.impact(); onAdd(); }}
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-primary-700"
            >
              <span className="flex h-9 w-12 items-center justify-center rounded-xl bg-primary-600 text-white shadow-md">
                <Plus className="h-5 w-5" strokeWidth={2.4} />
              </span>
              <span>Add</span>
            </button>
          )}
          {rightTabs.map(renderTab)}
          <button
            type="button"
            onClick={() => { haptics.tap(); setMoreOpen(true); }}
            aria-current={moreActive ? 'page' : undefined}
            aria-haspopup="dialog"
            className={cn('flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', moreActive ? 'text-primary-700' : 'text-ink-subtle')}
          >
            <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full', moreActive && 'bg-primary-100')}>
              <Menu className="h-[22px] w-[22px]" strokeWidth={moreActive ? 2.2 : 1.8} />
              {moreBadge ? <CountBadge count={moreBadge} className="absolute -right-0.5 -top-1 ring-2 ring-white" /> : null}
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* ── More sheet (phones) ─────────────────────────────────────── */}
      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" size="sm">
        <div className="px-3 py-2">
          <ul className="divide-y divide-line">
            {moreItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === active;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => select(item)}
                    className={cn('flex min-h-[56px] w-full items-center gap-3 rounded-lg px-2 py-2 text-left', isActive ? 'bg-primary-50' : 'hover:bg-slate-50')}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <Icon className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{item.label}</span>
                      {item.description && <span className="block truncate text-xs text-ink-subtle">{item.description}</span>}
                    </span>
                    <CountBadge count={item.badge} />
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="mx-3 mb-3 mt-1 rounded-xl border border-line bg-surface-muted p-3">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
              <p className="truncate text-xs text-ink-subtle">{user.role}{institutionName ? ` · ${institutionName}` : ''}</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {onRefresh && (
              <Button variant="secondary" leadingIcon={<RefreshCw className="h-4 w-4" />} onClick={onRefresh}>
                Reload
              </Button>
            )}
            <Button variant="danger-outline" leadingIcon={<LogOut className="h-4 w-4" />} onClick={onLogout} className={cn(!onRefresh && 'col-span-2')}>
              Sign out
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};

export default AppShell;
