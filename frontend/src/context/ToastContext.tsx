import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { SPRING_SNAPPY } from '../components/ui/MotionPrimitives';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, kind: ToastKind = 'success') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setItems((prev) => [...prev, { id, kind, message }]);
      setTimeout(() => dismiss(id), 3800);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        <AnimatePresence>
          {items.map((t) => {
            const style =
              t.kind === 'success'
                ? 'bg-white text-[#0F172A] border border-slate-200 border-l-4 border-l-[#059669]'
                : t.kind === 'error'
                  ? 'bg-white text-[#991B1B] border border-[#FECACA] border-l-4 border-l-[#DC2626]'
                  : 'bg-white text-[#1E3A8A] border border-[#BFDBFE] border-l-4 border-l-[#1D4ED8]';
            const iconColor =
              t.kind === 'success'
                ? 'text-[#059669]'
                : t.kind === 'error'
                  ? 'text-[#DC2626]'
                  : 'text-[#1D4ED8]';
            const Icon =
              t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertCircle : Info;
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                transition={SPRING_SNAPPY}
                className={`pointer-events-auto rounded-xl shadow-lg shadow-slate-900/10 px-4 py-3 flex items-start gap-2.5 text-xs ${style}`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <span className="flex-1 leading-relaxed font-semibold">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  className="text-slate-400 hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
