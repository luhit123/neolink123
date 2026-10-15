import { describe, expect, it } from 'vitest';
import { inPeriod, periodLabel, periodRange } from '../aiAnalysis/period';

const now = new Date(2026, 9, 15, 14, 30); // 15 Oct 2026, local time

describe('AI Analysis time period', () => {
  it('all time has no limits', () => {
    const r = periodRange('all', '', '', now)!;
    expect(inPeriod('2001-01-01T00:00:00Z', r)).toBe(true);
    expect(periodLabel(r)).toBeNull();
  });

  it('last 30 days includes today and the 29 days before', () => {
    const r = periodRange('30d', '', '', now)!;
    expect(r.start!.getDate()).toBe(16);
    expect(r.start!.getMonth()).toBe(8); // 16 Sep
    expect(inPeriod(new Date(2026, 8, 16, 0, 1).toISOString(), r)).toBe(true);
    expect(inPeriod(new Date(2026, 8, 15, 23, 59).toISOString(), r)).toBe(false);
    expect(inPeriod(new Date(2026, 9, 15, 23, 0).toISOString(), r)).toBe(true);
  });

  it('this year and last year', () => {
    expect(periodRange('this-year', '', '', now)!.start).toEqual(new Date(2026, 0, 1));
    const last = periodRange('last-year', '', '', now)!;
    expect(inPeriod(new Date(2025, 11, 31, 23, 0).toISOString(), last)).toBe(true);
    expect(inPeriod(new Date(2026, 0, 1, 0, 1).toISOString(), last)).toBe(false);
  });

  it('custom range covers whole days and waits for both dates', () => {
    expect(periodRange('custom', '2026-09-01', '', now)).toBeNull();
    const r = periodRange('custom', '2026-09-01', '2026-09-30', now)!;
    expect(inPeriod(new Date(2026, 8, 1, 0, 0).toISOString(), r)).toBe(true);
    expect(inPeriod(new Date(2026, 8, 30, 23, 59).toISOString(), r)).toBe(true);
    expect(inPeriod(new Date(2026, 9, 1, 0, 0).toISOString(), r)).toBe(false);
    expect(periodLabel(r)).toContain('2026');
  });

  it('cases without an admission date are left out of a limited period', () => {
    expect(inPeriod(undefined, periodRange('30d', '', '', now)!)).toBe(false);
  });
});
