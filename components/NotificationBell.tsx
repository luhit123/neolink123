import React, { useState, useEffect, useRef } from 'react';
import { collection, query, where, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { Referral } from '../types';
import { Bell, Check, X, BedDouble, House, FileText, Circle } from 'lucide-react';
import { cn } from './ui';

interface NotificationBellProps {
    institutionId: string;
    userEmail: string;
    /** Where the bell sits: the panel opens away from the edge it is near. */
    placement?: 'sidebar' | 'topbar';
}

interface NotificationItem {
    id: string;
    referralId: string;
    patientName: string;
    fromInstitution: string;
    toInstitution: string;
    status: string;
    previousStatus?: string;
    timestamp: string;
    isRead: boolean;
}

const NotificationBell: React.FC<NotificationBellProps> = ({ institutionId, placement = 'topbar' }) => {
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const [referrals, setReferrals] = useState<Map<string, Referral>>(new Map());
    const dropdownRef = useRef<HTMLDivElement>(null);
    const prevReferralsRef = useRef<Map<string, Referral>>(new Map());

    // Load read notifications from localStorage
    const getReadNotifications = (): Set<string> => {
        try {
            const stored = localStorage.getItem(`notifications_read_${institutionId}`);
            return stored ? new Set(JSON.parse(stored)) : new Set();
        } catch {
            return new Set();
        }
    };

    const markAsRead = (notificationId: string) => {
        const readSet = getReadNotifications();
        readSet.add(notificationId);
        localStorage.setItem(`notifications_read_${institutionId}`, JSON.stringify([...readSet]));
        setNotifications(prev => prev.map(n =>
            n.id === notificationId ? { ...n, isRead: true } : n
        ));
    };

    const markAllAsRead = () => {
        const readSet = getReadNotifications();
        notifications.forEach(n => readSet.add(n.id));
        localStorage.setItem(`notifications_read_${institutionId}`, JSON.stringify([...readSet]));
        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    };

    // Listen to outgoing referrals (where this institution referred patients)
    useEffect(() => {
        if (!institutionId) return;

        const referralsQuery = query(
            collection(db, 'referrals'),
            where('fromInstitutionId', '==', institutionId),
            orderBy('lastUpdatedAt', 'desc'),
            // The bell only needs recent activity; without a limit it would keep
            // every referral this hospital ever sent live on every screen.
            limit(50)
        );

        const unsubscribe = onSnapshot(referralsQuery, (snapshot) => {
            const readSet = getReadNotifications();
            const newNotifications: NotificationItem[] = [];
            const currentReferrals = new Map<string, Referral>();

            snapshot.docs.forEach(doc => {
                const referral = { id: doc.id, ...doc.data() } as Referral;
                currentReferrals.set(referral.id, referral);

                // Check if status changed from previous state
                const prevReferral = prevReferralsRef.current.get(referral.id);

                // Only create notification if status is not 'Pending' anymore
                if (referral.status !== 'Pending') {
                    const notificationId = `${referral.id}_${referral.lastUpdatedAt}`;

                    newNotifications.push({
                        id: notificationId,
                        referralId: referral.id,
                        patientName: referral.patientName,
                        fromInstitution: referral.fromInstitutionName,
                        toInstitution: referral.toInstitutionName,
                        status: referral.status,
                        previousStatus: prevReferral?.status,
                        timestamp: referral.lastUpdatedAt,
                        isRead: readSet.has(notificationId)
                    });
                }
            });

            // Sort by timestamp (most recent first) and limit to 20
            newNotifications.sort((a, b) =>
                new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );

            setNotifications(newNotifications.slice(0, 20));
            setReferrals(currentReferrals);
            prevReferralsRef.current = currentReferrals;
        });

        return () => unsubscribe();
    }, [institutionId]);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const unreadCount = notifications.filter(n => !n.isRead).length;

    const STATUS_ICON: Record<string, React.ReactNode> = {
        'Accepted': <Check className="h-4 w-4" />,
        'Rejected': <X className="h-4 w-4" />,
        'Patient Admitted': <BedDouble className="h-4 w-4" />,
        'Patient Discharged': <House className="h-4 w-4" />,
        'Patient Deceased': <Circle className="h-4 w-4" />,
    };
    const STATUS_TONE: Record<string, string> = {
        'Accepted': 'bg-success-50 text-success-700',
        'Rejected': 'bg-critical-50 text-critical-700',
        'Patient Admitted': 'bg-primary-50 text-primary-700',
        'Patient Discharged': 'bg-success-50 text-success-700',
        'Patient Deceased': 'bg-slate-100 text-slate-700',
    };

    const formatTimestamp = (timestamp: string) => {
        const date = new Date(timestamp);
        const now = new Date();
        const diffMs = now.getTime() - date.getTime();
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;
        return date.toLocaleDateString();
    };

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                aria-label={unreadCount ? `Referral updates, ${unreadCount} unread` : 'Referral updates'}
                aria-expanded={isOpen}
                title="Referral updates"
                className="relative inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-slate-100 hover:text-ink"
            >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                    <span className="absolute right-1.5 top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-critical-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div
                    className={cn(
                        'nl-fade-in fixed inset-x-2 top-[calc(3.75rem+env(safe-area-inset-top))] z-[60] mt-1 overflow-hidden rounded-xl border border-line bg-white shadow-xl',
                        'sm:absolute sm:inset-x-auto sm:top-full sm:w-96',
                        placement === 'sidebar' ? 'sm:left-0' : 'sm:right-0',
                    )}
                >
                    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-ink">Referral updates</h3>
                            <p className="text-xs text-ink-muted">{unreadCount ? `${unreadCount} unread` : 'All caught up'}</p>
                        </div>
                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={markAllAsRead}
                                className="shrink-0 rounded-md px-2 py-1.5 text-xs font-semibold text-primary-700 hover:bg-primary-50"
                            >
                                Mark all read
                            </button>
                        )}
                    </div>

                    <div className="max-h-[min(60vh,28rem)] overflow-y-auto">
                        {notifications.length === 0 ? (
                            <div className="px-6 py-10 text-center">
                                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                                    <Bell className="h-5 w-5" />
                                </div>
                                <p className="text-sm font-semibold text-ink">No updates yet</p>
                                <p className="mt-1 text-xs text-ink-muted">When a hospital answers one of your referrals, it shows up here.</p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-line">
                                {notifications.map(notification => (
                                    <li key={notification.id}>
                                        <button
                                            type="button"
                                            onClick={() => markAsRead(notification.id)}
                                            className={cn(
                                                'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted',
                                                !notification.isRead && 'bg-primary-50/40',
                                            )}
                                        >
                                            <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', STATUS_TONE[notification.status] ?? 'bg-slate-100 text-slate-600')}>
                                                {STATUS_ICON[notification.status] ?? <FileText className="h-4 w-4" />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-center gap-2">
                                                    <span className="truncate text-sm font-semibold text-ink">{notification.patientName}</span>
                                                    {!notification.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-primary-600" aria-label="Unread" />}
                                                </span>
                                                <span className="block truncate text-xs text-ink-muted">
                                                    {notification.status} · {notification.toInstitution}
                                                </span>
                                                <span className="mt-0.5 block text-xs text-ink-subtle">{formatTimestamp(notification.timestamp)}</span>
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default NotificationBell;
