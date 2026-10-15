import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import DateFilter, { DateFilterValue } from '../DateFilter';

/** Controlled use, as on the dashboard: the parent stores whatever DateFilter reports. */
const Parent: React.FC<{ onReport: (v: DateFilterValue) => void }> = ({ onReport }) => {
  const [value, setValue] = useState<DateFilterValue>({ period: 'Today' });
  return <DateFilter value={value} onChange={(v) => { setValue(v); onReport(v); }} />;
};

describe('DateFilter custom range', () => {
  it('keeps the From date while the To date is picked (it used to be wiped)', () => {
    const onReport = vi.fn();
    render(<Parent onReport={onReport} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Custom' } });

    const from = screen.getByLabelText('From') as HTMLInputElement;
    fireEvent.change(from, { target: { value: '2026-09-01' } });
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-09-01');

    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-30' } });
    expect(onReport).toHaveBeenLastCalledWith({ period: 'Custom', startDate: '2026-09-01', endDate: '2026-09-30' });
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-09-01');
  });

  it('never lets To be before From', () => {
    const onReport = vi.fn();
    render(<Parent onReport={onReport} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Custom' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-09-10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-05' } });
    expect(onReport).toHaveBeenLastCalledWith({ period: 'Custom', startDate: '2026-09-05', endDate: '2026-09-05' });
  });

  it('clears the dates when a preset is chosen again', () => {
    const onReport = vi.fn();
    render(<Parent onReport={onReport} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Custom' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-09-01' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'This Month' } });
    expect(onReport).toHaveBeenLastCalledWith({ period: 'This Month' });
    expect(screen.queryByLabelText('From')).toBeNull();
  });
});
