import React, { useState, useEffect, useMemo } from 'react';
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
      { value: 'This Week', label: 'Week' },
      { value: 'This Month', label: 'Month' },
      { value: 'All Time', label: 'All' },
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
      <label className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 sm:px-3 py-1 shadow-sm">
        <span className="text-slate-600 text-xs sm:text-sm" aria-hidden>📅</span>
        <span className="sr-only">Period</span>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          style={{ colorScheme: 'light' }}
          className="min-h-[36px] cursor-pointer border-0 bg-transparent pr-1 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-0"
        >
          {filterOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500" aria-hidden>▾</span>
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