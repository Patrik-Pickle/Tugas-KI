import { motion } from 'framer-motion';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}

export function ToggleSwitch({ checked, onChange, label, description }: ToggleSwitchProps) {
  return (
    <div
      onClick={() => onChange(!checked)}
      className={`flex items-start justify-between gap-4 p-4 rounded-xl border transition-colors cursor-pointer select-none ${
        checked
          ? 'bg-[#EFF6FF]/60 border-[#BFDBFE]'
          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
      }`}
    >
      <div className="text-xs">
        <div className="font-bold text-[#0B0F19]">{label}</div>
        {description && (
          <p className="text-[#475569] mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={(e) => {
          e.stopPropagation();
          onChange(!checked);
        }}
        className={`relative w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors cursor-pointer flex items-center ${
          checked ? 'bg-[#1D4ED8] justify-end' : 'bg-slate-300 justify-start'
        }`}
      >
        <motion.span
          layout
          transition={SPRING_SNAPPY}
          className="w-5 h-5 rounded-full bg-white shadow-sm block"
        />
      </button>
    </div>
  );
}
