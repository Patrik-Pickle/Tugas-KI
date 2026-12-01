import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FileText, ChevronDown, Inbox, Copy, FilePlus2 } from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { MyReportItem } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { StatusBadge } from '../../components/ui/Badges';
import { TrackingTimeline } from '../../components/tracking/TrackingTimeline';
import { SkeletonCardList } from '../../components/ui/Skeleton';
import { AnimatedCollapse, StaggerRow } from '../../components/ui/MotionPrimitives';

export function MyReportsTab() {
  const { notify } = useToast();
  const [reports, setReports] = useState<MyReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    apiJson<{ reports: MyReportItem[] }>('/api/reports/mine')
      .then((res) => {
        setReports(res.reports || []);
        if (res.reports?.[0]) setExpandedId(res.reports[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-6"><SkeletonCardList count={3} /></div>;

  if (reports.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-14 text-center space-y-3 bg-white">
        <Inbox className="w-9 h-9 text-slate-400" />
        <div className="text-sm font-bold text-[#0B0F19]">Belum Ada Riwayat Laporan</div>
        <p className="text-xs text-[#475569] max-w-md">
          Laporan yang Anda kirimkan akan tampil di daftar ini lengkap dengan perkembangan
          penanganannya.
        </p>
        <Link
          to="/pelapor/buat-laporan"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
        >
          <FilePlus2 className="w-4 h-4" /> Buat Laporan Pertama
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full flex-1 bg-white divide-y divide-slate-200/80">
      {reports.map((rep, idx) => {
        const isOpen = expandedId === rep.id;
        return (
          <StaggerRow key={rep.id} index={idx}>
            <div
              className={`px-5 py-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                isOpen ? 'bg-slate-50/80' : 'hover:bg-slate-50/50'
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : rep.id)}
                className="flex-1 min-w-0 text-left cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-2 font-bold text-sm text-[#0B0F19]">
                  <FileText className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                  <span className="font-telemetry text-[#1D4ED8]">{rep.ticket_code}</span>
                  <span className="text-slate-300">|</span>
                  <span className="truncate">{rep.title}</span>
                </div>
                <div className="text-xs text-[#475569] mt-1 ml-6">
                  Dikirim pada: <span className="font-medium text-[#0B0F19]">{rep.created_at}</span>
                </div>
              </button>

              <div className="flex items-center gap-2.5">
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(rep.ticket_code);
                    notify(`Nomor tiket ${rep.ticket_code} disalin.`, 'success');
                  }}
                  title="Salin Nomor Tiket"
                  className="p-2 rounded-lg border border-slate-200 bg-white text-[#475569] hover:text-[#1D4ED8] hover:border-[#BFDBFE] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </motion.button>
                <StatusBadge status={rep.disposition.status} />
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : rep.id)}
                  className="p-1.5 rounded-lg text-[#475569] hover:bg-slate-200/60 cursor-pointer"
                >
                  <motion.div animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
                    <ChevronDown className="w-4 h-4" />
                  </motion.div>
                </button>
              </div>
            </div>

            <AnimatedCollapse open={isOpen}>
              <div className="px-5 pb-6 pt-4 bg-white border-t border-slate-100">
                <TrackingTimeline
                  status={rep.disposition.status}
                  createdAt={rep.created_at}
                  updatedAt={rep.disposition.updated_at}
                  notes={rep.disposition.notes}
                  decisionNumber={rep.disposition.decision_number}
                  verdictCategory={rep.disposition.verdict_category}
                  ticketCode={rep.ticket_code}
                />
              </div>
            </AnimatedCollapse>
          </StaggerRow>
        );
      })}
    </div>
  );
}
