/**
 * Time period filter for AI Analysis. Ranges are in local calendar days:
 * from 00:00 on the first day to the end of the last day.
 */
export type PeriodPreset = 'all' | '30d' | '3m' | '6m' | '12m' | 'this-year' | 'last-year' | 'custom';

export const PERIOD_OPTIONS: Array<{ id: PeriodPreset; label: string }> = [
  { id: 'all', label: 'All time' },
  { id: '30d', label: 'Last 30 days' },
  { id: '3m', label: 'Last 3 months' },
  { id: '6m', label: 'Last 6 months' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'this-year', label: 'This year' },
  { id: 'last-year', label: 'Last year' },
  { id: 'custom', label: 'Custom dates…' },
];

export interface PeriodRange {
  start: Date | null;
  end: Date | null;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const fromIsoDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** The date range for a preset; null for a custom range that is not complete yet. */
export const periodRange = (preset: PeriodPreset, from = '', to = '', now = new Date()): PeriodRange | null => {
  const today = endOfDay(now);
  const back = (months: number) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() - months);
    d.setDate(d.getDate() + 1);
    return startOfDay(d);
  };
  switch (preset) {
    case 'all': return { start: null, end: null };
    case '30d': { const d = new Date(now); d.setDate(d.getDate() - 29); return { start: startOfDay(d), end: today }; }
    case '3m': return { start: back(3), end: today };
    case '6m': return { start: back(6), end: today };
    case '12m': return { start: back(12), end: today };
    case 'this-year': return { start: new Date(now.getFullYear(), 0, 1), end: today };
    case 'last-year': return { start: new Date(now.getFullYear() - 1, 0, 1), end: endOfDay(new Date(now.getFullYear() - 1, 11, 31)) };
    case 'custom':
      if (!from || !to) return null;
      return { start: startOfDay(fromIsoDate(from)), end: endOfDay(fromIsoDate(to)) };
  }
};

export const inPeriod = (iso: string | undefined, range: PeriodRange): boolean => {
  if (!range.start && !range.end) return true;
  if (!iso) return false;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return false;
  return (!range.start || t >= range.start.getTime()) && (!range.end || t <= range.end.getTime());
};

const fmtDay = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const periodLabel = (range: PeriodRange): string | null =>
  range.start && range.end ? `${fmtDay(range.start)} – ${fmtDay(range.end)}` : null;
