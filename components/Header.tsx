import React from 'react';
import { UserRole } from '../types';
import { AdminIcon, DoctorIcon, NurseIcon } from './common/Icons';
import NotificationBell from './NotificationBell';
import DigitalClock from './DigitalClock';
import { glassClasses } from '../theme/glassmorphism';

interface HeaderProps {
  userRole: UserRole;
  onLogout: () => void;
  collegeName?: string;
  onShowReferrals?: () => void;
  institutionId?: string;
  userEmail?: string;
}

const getRoleIcon = (role: UserRole) => {
  switch (role) {
    case UserRole.Admin:
      return <AdminIcon className="w-5 h-5" />;
    case UserRole.Doctor:
      return <DoctorIcon className="w-5 h-5" />;
    case UserRole.Nurse:
      return <NurseIcon className="w-5 h-5" />;
    default:
      return null;
  }
}

const Header: React.FC<HeaderProps> = ({ userRole, onLogout, collegeName, onShowReferrals, institutionId, userEmail }) => {
  const displayCollegeName = collegeName || localStorage.getItem('collegeName') || 'Medical Records System';
  const storedInstitutionId = institutionId || localStorage.getItem('institutionId') || '';
  const storedUserEmail = userEmail || localStorage.getItem('userEmail') || '';

  return (
    <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/80 border-b border-sky-100 shadow-[0_8px_32px_rgba(14,165,233,0.08)] px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-3 sm:pb-3 sm:pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* min-w-0 + shrink-0: the name truncates instead of pushing buttons off a phone screen */}
      <div className="container mx-auto flex justify-between items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <img
            src="/neolink-logo.png"
            alt="NeoLink"
            className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-sky-100"
          />
          <div className="flex min-w-0 flex-col">
            <div className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
              <span className="bg-gradient-to-r from-sky-600 to-cyan-500 bg-clip-text text-transparent">Neo</span>
              <span className="text-slate-800">Link</span>
            </div>
            <div className="truncate text-xs font-semibold text-slate-600 sm:max-w-[230px]" title={displayCollegeName}>
              <span className="text-sky-700 sm:hidden">{userRole} · </span>{displayCollegeName}
            </div>
          </div>
          <div className="hidden md:block shrink-0 text-xs text-sky-700/80 border-l border-sky-100 pl-3 font-medium">
            PICU / NICU Clinical Records
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-4">
          <div className="hidden md:block scale-90 origin-right">
            <DigitalClock />
          </div>
          <div className="hidden sm:flex items-center gap-2 bg-sky-50 border border-sky-100 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm shadow-sm">
            {getRoleIcon(userRole)}
            <span className="font-semibold text-sky-700">{userRole}</span>
          </div>

          {/* Notification Bell */}
          {storedInstitutionId && (
            <NotificationBell
              institutionId={storedInstitutionId}
              userEmail={storedUserEmail}
            />
          )}

          <button
            onClick={() => window.location.reload()}
            className={glassClasses(
              'p-2 sm:px-4 rounded-xl transition-all text-xs sm:text-sm font-semibold shadow-sm',
              'bg-white border border-sky-100',
              'text-sky-700 hover:bg-sky-50'
            )}
            title="Refresh to load latest data"
            aria-label="Refresh"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
          <button
            onClick={onLogout}
            aria-label="Logout"
            title="Logout"
            className={glassClasses(
              'p-2 sm:px-4 rounded-xl transition-all text-xs sm:text-sm font-semibold shadow-sm',
              'bg-white border border-red-100',
              'text-red-600 hover:bg-red-50'
            )}
          >
            <svg className="w-4 h-4 sm:hidden" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default Header;
