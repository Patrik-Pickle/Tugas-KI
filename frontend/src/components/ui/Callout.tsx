import type { ReactNode } from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';

type Variant = 'blue' | 'emerald' | 'amber' | 'red';

const STYLES: Record<Variant, { wrap: string; title: string; icon: ReactNode }> = {
  blue: {
    wrap: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]',
    title: 'text-[#1D4ED8]',
    icon: <ShieldCheck className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />,
  },
  emerald: {
    wrap: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]',
    title: 'text-[#059669]',
    icon: <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0 mt-0.5" />,
  },
  amber: {
    wrap: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]',
    title: 'text-[#B45309]',
    icon: <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />,
  },
  red: {
    wrap: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
    title: 'text-[#DC2626]',
    icon: <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />,
  },
};

export function Callout({
  title,
  message,
  variant = 'blue',
  className = '',
}: {
  title: string;
  message: ReactNode;
  variant?: Variant;
  className?: string;
}) {
  const s = STYLES[variant];
  return (
    <div className={`border rounded-lg p-4 flex items-start gap-3 ${s.wrap} ${className}`}>
      {s.icon}
      <div className="min-w-0">
        <div className={`font-semibold text-sm ${s.title}`}>{title}</div>
        <div className="text-xs leading-relaxed mt-0.5 opacity-95">{message}</div>
      </div>
    </div>
  );
}
