import React, { useState, useEffect, useMemo } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import DateRangeFields from './common/DateRangeFields';

type Period = string;
export type DateFilterValue = {
  period: Period;
  startDate?: string;
  endDate?: string;
};

interface DateFilterProps {
  /** Uncontrolled: called whenever the filter changes */
  onFilterChange?: (filter: DateFilterValue) => void;
  /** Controlled: current filter value */
  value?: DateFilterValue;
  /** Controlled: called when filter changes */
  onChange?: (filter: DateFilterValue) => void;
}

const DateFilter: React.FC<DateFilterProps> = ({ onFilterChange, value, onChange }) => {
  const [period, setPeriod] = useState<Period>(value?.period ?? 'Today');
  const [startDate, setStartDate] = useState(value?.startDate ?? '');
  const [endDate, setEndDate] = useState(value?.endDate ?? '');

  // Sync the controlled value into local state. A "Custom" value without both
  // dates is the parent echoing back a half-finished range: keep what the user
  // has picked so far (resetting it here wiped the "From" date, so a custom
  // range could never be completed).
  useEffect(() => {
    if (!value) return;
    setPeriod(value.period);
    if (value.period !== 'Custom') {
      setStartDate('');
      setEndDate('');
    } else if (value.startDate && value.endDate) {
      setStartDate(value.startDate);
      setEndDate(value.endDate);
    }
  }, [value?.period, value?.startDate, value?.endDate]);

  const filterOptions = useMemo(() => {
    return [
      { value: 'Today', label: 'Today' },
      { value: 'This Week', label: 'This week' },
      { value: 'This Month', label: 'This month' },
      { value: 'All Time', label: 'All time' },
      { value: 'Custom', label: 'Custom' },
    ];
  }, []);

  const notify = (filter: DateFilterValue) => {
    onFilterChange?.(filter);
    onChange?.(filter);
  };

  useEffect(() => {
    if (period !== 'Custom') {
      notify({ period });
      setStartDate('');
      setEndDate('');
    } else {
      if (startDate && endDate) {
        notify({ period: 'Custom', startDate, endDate });
      } else {
        notify({ period: 'Custom', startDate: undefined, endDate: undefined });
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, startDate, endDate]);

  return (
    <div className="flex w-full flex-wrap items-start gap-2 sm:w-auto">
      <label className="flex h-11 items-center gap-2 rounded-lg border border-line-strong bg-white pl-3 pr-2 shadow-xs focus-within:border-primary-500 focus-within:ring-[3px] focus-within:ring-primary-500/15 sm:h-10">
        <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span className="sr-only">Period</span>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          style={{ colorScheme: 'light' }}
          className="h-full cursor-pointer appearance-none border-0 bg-transparent pr-5 text-sm font-semibold text-ink focus:outline-none focus:ring-0"
        >
          {filterOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none -ml-5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </label>

      {period === 'Custom' && (
        <DateRangeFields
          className="w-full sm:w-auto sm:min-w-[320px]"
          from={startDate}
          to={endDate}
          onChange={(from, to) => { setStartDate(from); setEndDate(to); }}
        />
      )}
    </div>
  );
};

export default DateFilter;