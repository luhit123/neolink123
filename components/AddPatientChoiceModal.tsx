import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Unit } from '../types';

interface AddPatientChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAdmission: () => void;
  onSelectObservation: () => void;
  selectedUnit: Unit;
}

const AddPatientChoiceModal: React.FC<AddPatientChoiceModalProps> = ({
  isOpen,
  onClose,
  onSelectAdmission,
  onSelectObservation,
  selectedUnit
}) => {
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.96, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.96, opacity: 0, y: 12 }}
          transition={{ type: 'spring', damping: 26, stiffness: 320 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-3xl shadow-[0_24px_60px_-20px_rgba(14,165,233,0.35)] max-w-md w-full overflow-hidden border border-sky-100"
        >
          <div className="bg-sky-50 border-b border-sky-100 px-6 py-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">{selectedUnit}</p>
                <h2 className="mt-1 text-2xl font-bold text-slate-900">Add patient</h2>
                <p className="mt-1 text-sm text-slate-500">Choose the entry type for this unit</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-sky-100 bg-white p-2 text-sky-700 transition hover:bg-sky-50"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div className="p-5 space-y-3">
            <button
              type="button"
              onClick={onSelectAdmission}
              className="w-full rounded-2xl border border-sky-100 bg-white p-5 text-left shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-sky-500 text-white flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900">Full admission</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-500">
                    Complete clinical record with demographics, birth details, and maternal history.
                  </p>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onSelectObservation}
              className="w-full rounded-2xl border border-sky-100 bg-white p-5 text-left shadow-sm transition hover:border-cyan-300 hover:bg-cyan-50/40"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-cyan-600 text-white flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900">Observation</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-500">
                    Quick short-stay entry when the baby is under observation only.
                  </p>
                </div>
              </div>
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default AddPatientChoiceModal;
