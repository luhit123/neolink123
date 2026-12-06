import React, { useMemo, useState } from 'react';
import { Patient, Unit, BedCapacity, ObservationPatient, ObservationOutcome } from '../types';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, ComposedChart, Bar, Scatter, Cell, ReferenceArea } from 'recharts';
import { getCanonicalAdmissionType, getCanonicalOutcome } from '../utils/analytics';
import { AlertTriangle, BedDouble, ChevronDown, TrendingUp } from 'lucide-react';
import DateRangeFields from './common/DateRangeFields';
import { Badge, Card, SegmentedControl, cn } from './ui';
import type { Tone } from './ui';

interface BedOccupancyProps {
    patients: Patient[];
    bedCapacity?: BedCapacity;
    availableUnits?: Unit[];
    observationPatients?: ObservationPatient[];
    nicuView?: 'All' | 'Inborn' | 'Outborn';
}

type TimeRange = '24hours' | '7days' | '30days' | '3months' | 'current' | 'custom';

interface OverflowEvent {
    date: Date;
    unit: string;
    overflow: number;
    totalPatients: number;
    capacity: number;
    isOngoing?: boolean;
}

const BedOccupancy: React.FC<BedOccupancyProps> = ({ patients, bedCapacity, availableUnits, observationPatients = [], nicuView: propNicuView = 'All' }) => {
    // NICU filtering is controlled by parent-level universal filter.
    const nicuView = propNicuView;

    const [timeRange, setTimeRange] = useState<TimeRange>('current');
    const [expandedUnits, setExpandedUnits] = useState<Set<string>>(new Set());
    const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
    const [customStartDate, setCustomStartDate] = useState<string>(() => {
        const date = new Date();
        date.setDate(date.getDate() - 7);
        return date.toISOString().split('T')[0];
    });
    const [customEndDate, setCustomEndDate] = useState<string>(() => {
        return new Date().toISOString().split('T')[0];
    });

    // Bed capacities
    const TOTAL_NICU_INBORN_BEDS = bedCapacity?.NICU_INBORN || (bedCapacity?.NICU ? Math.floor(bedCapacity.NICU / 2) : 10);
    const TOTAL_NICU_OUTBORN_BEDS = bedCapacity?.NICU_OUTBORN || (bedCapacity?.NICU ? Math.ceil(bedCapacity.NICU / 2) : 10);
    const TOTAL_PICU_BEDS = bedCapacity?.PICU || 10;
    const TOTAL_SNCU_BEDS = bedCapacity?.SNCU || 15;

    // Current active patients
    const activePatients = useMemo(
        () => patients.filter(p => getCanonicalOutcome(p) === 'In Progress'),
        [patients]
    );
    const activeObservationPatients = useMemo(() =>
        observationPatients.filter(p => p.outcome === ObservationOutcome.InObservation),
        [observationPatients]
    );

    // Split by unit and type
    const nicuInbornPatients = activePatients.filter(p => {
        if (p.unit !== Unit.NICU) return false;
        return getCanonicalAdmissionType(p) === 'Inborn';
    });
    const nicuInbornObs = activeObservationPatients.filter(p => {
        if (p.unit !== Unit.NICU) return false;
        const normalized = String(p.admissionType || '').trim().toLowerCase();
        return normalized.includes('inborn');
    });

    const nicuOutbornPatients = activePatients.filter(p => {
        if (p.unit !== Unit.NICU) return false;
        return getCanonicalAdmissionType(p) === 'Outborn';
    });
    const nicuOutbornObs = activeObservationPatients.filter(p => {
        if (p.unit !== Unit.NICU) return false;
        const normalized = String(p.admissionType || '').trim().toLowerCase();
        return normalized.includes('outborn');
    });

    const picuPatients = activePatients.filter(p => p.unit === Unit.PICU);
    const picuObs = activeObservationPatients.filter(p => p.unit === Unit.PICU);

    const sncuPatients = activePatients.filter(p => p.unit === Unit.SNCU);
    const sncuObs = activeObservationPatients.filter(p => p.unit === Unit.SNCU);

    // Calculate current stats
    const unitStats = useMemo(() => {
        const stats = [];

        if (!availableUnits || availableUnits.includes(Unit.NICU)) {
            if (nicuView !== 'Outborn') {
                const total = nicuInbornPatients.length + nicuInbornObs.length;
                stats.push({
                    id: 'nicu-inborn',
                    name: 'NICU Inborn',
                    shortName: 'Inborn',
                    occupied: total,
                    capacity: TOTAL_NICU_INBORN_BEDS,
                    overflow: Math.max(0, total - TOTAL_NICU_INBORN_BEDS),
                    occupancyRate: TOTAL_NICU_INBORN_BEDS > 0 ? Math.round((total / TOTAL_NICU_INBORN_BEDS) * 100) : 0,
                    available: Math.max(0, TOTAL_NICU_INBORN_BEDS - total),
                    observation: nicuInbornObs.length,
                    admitted: nicuInbornPatients.length,
                    color: '#10b981',
                    dot: 'bg-emerald-500',
                    lightBg: 'bg-emerald-50',
                    borderColor: 'border-emerald-200'
                });
            }
            if (nicuView !== 'Inborn') {
                const total = nicuOutbornPatients.length + nicuOutbornObs.length;
                stats.push({
                    id: 'nicu-outborn',
                    name: 'NICU Outborn',
                    shortName: 'Outborn',
                    occupied: total,
                    capacity: TOTAL_NICU_OUTBORN_BEDS,
                    overflow: Math.max(0, total - TOTAL_NICU_OUTBORN_BEDS),
                    occupancyRate: TOTAL_NICU_OUTBORN_BEDS > 0 ? Math.round((total / TOTAL_NICU_OUTBORN_BEDS) * 100) : 0,
                    available: Math.max(0, TOTAL_NICU_OUTBORN_BEDS - total),
                    observation: nicuOutbornObs.length,
                    admitted: nicuOutbornPatients.length,
                    color: '#f59e0b',
                    dot: 'bg-amber-500',
                    lightBg: 'bg-amber-50',
                    borderColor: 'border-amber-200'
                });
            }
        }

        if (!availableUnits || availableUnits.includes(Unit.PICU)) {
            const total = picuPatients.length + picuObs.length;
            stats.push({
                id: 'picu',
                name: 'PICU',
                shortName: 'PICU',
                occupied: total,
                capacity: TOTAL_PICU_BEDS,
                overflow: Math.max(0, total - TOTAL_PICU_BEDS),
                occupancyRate: TOTAL_PICU_BEDS > 0 ? Math.round((total / TOTAL_PICU_BEDS) * 100) : 0,
                available: Math.max(0, TOTAL_PICU_BEDS - total),
                observation: picuObs.length,
                admitted: picuPatients.length,
                color: '#8b5cf6',
                dot: 'bg-violet-500',
                lightBg: 'bg-violet-50',
                borderColor: 'border-violet-200'
            });
        }

        if (!availableUnits || availableUnits.includes(Unit.SNCU)) {
            const total = sncuPatients.length + sncuObs.length;
            stats.push({
                id: 'sncu',
                name: 'SNCU',
                shortName: 'SNCU',
                occupied: total,
                capacity: TOTAL_SNCU_BEDS,
                overflow: Math.max(0, total - TOTAL_SNCU_BEDS),
                occupancyRate: TOTAL_SNCU_BEDS > 0 ? Math.round((total / TOTAL_SNCU_BEDS) * 100) : 0,
                available: Math.max(0, TOTAL_SNCU_BEDS - total),
                observation: sncuObs.length,
                admitted: sncuPatients.length,
                color: '#0ea5e9',
                dot: 'bg-sky-500',
                lightBg: 'bg-sky-50',
                borderColor: 'border-sky-200'
            });
        }

        return stats;
    }, [nicuInbornPatients, nicuInbornObs, nicuOutbornPatients, nicuOutbornObs, picuPatients, picuObs, sncuPatients, sncuObs,
        TOTAL_NICU_INBORN_BEDS, TOTAL_NICU_OUTBORN_BEDS, TOTAL_PICU_BEDS, TOTAL_SNCU_BEDS, availableUnits, nicuView]);

    // Check for any current overflow
    const hasCurrentOverflow = unitStats.some(s => s.overflow > 0);
    const totalOverflow = unitStats.reduce((sum, s) => sum + s.overflow, 0);

    // Helper to check if a patient is Inborn
    const isInborn = (p: Patient) => {
        if (p.unit !== Unit.NICU) return false;
        return getCanonicalAdmissionType(p) === 'Inborn';
    };

    // Helper to check if a patient is Outborn
    const isOutborn = (p: Patient) => {
        if (p.unit !== Unit.NICU) return false;
        return getCanonicalAdmissionType(p) === 'Outborn';
    };

    // Historical data with overflow detection
    const historicalData = useMemo(() => {
        if (timeRange === 'current') return [];

        const now = new Date();
        const dataPoints = [];
        let startDate: Date;
        let endDate = now;
        let stepHours = 24;

        if (timeRange === 'custom') {
            startDate = new Date(customStartDate);
            startDate.setHours(0, 0, 0, 0);
            endDate = new Date(customEndDate);
            endDate.setHours(23, 59, 59, 999);
            const daysDiff = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
            // Determine step based on range
            if (daysDiff <= 1) stepHours = 2;
            else if (daysDiff <= 7) stepHours = 8;
            else if (daysDiff <= 30) stepHours = 24;
            else stepHours = 48;
        } else {
            let days = 0;
            switch (timeRange) {
                case '24hours':
                    days = 1;
                    stepHours = 2;
                    break;
                case '7days':
                    days = 7;
                    stepHours = 8; // Every 8 hours for better accuracy
                    break;
                case '30days':
                    days = 30;
                    stepHours = 24;
                    break;
                case '3months':
                    days = 90;
                    stepHours = 48;
                    break;
            }
            startDate = new Date(now.getTime() - (days * 24 * 60 * 60 * 1000));
        }

        const totalSteps = Math.ceil((endDate.getTime() - startDate.getTime()) / (stepHours * 60 * 60 * 1000));

        for (let i = 0; i <= totalSteps; i++) {
            const date = new Date(startDate.getTime() + (i * stepHours * 60 * 60 * 1000));
            if (date > now) break; // Don't go past current time

            const patientsOnDate = patients.filter(p => {
                const admissionDate = new Date(p.admissionDateTime || p.admissionDate);
                if (isNaN(admissionDate.getTime())) return false;

                let outcomeDate: Date | null = null;
                if (getCanonicalOutcome(p) !== 'In Progress') {
                    if (p.releaseDate) outcomeDate = new Date(p.releaseDate);
                    else if (p.finalDischargeDate) outcomeDate = new Date(p.finalDischargeDate);
                    else if (p.stepDownDate) outcomeDate = new Date(p.stepDownDate);
                }

                // Patient was present at this time
                return admissionDate <= date && (!outcomeDate || outcomeDate > date);
            });

            // NICU Inborn/Outborn - use helper functions
            const nicuInborn = patientsOnDate.filter(isInborn).length;
            const nicuOutborn = patientsOnDate.filter(isOutborn).length;
            const picu = patientsOnDate.filter(p => p.unit === Unit.PICU).length;
            const sncu = patientsOnDate.filter(p => p.unit === Unit.SNCU).length;

            const dateLabel = timeRange === '24hours' || (timeRange === 'custom' && stepHours <= 8)
                ? date.toLocaleTimeString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit' });

            dataPoints.push({
                date: dateLabel,
                fullDate: date,
                'NICU Inborn': nicuInborn,
                'NICU Outborn': nicuOutborn,
                'PICU': picu,
                'SNCU': sncu,
                'Inborn Capacity': TOTAL_NICU_INBORN_BEDS,
                'Outborn Capacity': TOTAL_NICU_OUTBORN_BEDS,
                'PICU Capacity': TOTAL_PICU_BEDS,
                'SNCU Capacity': TOTAL_SNCU_BEDS,
                'Inborn Overflow': Math.max(0, nicuInborn - TOTAL_NICU_INBORN_BEDS),
                'Outborn Overflow': Math.max(0, nicuOutborn - TOTAL_NICU_OUTBORN_BEDS),
                'PICU Overflow': Math.max(0, picu - TOTAL_PICU_BEDS),
                'SNCU Overflow': Math.max(0, sncu - TOTAL_SNCU_BEDS),
            });
        }

        return dataPoints;
    }, [patients, timeRange, customStartDate, customEndDate, TOTAL_NICU_INBORN_BEDS, TOTAL_NICU_OUTBORN_BEDS, TOTAL_PICU_BEDS, TOTAL_SNCU_BEDS]);

    // Detect ALL overflow occurrences from historical data
    const overflowEvents = useMemo(() => {
        const events: OverflowEvent[] = [];
        const seenDates: Set<string> = new Set();

        historicalData.forEach((point, index) => {
            const checks = [
                { unit: 'NICU Inborn', overflow: point['Inborn Overflow'], total: point['NICU Inborn'], capacity: TOTAL_NICU_INBORN_BEDS },
                { unit: 'NICU Outborn', overflow: point['Outborn Overflow'], total: point['NICU Outborn'], capacity: TOTAL_NICU_OUTBORN_BEDS },
                { unit: 'PICU', overflow: point['PICU Overflow'], total: point['PICU'], capacity: TOTAL_PICU_BEDS },
                { unit: 'SNCU', overflow: point['SNCU Overflow'], total: point['SNCU'], capacity: TOTAL_SNCU_BEDS },
            ];

            checks.forEach(({ unit, overflow, total, capacity }) => {
                if (overflow > 0) {
                    // Create unique key for this date+unit combo (per day)
                    const dateKey = `${point.fullDate.toDateString()}-${unit}`;

                    // Track max overflow per day per unit
                    if (!seenDates.has(dateKey)) {
                        seenDates.add(dateKey);

                        // Check if this is the last data point (ongoing overflow)
                        const isOngoing = index === historicalData.length - 1;

                        events.push({
                            date: point.fullDate,
                            unit,
                            overflow,
                            totalPatients: total,
                            capacity,
                            isOngoing
                        });
                    } else {
                        // Update if this has higher overflow
                        const existingIdx = events.findIndex(e =>
                            e.date.toDateString() === point.fullDate.toDateString() && e.unit === unit
                        );
                        if (existingIdx >= 0 && events[existingIdx].overflow < overflow) {
                            events[existingIdx].overflow = overflow;
                            events[existingIdx].totalPatients = total;
                        }
                    }
                }
            });
        });

        // Sort by date descending (most recent first)
        return events.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 20);
    }, [historicalData, TOTAL_NICU_INBORN_BEDS, TOTAL_NICU_OUTBORN_BEDS, TOTAL_PICU_BEDS, TOTAL_SNCU_BEDS]);

    // Get status color based on occupancy
    const getStatusColor = (rate: number) => {
        if (rate > 100) return { bar: 'bg-critical-600', tone: 'critical' as Tone, status: 'Over capacity' };
        if (rate >= 90) return { bar: 'bg-critical-500', tone: 'critical' as Tone, status: 'Nearly full' };
        if (rate >= 75) return { bar: 'bg-warning-500', tone: 'warning' as Tone, status: 'Busy' };
        return { bar: 'bg-primary-600', tone: 'success' as Tone, status: 'Beds free' };
    };

    const formatDateTime = (date: Date) => {
        return date.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const TIME_RANGES: Array<{ value: TimeRange; label: string }> = [
        { value: 'current', label: 'Now' },
        { value: '24hours', label: '24h' },
        { value: '7days', label: '7 days' },
        { value: '30days', label: '30 days' },
        { value: '3months', label: '3 months' },
        { value: 'custom', label: 'Custom' },
    ];

    return (
        <section className="space-y-4" aria-labelledby="beds-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <h2 id="beds-heading" className="text-base font-semibold text-ink">Beds</h2>
                    <p className={cn('text-sm', hasCurrentOverflow ? 'font-medium text-critical-700' : 'text-ink-muted')}>
                        {hasCurrentOverflow
                            ? `${totalOverflow} patient${totalOverflow > 1 ? 's' : ''} over bed capacity`
                            : 'All units within capacity'}
                    </p>
                </div>
                <SegmentedControl
                    ariaLabel="Bed occupancy period"
                    size="sm"
                    value={timeRange}
                    onChange={(value) => {
                        setTimeRange(value);
                        setShowCustomDatePicker(value === 'custom');
                    }}
                    options={TIME_RANGES}
                />
            </div>

            {showCustomDatePicker && timeRange === 'custom' && (
                <Card>
                    <DateRangeFields
                        from={customStartDate}
                        to={customEndDate}
                        onChange={(from, to) => { setCustomStartDate(from); setCustomEndDate(to); }}
                    />
                </Card>
            )}

            {timeRange === 'current' && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {unitStats.map((unit) => {
                        const status = getStatusColor(unit.occupancyRate);
                        const isOverflow = unit.overflow > 0;
                        const isExpanded = expandedUnits.has(unit.id);

                        let unitPatients: any[] = [];
                        if (unit.id === 'nicu-inborn') {
                            unitPatients = [...nicuInbornPatients, ...nicuInbornObs.map(p => ({ ...p, name: p.babyName, isObservation: true }))];
                        } else if (unit.id === 'nicu-outborn') {
                            unitPatients = [...nicuOutbornPatients, ...nicuOutbornObs.map(p => ({ ...p, name: p.babyName, isObservation: true }))];
                        } else if (unit.id === 'picu') {
                            unitPatients = [...picuPatients, ...picuObs.map(p => ({ ...p, name: p.babyName, isObservation: true }))];
                        } else if (unit.id === 'sncu') {
                            unitPatients = [...sncuPatients, ...sncuObs.map(p => ({ ...p, name: p.babyName, isObservation: true }))];
                        }

                        const beds = Array.from({ length: Math.max(unit.capacity, unitPatients.length) }, (_, i) => ({
                            id: i + 1,
                            patient: unitPatients[i],
                            isOverflow: i >= unit.capacity
                        }));
                        const filled = unit.occupied + unit.observation;
                        const pct = unit.capacity ? Math.min(100, Math.round((filled / unit.capacity) * 100)) : 0;
                        const toggle = () => {
                            const next = new Set(expandedUnits);
                            if (isExpanded) next.delete(unit.id); else next.add(unit.id);
                            setExpandedUnits(next);
                        };

                        return (
                            <Card key={unit.id} padding="none" className={cn('overflow-hidden', isOverflow && 'border-critical-300')}>
                                <div className="p-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                                                <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', unit.dot)} />
                                                <span className="truncate">{unit.name}</span>
                                            </h3>
                                            <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                                                {filled}<span className="text-base font-normal text-ink-subtle"> / {unit.capacity} beds</span>
                                            </p>
                                        </div>
                                        <Badge tone={status.tone} dot>
                                            {isOverflow ? `+${unit.overflow} over` : status.status}
                                        </Badge>
                                    </div>

                                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${unit.name} occupancy`}>
                                        <div className={cn('h-full rounded-full transition-[width]', status.bar)} style={{ width: `${pct}%` }} />
                                    </div>
                                    <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                                        <div className="flex gap-1"><dt>Admitted</dt><dd className="font-semibold tabular-nums text-ink">{unit.occupied}</dd></div>
                                        <div className="flex gap-1"><dt>Observation</dt><dd className="font-semibold tabular-nums text-ink">{unit.observation}</dd></div>
                                        <div className="flex gap-1"><dt>Free</dt><dd className="font-semibold tabular-nums text-ink">{unit.available}</dd></div>
                                    </dl>

                                    <div className="mt-4 grid grid-cols-8 gap-1.5 sm:grid-cols-10" aria-label={`${unit.name} bed map`}>
                                        {beds.map((bed) => (
                                            <div
                                                key={bed.id}
                                                title={bed.patient ? `${bed.patient.name || ''}${bed.patient.isObservation ? ' (observation)' : ''}${bed.isOverflow ? ' (over capacity)' : ''}` : `Bed ${bed.id}: free`}
                                                className={cn(
                                                    'flex aspect-square items-center justify-center rounded-md text-[11px] font-semibold tabular-nums',
                                                    bed.isOverflow
                                                        ? 'bg-critical-600 text-white'
                                                        : bed.patient
                                                            ? (bed.patient.isObservation ? 'bg-warning-400 text-warning-950' : 'bg-primary-600 text-white')
                                                            : 'border border-line bg-white text-ink-subtle',
                                                )}
                                            >
                                                {bed.isOverflow ? '!' : bed.id}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                                        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-primary-600" />Admitted</span>
                                        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-warning-400" />Observation</span>
                                        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-line-strong bg-white" />Free</span>
                                        {isOverflow && <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-critical-600" />Over capacity</span>}
                                    </div>
                                </div>

                                {unitPatients.length > 0 && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={toggle}
                                            aria-expanded={isExpanded}
                                            className="flex h-11 w-full items-center justify-between border-t border-line px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
                                        >
                                            {isExpanded ? 'Hide patients' : `Show ${unitPatients.length} patient${unitPatients.length === 1 ? '' : 's'}`}
                                            <ChevronDown className={cn('h-4 w-4 transition-transform', isExpanded && 'rotate-180')} />
                                        </button>
                                        {isExpanded && (
                                            <ul className="max-h-60 divide-y divide-line overflow-y-auto border-t border-line">
                                                {unitPatients.map((p, idx) => (
                                                    <li key={p.id || idx} className="flex items-center justify-between gap-3 px-4 py-2.5">
                                                        <span className="flex min-w-0 items-center gap-2.5">
                                                            <span className={cn(
                                                                'flex h-6 w-6 shrink-0 items-center justify-center rounded text-[11px] font-semibold tabular-nums',
                                                                idx >= unit.capacity ? 'bg-critical-600 text-white' : p.isObservation ? 'bg-warning-400 text-warning-950' : 'bg-primary-600 text-white',
                                                            )}>{idx + 1}</span>
                                                            <span className="truncate text-sm font-medium text-ink">{p.name || p.babyName}</span>
                                                            {p.isObservation && <Badge tone="warning">Observation</Badge>}
                                                            {idx >= unit.capacity && <Badge tone="critical">Over capacity</Badge>}
                                                        </span>
                                                        <span className="shrink-0 text-xs text-ink-subtle">
                                                            {new Date(p.admissionDateTime || p.admissionDate || p.createdAt).toLocaleDateString()}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </>
                                )}
                            </Card>
                        );
                    })}
                </div>
            )}

            {/* Historical Trend View */}
            {timeRange !== 'current' && historicalData.length > 0 && (
                <div className="space-y-4">
                    <Card padding="lg">
                        <div>
                            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                                        <TrendingUp className="h-5 w-5 text-primary-700" aria-hidden="true" />
                                        Occupancy over time
                                    </h3>
                                    <p className="mt-0.5 text-sm text-ink-muted">Dashed lines show each unit's bed capacity. Red bars mark days over capacity.</p>
                                </div>
                                {overflowEvents.length > 0 && (
                                    <Badge tone="critical" size="md" dot>{overflowEvents.length} day{overflowEvents.length === 1 ? '' : 's'} over capacity</Badge>
                                )}
                            </div>

                            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-muted">
                                {(nicuView !== 'Outborn') && (
                                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />NICU Inborn · {TOTAL_NICU_INBORN_BEDS} beds</span>
                                )}
                                {(nicuView !== 'Inborn') && (
                                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />NICU Outborn · {TOTAL_NICU_OUTBORN_BEDS} beds</span>
                                )}
                                {(!availableUnits || availableUnits.includes(Unit.PICU)) && (
                                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-violet-500" />PICU · {TOTAL_PICU_BEDS} beds</span>
                                )}
                                {(!availableUnits || availableUnits.includes(Unit.SNCU)) && (
                                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sky-500" />SNCU · {TOTAL_SNCU_BEDS} beds</span>
                                )}
                                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-critical-600" />Over capacity</span>
                            </div>

                            <div className="h-[350px] md:h-[450px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <ComposedChart data={historicalData} margin={{ top: 20, right: 30, left: 0, bottom: 60 }}>
                                        <defs>
                                            {/* Normal Gradients */}
                                            <linearGradient id="inbornGradNew" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#10b981" stopOpacity={0.9}/>
                                                <stop offset="100%" stopColor="#10b981" stopOpacity={0.2}/>
                                            </linearGradient>
                                            <linearGradient id="outbornGradNew" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.9}/>
                                                <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.2}/>
                                            </linearGradient>
                                            <linearGradient id="picuGradNew" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.9}/>
                                                <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.2}/>
                                            </linearGradient>
                                            <linearGradient id="sncuGradNew" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#0ea5e9" stopOpacity={0.9}/>
                                                <stop offset="100%" stopColor="#0ea5e9" stopOpacity={0.2}/>
                                            </linearGradient>
                                            {/* Overflow Gradient - Dramatic Red */}
                                            <linearGradient id="overflowGrad" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#ef4444" stopOpacity={1}/>
                                                <stop offset="50%" stopColor="#dc2626" stopOpacity={0.8}/>
                                                <stop offset="100%" stopColor="#b91c1c" stopOpacity={0.6}/>
                                            </linearGradient>
                                            {/* Glow Effect */}
                                            <filter id="glow">
                                                <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
                                                <feMerge>
                                                    <feMergeNode in="coloredBlur"/>
                                                    <feMergeNode in="SourceGraphic"/>
                                                </feMerge>
                                            </filter>
                                        </defs>

                                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                                        <XAxis
                                            dataKey="date"
                                            stroke="#94a3b8"
                                            tick={{ fontSize: 10, fill: '#64748b' }}
                                            angle={-45}
                                            textAnchor="end"
                                            height={70}
                                            axisLine={{ stroke: '#cbd5e1' }}
                                        />
                                        <YAxis
                                            stroke="#94a3b8"
                                            tick={{ fontSize: 11, fill: '#64748b' }}
                                            axisLine={{ stroke: '#cbd5e1' }}
                                            domain={[0, 'auto']}
                                        />
                                        <Tooltip
                                            content={({ active, payload, label }) => {
                                                if (active && payload && payload.length) {
                                                    const hasOverflow = payload.some((p: any) =>
                                                        p.name?.includes('Overflow') && p.value > 0
                                                    );
                                                    return (
                                                        <div className={`rounded-lg border bg-white p-3 shadow-lg ${hasOverflow ? 'border-critical-300' : 'border-line'}`}>
                                                            <p className="mb-2 text-sm font-semibold text-ink">{label}</p>
                                                            <div className="space-y-1">
                                                                {payload.filter((p: any) => !p.name?.includes('Capacity') && !p.name?.includes('Overflow')).map((entry: any, idx: number) => (
                                                                    <div key={idx} className="flex items-center justify-between gap-4">
                                                                        <span className="flex items-center gap-2">
                                                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }}></span>
                                                                            <span className="text-xs text-ink-muted">{entry.name}</span>
                                                                        </span>
                                                                        <span className="text-xs font-semibold tabular-nums text-ink">{entry.value}</span>
                                                                    </div>
                                                                ))}
                                                                {payload.filter((p: any) => p.name?.includes('Overflow') && p.value > 0).map((entry: any, idx: number) => (
                                                                    <div key={`of-${idx}`} className="mt-1 flex items-center justify-between gap-4 border-t border-critical-100 pt-1">
                                                                        <span className="flex items-center gap-2">
                                                                            <span className="h-2 w-2 rounded-full bg-critical-600"></span>
                                                                            <span className="text-xs font-semibold text-critical-700">{entry.name}</span>
                                                                        </span>
                                                                        <span className="text-sm font-semibold tabular-nums text-critical-700">+{entry.value}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            {hasOverflow && (
                                                                <p className="mt-2 flex items-center gap-1 border-t border-critical-100 pt-2 text-xs font-semibold text-critical-700">
                                                                    <AlertTriangle className="h-3.5 w-3.5" /> Over capacity
                                                                </p>
                                                            )}
                                                        </div>
                                                    );
                                                }
                                                return null;
                                            }}
                                        />

                                        {/* Capacity Reference Lines with Labels */}
                                        {(nicuView !== 'Outborn') && (
                                            <ReferenceLine
                                                y={TOTAL_NICU_INBORN_BEDS}
                                                stroke="#10b981"
                                                strokeDasharray="8 4"
                                                strokeWidth={2}
                                                label={{
                                                    value: `Inborn Max: ${TOTAL_NICU_INBORN_BEDS}`,
                                                    fill: '#10b981',
                                                    fontSize: 10,
                                                    fontWeight: 'bold',
                                                    position: 'right'
                                                }}
                                            />
                                        )}
                                        {(nicuView !== 'Inborn') && (
                                            <ReferenceLine
                                                y={TOTAL_NICU_OUTBORN_BEDS}
                                                stroke="#f59e0b"
                                                strokeDasharray="8 4"
                                                strokeWidth={2}
                                                label={{
                                                    value: `Outborn Max: ${TOTAL_NICU_OUTBORN_BEDS}`,
                                                    fill: '#f59e0b',
                                                    fontSize: 10,
                                                    fontWeight: 'bold',
                                                    position: 'right'
                                                }}
                                            />
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.PICU)) && (
                                            <ReferenceLine
                                                y={TOTAL_PICU_BEDS}
                                                stroke="#8b5cf6"
                                                strokeDasharray="8 4"
                                                strokeWidth={2}
                                            />
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.SNCU)) && (
                                            <ReferenceLine
                                                y={TOTAL_SNCU_BEDS}
                                                stroke="#0ea5e9"
                                                strokeDasharray="8 4"
                                                strokeWidth={2}
                                            />
                                        )}

                                        {/* Main Occupancy Areas */}
                                        {(nicuView !== 'Outborn') && (
                                            <Area
                                                type="monotone"
                                                dataKey="NICU Inborn"
                                                stroke="#10b981"
                                                strokeWidth={3}
                                                fill="url(#inbornGradNew)"
                                                dot={false}
                                                activeDot={{ r: 6, fill: '#10b981', stroke: '#fff', strokeWidth: 2 }}
                                            />
                                        )}
                                        {(nicuView !== 'Inborn') && (
                                            <Area
                                                type="monotone"
                                                dataKey="NICU Outborn"
                                                stroke="#f59e0b"
                                                strokeWidth={3}
                                                fill="url(#outbornGradNew)"
                                                dot={false}
                                                activeDot={{ r: 6, fill: '#f59e0b', stroke: '#fff', strokeWidth: 2 }}
                                            />
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.PICU)) && (
                                            <Area
                                                type="monotone"
                                                dataKey="PICU"
                                                stroke="#8b5cf6"
                                                strokeWidth={3}
                                                fill="url(#picuGradNew)"
                                                dot={false}
                                                activeDot={{ r: 6, fill: '#8b5cf6', stroke: '#fff', strokeWidth: 2 }}
                                            />
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.SNCU)) && (
                                            <Area
                                                type="monotone"
                                                dataKey="SNCU"
                                                stroke="#0ea5e9"
                                                strokeWidth={3}
                                                fill="url(#sncuGradNew)"
                                                dot={false}
                                                activeDot={{ r: 6, fill: '#0ea5e9', stroke: '#fff', strokeWidth: 2 }}
                                            />
                                        )}

                                        {/* OVERFLOW BARS - Stacked on top, dramatic red */}
                                        {(nicuView !== 'Outborn') && (
                                            <Bar
                                                dataKey="Inborn Overflow"
                                                fill="url(#overflowGrad)"
                                                radius={[4, 4, 0, 0]}
                                                name="Inborn Overflow"
                                            >
                                                {historicalData.map((entry, index) => (
                                                    <Cell
                                                        key={`cell-inborn-${index}`}
                                                        fill={entry['Inborn Overflow'] > 0 ? '#ef4444' : 'transparent'}
                                                        filter={entry['Inborn Overflow'] > 0 ? 'url(#glow)' : undefined}
                                                    />
                                                ))}
                                            </Bar>
                                        )}
                                        {(nicuView !== 'Inborn') && (
                                            <Bar
                                                dataKey="Outborn Overflow"
                                                fill="url(#overflowGrad)"
                                                radius={[4, 4, 0, 0]}
                                                name="Outborn Overflow"
                                            >
                                                {historicalData.map((entry, index) => (
                                                    <Cell
                                                        key={`cell-outborn-${index}`}
                                                        fill={entry['Outborn Overflow'] > 0 ? '#f97316' : 'transparent'}
                                                        filter={entry['Outborn Overflow'] > 0 ? 'url(#glow)' : undefined}
                                                    />
                                                ))}
                                            </Bar>
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.PICU)) && (
                                            <Bar
                                                dataKey="PICU Overflow"
                                                fill="url(#overflowGrad)"
                                                radius={[4, 4, 0, 0]}
                                                name="PICU Overflow"
                                            >
                                                {historicalData.map((entry, index) => (
                                                    <Cell
                                                        key={`cell-picu-${index}`}
                                                        fill={entry['PICU Overflow'] > 0 ? '#a855f7' : 'transparent'}
                                                        filter={entry['PICU Overflow'] > 0 ? 'url(#glow)' : undefined}
                                                    />
                                                ))}
                                            </Bar>
                                        )}
                                        {(!availableUnits || availableUnits.includes(Unit.SNCU)) && (
                                            <Bar
                                                dataKey="SNCU Overflow"
                                                fill="url(#overflowGrad)"
                                                radius={[4, 4, 0, 0]}
                                                name="SNCU Overflow"
                                            >
                                                {historicalData.map((entry, index) => (
                                                    <Cell
                                                        key={`cell-sncu-${index}`}
                                                        fill={entry['SNCU Overflow'] > 0 ? '#06b6d4' : 'transparent'}
                                                        filter={entry['SNCU Overflow'] > 0 ? 'url(#glow)' : undefined}
                                                    />
                                                ))}
                                            </Bar>
                                        )}
                                    </ComposedChart>
                                </ResponsiveContainer>
                            </div>

                            {/* Overflow Summary Cards */}
                            {overflowEvents.length > 0 && (
                                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                                    {['NICU Inborn', 'NICU Outborn', 'PICU', 'SNCU'].map((unit) => {
                                        const unitEvents = overflowEvents.filter(e => e.unit === unit);
                                        const maxOverflow = unitEvents.length > 0 ? Math.max(...unitEvents.map(e => e.overflow)) : 0;
                                        const totalDays = unitEvents.length;

                                        if (totalDays === 0) return null;

                                        return (
                                            <div key={unit} className="rounded-lg border border-critical-200 bg-critical-50 p-3">
                                                <p className="text-xs font-semibold text-critical-800">{unit}</p>
                                                <div className="mt-1 flex items-end justify-between">
                                                    <div>
                                                        <p className="text-2xl font-semibold tabular-nums text-ink">{totalDays}</p>
                                                        <p className="text-xs text-ink-muted">days over</p>
                                                    </div>
                                                    <div className="text-right">
                                                        <p className="text-lg font-semibold tabular-nums text-critical-700">+{maxOverflow}</p>
                                                        <p className="text-xs text-ink-muted">most over</p>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    }).filter(Boolean)}
                                </div>
                            )}
                        </div>
                    </Card>

                    {/* Overflow Events Timeline */}
                    {overflowEvents.length > 0 && (
                        <Card padding="none">
                            <div className="border-b border-line px-5 py-4">
                                <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                                    <AlertTriangle className="h-5 w-5 text-critical-600" aria-hidden="true" />
                                    Days over capacity
                                </h3>
                                <p className="mt-0.5 text-sm text-ink-muted">Every day in this period when a unit had more patients than beds.</p>
                            </div>
                            <ul className="divide-y divide-line">
                                {overflowEvents.map((event, index) => {
                                    const hoursAgo = Math.round((new Date().getTime() - event.date.getTime()) / (1000 * 60 * 60));
                                    const daysAgo = Math.floor(hoursAgo / 24);
                                    const timeAgoText = daysAgo > 0 ? `${daysAgo}d ago` : hoursAgo > 0 ? `${hoursAgo}h ago` : 'Now';

                                    return (
                                        <li key={index} className={cn('flex items-center gap-3 px-5 py-3', event.isOngoing && 'bg-critical-50/60')}>
                                            <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-critical-50 text-critical-700">
                                                <span className="text-base font-semibold leading-none tabular-nums">+{event.overflow}</span>
                                                <span className="mt-0.5 text-[10px] font-medium">over</span>
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="text-sm font-semibold text-ink">{event.unit}</p>
                                                    {event.isOngoing && <Badge tone="critical" dot>Still over</Badge>}
                                                </div>
                                                <p className="text-sm text-ink-muted">
                                                    {event.totalPatients} patients, {event.capacity} beds
                                                </p>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <p className="text-sm font-medium text-ink">
                                                    {event.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                                                </p>
                                                <p className="text-xs text-ink-subtle">{timeAgoText}</p>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </Card>
                    )}

                    {overflowEvents.length === 0 && (
                        <Card className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-700">
                                <BedDouble className="h-5 w-5" />
                            </span>
                            <div>
                                <p className="text-sm font-semibold text-ink">No days over capacity</p>
                                <p className="text-sm text-ink-muted">Every unit stayed within its beds during this period.</p>
                            </div>
                        </Card>
                    )}
                </div>
            )}
        </section>
    );
};

export default BedOccupancy;
