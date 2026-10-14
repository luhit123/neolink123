import React from 'react';
import { haptics } from '../utils/haptics';

interface SharedBottomNavProps {
    activeTab: 'home' | 'patients' | 'analytics' | 'more';
    onTabChange: (tab: 'home' | 'patients' | 'analytics' | 'more') => void;
    onAddPatient: () => void;
    unreadReferrals?: number;
    className?: string;
    showAddButton?: boolean;
}

const SharedBottomNav: React.FC<SharedBottomNavProps> = ({
    activeTab,
    onTabChange,
    onAddPatient,
    unreadReferrals = 0,
    className = '',
    showAddButton = false
}) => {
    const tabClass = (tab: typeof activeTab) =>
        `flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl transition-colors ${
            activeTab === tab
                ? 'text-sky-700 bg-sky-50'
                : 'text-slate-500 hover:text-sky-700 hover:bg-sky-50/60'
        }`;

    return (
        <div className={`fixed bottom-0 left-0 right-0 md:hidden backdrop-blur-2xl bg-white/90 border-t border-sky-100 shadow-[0_-8px_32px_rgba(14,165,233,0.08)] z-50 px-2 py-2 safe-area-bottom ${className}`}>
            <div className="flex items-center justify-around max-w-md mx-auto">
                {/* Home */}
                <button
                    onClick={() => {
                        haptics.tap();
                        onTabChange('home');
                    }}
                    className={tabClass('home')}
                >
                    <svg className="w-5 h-5" fill={activeTab === 'home' ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24">
                        {activeTab === 'home' && <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" fill="currentColor" stroke="none" />}
                        {activeTab !== 'home' && <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" fill="none" />}
                    </svg>
                    <span className="text-[10px] font-semibold">Home</span>
                </button>

                {/* Patients */}
                <button
                    onClick={() => {
                        haptics.tap();
                        onTabChange('patients');
                    }}
                    className={tabClass('patients')}
                >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <span className="text-[10px] font-semibold">Patients</span>
                </button>

                {/* Add Patient - Optional center button if not using FAB */}
                {showAddButton && (
                    <button
                        onClick={() => {
                            haptics.tap();
                            onAddPatient();
                        }}
                        className="flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 bg-gradient-to-r from-sky-500 to-cyan-600 text-white rounded-xl shadow-lg shadow-sky-500/25 -mt-4"
                    >
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        <span className="text-[10px] font-semibold">Add</span>
                    </button>
                )}

                {/* Spacing for FAB if Add button is hidden */}
                {!showAddButton && <div className="w-12" />}

                {/* Analytics */}
                <button
                    onClick={() => {
                        haptics.tap();
                        onTabChange('analytics');
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-xl transition-colors ${
                        activeTab === 'analytics'
                            ? 'text-sky-700 bg-sky-50'
                            : 'text-slate-500 hover:text-sky-700 hover:bg-sky-50/60'
                    }`}
                >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                    <span className="text-[10px] font-semibold">Analytics</span>
                </button>

                {/* More Actions */}
                <button
                    onClick={() => {
                        haptics.tap();
                        onTabChange('more');
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-xl transition-colors relative ${
                        activeTab === 'more'
                            ? 'text-sky-700 bg-sky-50'
                            : 'text-slate-500 hover:text-sky-700 hover:bg-sky-50/60'
                    }`}
                >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                    <span className="text-[10px] font-semibold">More</span>
                    {unreadReferrals > 0 && (
                        <span className="absolute -top-0.5 right-2 bg-red-500 text-white text-[8px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                            {unreadReferrals}
                        </span>
                    )}
                </button>
            </div>
        </div>
    );
};

export default SharedBottomNav;
