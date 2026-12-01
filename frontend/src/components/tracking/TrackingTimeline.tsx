import { motion } from 'framer-motion';
import { Check, Clock, FileCheck2, Scale, X } from 'lucide-react';

interface TrackingTimelineProps {
  status: string;
  createdAt: string;
  updatedAt: string;
  notes?: string;
  decisionNumber?: string;
  verdictCategory?: string;
  ticketCode?: string;
}

export function TrackingTimeline({
  status,
  createdAt,
  updatedAt,
  notes,
  decisionNumber,
  verdictCategory,
  ticketCode,
}: TrackingTimelineProps) {
  const isPending = status === 'Menunggu Penelaahan';
  const isInvestigating = status === 'Dalam Proses Investigasi';
  const isNeedEvidence = status === 'Perlu Bukti Tambahan';
  const isCompleted = status.includes('Selesai');
  const isRejected = status.includes('Ditolak');
  const isDecided = isCompleted || isRejected;

  // Progress bar percentage (0%, 50%, 100%)
  const progressPct = isDecided ? 100 : isPending ? 18 : 55;

  const steps = [
    {
      title: 'Pengaduan Diterima',
      desc: `Tercatat aman pada ${createdAt || '-'}`,
      state: 'done' as const,
    },
    {
      title: 'Penelaahan Bukti',
      desc: isPending
        ? 'Menunggu antrean penelaahan petugas.'
        : isInvestigating
          ? 'Petugas sedang menelaah kronologi & berkas bukti.'
          : isNeedEvidence
            ? 'Petugas memerlukan klarifikasi atau bukti tambahan.'
            : 'Pemeriksaan bukti telah rampung.',
      state: isDecided
        ? ('done' as const)
        : isPending
          ? ('idle' as const)
          : ('active' as const),
    },
    {
      title: isRejected ? 'Laporan Ditutup' : 'Putusan Akhir',
      desc: isCompleted
        ? `Putusan resmi disahkan (${updatedAt || '-'}).`
        : isRejected
          ? `Laporan ditutup (${updatedAt || '-'}).`
          : 'Menunggu pengesahan keputusan akhir.',
      state: isCompleted
        ? ('done' as const)
        : isRejected
          ? ('rejected' as const)
          : ('idle' as const),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Connected Horizontal Stepper Rail (Zero Nested Cards) */}
      <div className="relative pt-2 pb-1">
        {/* Background Rail Line (desktop) */}
        <div className="hidden md:block absolute top-6 left-[16%] right-[16%] h-[2px] bg-slate-200 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className={`h-full rounded-full ${isRejected ? 'bg-[#DC2626]' : 'bg-[#1D4ED8]'}`}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 relative z-10">
          {steps.map((step, i) => {
            const isDone = step.state === 'done';
            const isActive = step.state === 'active';
            const isRej = step.state === 'rejected';
            return (
              <div key={step.title} className="flex md:flex-col items-start md:items-center md:text-center gap-3.5 md:gap-2.5">
                <div className="relative shrink-0">
                  {isActive && (
                    <span className="absolute -inset-1.5 rounded-full bg-[#1D4ED8]/20 animate-ping" />
                  )}
                  <div
                    className={`relative w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors ${
                      isDone
                        ? 'bg-[#059669] border-[#059669] text-white'
                        : isActive
                          ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                          : isRej
                            ? 'bg-[#DC2626] border-[#DC2626] text-white'
                            : 'bg-white border-slate-300 text-slate-400'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-4 h-4" />
                    ) : isRej ? (
                      <X className="w-4 h-4" />
                    ) : i === 1 ? (
                      <Clock className="w-3.5 h-3.5" />
                    ) : (
                      <Scale className="w-3.5 h-3.5" />
                    )}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0B0F19]">{step.title}</div>
                  <p className="text-[11px] text-[#475569] leading-relaxed mt-0.5 max-w-[240px]">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Flat Left-Border Strip for Official Notes */}
      {(notes || decisionNumber || verdictCategory || isDecided) && (
        <div
          className={`border-l-4 pl-4 py-3 pr-4 rounded-r-lg ${
            isCompleted
              ? 'border-[#059669] bg-[#ECFDF5]/60'
              : isRejected
                ? 'border-[#DC2626] bg-[#FEF2F2]/60'
                : 'border-[#1D4ED8] bg-[#EFF6FF]/60'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5 font-bold text-xs text-[#0B0F19]">
              <FileCheck2 className="w-4 h-4 text-[#1D4ED8]" />
              <span>Catatan & Keputusan Resmi Petugas</span>
            </div>
            {ticketCode && (
              <span className="font-telemetry text-[11px] text-[#475569]">{ticketCode}</span>
            )}
          </div>
          {(decisionNumber || verdictCategory) && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs mb-2 text-[#475569]">
              <span>
                Nomor SK: <strong className="text-[#0B0F19]">{decisionNumber || '-'}</strong>
              </span>
              <span>
                Putusan: <strong className="text-[#0B0F19]">{verdictCategory || '-'}</strong>
              </span>
            </div>
          )}
          <p className="text-xs text-[#1F2937] leading-relaxed whitespace-pre-wrap">
            {notes || 'Belum ada catatan tertulis dari petugas pemeriksa.'}
          </p>
        </div>
      )}
    </div>
  );
}
