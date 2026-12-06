import React, { useState, useEffect } from 'react';

export interface ShiftFilterConfigs {
    enabled: boolean;
    startTime: string; // "HH:mm" format
    endTime: string; // "HH:mm" format
}

interface ShiftFilterProps {
    onFilterChange: (config: ShiftFilterConfigs) => void;
}

const ShiftFilter: React.FC<ShiftFilterProps> = ({ onFilterChange }) => {
    const [enabled, setEnabled] = useState(() => {
        try {
            const stored = localStorage.getItem('shiftFilterEnabled');
            return stored ? JSON.parse(stored) : false;
        } catch {
            return false;
        }
    });
    const [startTime, setStartTime] = useState(() => localStorage.getItem('shiftFilterStartTime') || '08:00');
    const [endTime, setEndTime] = useState(() => localStorage.getItem('shiftFilterEndTime') || '20:00');

    useEffect(() => {
        localStorage.setItem('shiftFilterEnabled', JSON.stringify(enabled));
        localStorage.setItem('shiftFilterStartTime', startTime);
        localStorage.setItem('shiftFilterEndTime', endTime);
        onFilterChange({ enabled, startTime, endTime });
    }, [enabled, startTime, endTime, onFilterChange]);

    const timeInput =
        'h-11 w-full min-w-0 rounded-lg border border-line-strong bg-white px-3 text-base tabular-nums text-ink shadow-xs outline-none focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/15 sm:text-sm';

    return (
        <div className="space-y-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line bg-white px-3 py-2">
                <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-5 w-5 cursor-pointer rounded border-line-strong accent-[var(--color-primary-600)]"
                />
                <span className="text-sm text-ink">Only patients admitted during a shift</span>
            </label>

            {enabled && (
                <div className="flex items-center gap-2">
                    <label className="min-w-0 flex-1">
                        <span className="sr-only">Shift start</span>
                        <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={timeInput} />
                    </label>
                    <span className="text-sm text-ink-subtle" aria-hidden="true">to</span>
                    <label className="min-w-0 flex-1">
                        <span className="sr-only">Shift end</span>
                        <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={timeInput} />
                    </label>
                </div>
            )}
        </div>
    );
};

export default ShiftFilter;
