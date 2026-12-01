import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';
import { SPRING_SNAPPY } from './MotionPrimitives';
import { useOverlayControls } from '../../hooks/useOverlayControls';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Konfirmasi',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useOverlayControls(open, onCancel);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={SPRING_SNAPPY}
            className="relative z-10 bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    danger ? 'bg-[#FEF2F2] text-[#DC2626]' : 'bg-[#EFF6FF] text-[#1D4ED8]'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="font-editorial text-base font-bold text-[#0B0F19]">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="p-1 rounded-md text-[#475569] hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#475569] leading-relaxed">{description}</p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-[#0B0F19] hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={onConfirm}
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                  danger ? 'bg-[#DC2626] hover:bg-[#B91C1C]' : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                }`}
              >
                {confirmLabel}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
