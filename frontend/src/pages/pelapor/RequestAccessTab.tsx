import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Search, Send, FileText, User, Loader2, Inbox, CheckCircle2, Info, X } from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { ShareableReport } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { ShareStatusBadge } from '../../components/ui/Badges';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { StaggerRow } from '../../components/ui/MotionPrimitives';

export function RequestAccessTab() {
  const { notify } = useToast();
  const [reports, setReports] = useState<ShareableReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = () => {
    setLoading(true);
    apiJson<{ reports: ShareableReport[] }>('/api/sharing/discover')
      .then((res) => setReports(res.reports || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.ticket_code.toLowerCase().includes(q) ||
        r.owner_username.toLowerCase().includes(q)
    );
  }, [reports, query]);

  const handleRequest = async (reportId: number) => {
    setBusyId(reportId);
    try {
      const res = await apiJson<{ message: string }>('/api/sharing/requests', {
        method: 'POST',
        body: JSON.stringify({ report_id: reportId }),
      });
      notify(res.message, 'success');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengirim permintaan akses.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col bg-white">
      {/* Flush Dismissible Guidance Strip */}
      {showGuide && (
        <div className="bg-[#EFF6FF]/80 border-b border-[#BFDBFE] px-5 sm:px-7 py-3 flex items-center justify-between gap-3 text-xs text-[#1E40AF]">
          <div className="flex items-center gap-2.5">
            <Info className="w-4 h-4 text-[#1D4ED8] shrink-0" />
            <span>
              <strong>Alur Berbagi:</strong> Ajukan permintaan → Pemilik menyetujui & mengirim{' '}
              <strong>Kode Akses Sementara</strong> lewat WhatsApp/Email → Buka laporan di menu{' '}
              <Link to="/pelapor/berbagi/klaim-akses" className="underline font-semibold">
                Status & Klaim Akses
              </Link>
              .
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="p-1 rounded hover:bg-[#DBEAFE] text-[#1D4ED8] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Flush Search Bar + Edge-to-Edge Flat Hairline List */}
      <div className="w-full flex-1 flex flex-col">
        <div className="px-5 sm:px-7 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="relative flex-1 min-w-[240px] max-w-xl">
            <Search className="w-4 h-4 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari laporan berdasarkan judul, nomor tiket, atau nama pemilik..."
              className="w-full pl-10 pr-10 py-2 rounded-lg border border-slate-300 bg-white text-xs text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-[#0B0F19] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-telemetry text-[10px] text-slate-400">
                /
              </kbd>
            )}
          </div>
          <span className="text-xs text-[#475569]">
            Menampilkan <strong className="text-[#0B0F19]">{filtered.length}</strong> laporan
          </span>
        </div>

        {loading ? (
          <SkeletonTable rows={4} />
        ) : filtered.length === 0 ? (
          <div className="p-14 text-center">
            <Inbox className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-[#0B0F19]">Belum Ada Laporan Lain</div>
            <p className="text-xs text-[#475569] mt-1">
              Laporan yang dibuat oleh pelapor lain akan muncul di daftar ini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((rep, idx) => (
              <StaggerRow
                key={rep.id}
                index={idx}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-sm text-[#0B0F19]">
                    <FileText className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                    <span className="font-telemetry text-[#1D4ED8]">{rep.ticket_code}</span>
                    <span className="text-slate-300">|</span>
                    <span className="truncate">{rep.title}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569] mt-1 ml-6">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-[#1D4ED8]" /> Pemilik:{' '}
                      <strong className="text-[#0B0F19]">{rep.owner_username}</strong>
                    </span>
                    <span>•</span>
                    <span>{rep.created_at}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {rep.request_status ? (
                    <>
                      <ShareStatusBadge status={rep.request_status} />
                      {rep.request_status === 'approved' && (
                        <Link
                          to="/pelapor/berbagi/klaim-akses"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#ECFDF5] border border-[#A7F3D0] text-[#059669] hover:bg-[#D1FAE5]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Buka Laporan
                        </Link>
                      )}
                      {rep.request_status === 'rejected' && (
                        <motion.button
                          whileTap={{ scale: 0.97 }}
                          type="button"
                          onClick={() => handleRequest(rep.id)}
                          disabled={busyId === rep.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" /> Ajukan Lagi
                        </motion.button>
                      )}
                    </>
                  ) : (
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => handleRequest(rep.id)}
                      disabled={busyId === rep.id}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
                    >
                      {busyId === rep.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>Minta Akses</span>
                    </motion.button>
                  )}
                </div>
              </StaggerRow>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
