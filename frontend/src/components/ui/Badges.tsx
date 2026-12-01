import { CheckCircle2, Clock, XCircle } from 'lucide-react';

export function StatusBadge({ status }: { status: string }) {
  let cls = 'bg-brand-soft text-brand border-brand-border';
  if (status.includes('Investigasi')) {
    cls = 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  } else if (status.includes('Bukti Tambahan')) {
    cls = 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]';
  } else if (status.includes('Selesai')) {
    cls = 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
  } else if (status.includes('Ditolak')) {
    cls = 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
  }
  return (
    <span
      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${cls}`}
    >
      {status}
    </span>
  );
}

export function ShareStatusBadge({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" /> Disetujui
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5" /> Ditolak / Dicabut
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] whitespace-nowrap">
      <Clock className="w-3.5 h-3.5" /> Menunggu Persetujuan
    </span>
  );
}

export function StepBadge({ step, title }: { step: number; title: string }) {
  return (
    <div className="flex items-center gap-2.5 mb-3">
      <span className="w-6 h-6 rounded-full bg-brand text-white text-xs font-bold inline-flex items-center justify-center shrink-0">
        {step}
      </span>
      <h3 className="font-editorial text-base font-bold text-ink">{title}</h3>
    </div>
  );
}
