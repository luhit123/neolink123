import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Patient, PatientOutcome } from '../types';
import { getCanonicalOutcome } from '../utils/analytics';
import { MoreVertical, Mic, FileText, ArrowDownCircle, AlertTriangle, UserX, Send, CheckCircle, Activity, X, Eye, Download } from 'lucide-react';

interface PatientActionMenuProps {
  patient: Patient;
  onQuickRecord?: (patient: Patient) => void;
  onUpdateStatus?: (patient: Patient, status: PatientOutcome) => void;
  onGenerateDischarge?: (patient: Patient) => void;
  onViewDischargeCertificate?: (patient: Patient) => void;
  onPreviewDischarge?: (patient: Patient) => void;
  onDownloadDischarge?: (patient: Patient) => void;
  onDeathCertificate?: (patient: Patient) => void;
  onStepDown?: (patient: Patient) => void;
  onRefer?: (patient: Patient) => void;
  onViewDetails?: (patient: Patient) => void;
}

const PatientActionMenu: React.FC<PatientActionMenuProps> = ({
  patient,
  onQuickRecord,
  onUpdateStatus,
  onGenerateDischarge,
  onViewDischargeCertificate,
  onPreviewDischarge,
  onDownloadDischarge,
  onDeathCertificate,
  onStepDown,
  onRefer,
  onViewDetails
}) => {
  const canonicalOutcome = getCanonicalOutcome(patient);
  const [isOpen, setIsOpen] = useState(false);
  const [showStatusSubmenu, setShowStatusSubmenu] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0, showAbove: false });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Calculate menu position when opened
  const updateMenuPosition = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuHeight = 320; // Approximate max menu height
      const menuWidth = 208; // w-52 = 13rem = 208px
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;

      // Check if menu should appear above or below
      const spaceBelow = viewportHeight - rect.bottom;
      const spaceAbove = rect.top;
      const showAbove = spaceBelow < menuHeight && spaceAbove > spaceBelow;

      // Calculate left position, ensuring menu stays within viewport
      let left = rect.right - menuWidth;
      if (left < 8) left = 8;
      if (left + menuWidth > viewportWidth - 8) left = viewportWidth - menuWidth - 8;

      setMenuPosition({
        top: showAbove ? rect.top : rect.bottom + 4,
        left,
        showAbove
      });
    }
  }, []);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        menuRef.current && !menuRef.current.contains(target) &&
        buttonRef.current && !buttonRef.current.contains(target)
      ) {
        setIsOpen(false);
        setShowStatusSubmenu(false);
      }
    };

    const handleScroll = () => {
      if (isOpen) {
        setIsOpen(false);
        setShowStatusSubmenu(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
      window.addEventListener('scroll', handleScroll, true);
      updateMenuPosition();
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen, updateMenuPosition]);

  const handleAction = (e: React.MouseEvent, callback?: () => void) => {
    e.stopPropagation();
    if (callback) {
      callback();
    }
    setIsOpen(false);
    setShowStatusSubmenu(false);
  };

  const isActive = canonicalOutcome === 'In Progress';
  const isDeceased = canonicalOutcome === 'Deceased';
  const isDischarged = canonicalOutcome === 'Discharged';

  const statusOptions: { value: PatientOutcome; label: string; icon: React.ReactNode; color: string; bgColor: string }[] = [
    { value: 'In Progress', label: 'In Progress', icon: <Activity className="w-4 h-4" />, color: 'text-blue-600', bgColor: 'hover:bg-blue-50' },
    { value: 'Discharged', label: 'Discharged', icon: <CheckCircle className="w-4 h-4" />, color: 'text-green-600', bgColor: 'hover:bg-green-50' },
    { value: 'Step Down', label: 'Step Down', icon: <ArrowDownCircle className="w-4 h-4" />, color: 'text-amber-600', bgColor: 'hover:bg-amber-50' },
    { value: 'Referred', label: 'Referred', icon: <Send className="w-4 h-4" />, color: 'text-purple-600', bgColor: 'hover:bg-purple-50' },
    { value: 'Deceased', label: 'Deceased', icon: <UserX className="w-4 h-4" />, color: 'text-red-600', bgColor: 'hover:bg-red-50' },
  ];

  const dropdownMenu = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.15 }}
          className="fixed w-60 overflow-hidden rounded-xl border border-line bg-white shadow-xl"
          style={{
            top: menuPosition.showAbove ? 'auto' : menuPosition.top,
            // innerHeight, not 100vh: on phones 100vh is taller than the visible screen.
            bottom: menuPosition.showAbove ? window.innerHeight - menuPosition.top + 4 : 'auto',
            left: menuPosition.left,
            zIndex: 9999,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="border-b border-line px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-ink">{patient.name}</p>
            <p className="text-xs text-ink-muted">Actions</p>
          </div>

          <div className="max-h-80 overflow-y-auto py-1">
            {/* Update Status */}
            {onUpdateStatus && (
              <div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowStatusSubmenu(!showStatusSubmenu);
                  }}
                  className="flex min-h-11 w-full items-center justify-between px-3 py-2 text-left transition-colors hover:bg-surface-muted"
                >
                  <div className="flex items-center gap-2">
                    <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                      <Activity className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-medium text-ink">Update Status</span>
                  </div>
                  <svg className={`w-4 h-4 text-slate-400 transition-transform ${showStatusSubmenu ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>

                {/* Status Submenu */}
                <AnimatePresence>
                  {showStatusSubmenu && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="bg-slate-50 border-y border-slate-100"
                    >
                      {statusOptions.map((status) => (
                        <button
                          key={status.value}
                          onClick={(e) => handleAction(e, () => onUpdateStatus(patient, status.value))}
                          disabled={canonicalOutcome === status.value}
                          className={`w-full px-4 py-2 text-left flex items-center gap-2 ${status.bgColor} transition-colors ${
                            canonicalOutcome === status.value ? 'opacity-50 cursor-not-allowed bg-slate-100' : ''
                          }`}
                        >
                          <span className={status.color}>{status.icon}</span>
                          <span className={`text-xs font-medium ${status.color}`}>
                            {status.label}
                            {canonicalOutcome === status.value && ' (Current)'}
                          </span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Divider */}
            <div className="my-1 border-t border-line" />

            {/* Discharge Certificate Section */}
            {isDischarged && patient.savedDischargeSummary && (
              <>
                <div className="px-3 pb-1 pt-2">
                  <div className="flex items-center gap-1.5">
                    <FileText className="w-3 h-3 text-ink-subtle" />
                    <span className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-subtle">Discharge summary</span>
                  </div>
                </div>

                {onPreviewDischarge && (
                  <button
                    onClick={(e) => handleAction(e, () => onPreviewDischarge(patient))}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-muted"
                  >
                    <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                      <Eye className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-medium text-ink">Preview</span>
                  </button>
                )}

                {onDownloadDischarge && (
                  <button
                    onClick={(e) => handleAction(e, () => onDownloadDischarge(patient))}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-muted"
                  >
                    <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                      <Download className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-medium text-ink">Download PDF</span>
                  </button>
                )}
              </>
            )}

            {isDischarged && !patient.savedDischargeSummary && (
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-100">
                <div className="flex items-center gap-2 text-slate-500">
                  <FileText className="w-3 h-3" />
                  <span className="text-xs">No discharge certificate saved</span>
                </div>
              </div>
            )}

            {/* Step Down */}
            {onStepDown && isActive && (
              <button
                onClick={(e) => handleAction(e, () => onStepDown(patient))}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-muted"
              >
                <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                  <ArrowDownCircle className="w-4 h-4" />
                </div>
                <span className="text-sm font-medium text-ink">Step Down</span>
              </button>
            )}

            {/* Refer Patient */}
            {onRefer && isActive && (
              <button
                onClick={(e) => handleAction(e, () => onRefer(patient))}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-muted"
              >
                <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                  <Send className="w-4 h-4" />
                </div>
                <span className="text-sm font-medium text-ink">Refer Patient</span>
              </button>
            )}

            {/* Death Certificate */}
            {onDeathCertificate && isDeceased && (
              <button
                onClick={(e) => handleAction(e, () => onDeathCertificate(patient))}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-critical-50"
              >
                <div className="rounded-md bg-critical-50 p-1 text-critical-700">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <span className="text-sm font-medium text-critical-700">Death Certificate</span>
              </button>
            )}

            {/* Divider */}
            <div className="my-1 border-t border-line" />

            {/* View Details */}
            {onViewDetails && (
              <button
                onClick={(e) => handleAction(e, () => onViewDetails(patient))}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-muted"
              >
                <div className="rounded-md bg-slate-100 p-1 text-slate-600">
                  <Eye className="w-4 h-4" />
                </div>
                <span className="text-sm font-medium text-ink">View Details</span>
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative flex items-center gap-1">
      {/* Quick Voice Note Button - Always visible for active patients */}
      {onQuickRecord && isActive && (
        <button
          onClick={(e) => handleAction(e, () => onQuickRecord(patient))}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary-50 text-primary-700 transition-colors hover:bg-primary-100 active:bg-primary-200"
          title="Voice note"
          aria-label={`Voice note for ${patient.name}`}
        >
          <Mic className="h-[18px] w-[18px]" />
        </button>
      )}

      {/* Main Action Menu Button */}
      <button
        ref={buttonRef}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
          setShowStatusSubmenu(false);
        }}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
          isOpen ? 'bg-slate-200 text-ink' : 'text-ink-muted hover:bg-slate-100 hover:text-ink'
        }`}
        title="More actions"
        aria-label={`More actions for ${patient.name}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
      >
        {isOpen ? <X className="h-[18px] w-[18px]" /> : <MoreVertical className="h-[18px] w-[18px]" />}
      </button>

      {/* Render dropdown menu using Portal */}
      {typeof document !== 'undefined' && createPortal(dropdownMenu, document.body)}
    </div>
  );
};

export default PatientActionMenu;
