import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FileText,
  ChevronDown,
  Inbox,
  Copy,
  FilePlus2,
  UploadCloud,
  Loader2,
  Image as ImageIcon,
  ShieldCheck,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { MyReportItem, SupplementalEvidenceItem } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { StatusBadge } from '../../components/ui/Badges';
import { TrackingTimeline } from '../../components/tracking/TrackingTimeline';
import { SkeletonCardList } from '../../components/ui/Skeleton';
import { AnimatedCollapse, StaggerRow } from '../../components/ui/MotionPrimitives';
import { FileDropzone } from '../../components/ui/FileDropzone';

export function MyReportsTab() {
  const { notify } = useToast();
  const [reports, setReports] = useState<MyReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Supplemental evidences per report
  const [supplements, setSupplements] = useState<Record<number, SupplementalEvidenceItem[]>>({});
  const [uploadOpenFor, setUploadOpenFor] = useState<number | null>(null);
  const [supTitle, setSupTitle] = useState('');
  const [supFile, setSupFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadSupplements = async (reportId: number) => {
    try {
      const res = await apiJson<{ supplements: SupplementalEvidenceItem[] }>(
        `/api/reports/${reportId}/supplements`
      );
      setSupplements((prev) => ({ ...prev, [reportId]: res.supplements || [] }));
    } catch {
      // silent
    }
  };

  useEffect(() => {
    apiJson<{ reports: MyReportItem[] }>('/api/reports/mine')
      .then((res) => {
        const list = res.reports || [];
        setReports(list);
        if (list[0]) {
          setExpandedId(list[0].id);
          loadSupplements(list[0].id);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleExpand = (reportId: number) => {
    const next = expandedId === reportId ? null : reportId;
    setExpandedId(next);
    if (next !== null && !supplements[next]) {
      loadSupplements(next);
    }
  };

  const handleUploadSupplement = async (e: React.FormEvent, reportId: number) => {
    e.preventDefault();
    if (!supTitle.trim() || !supFile) {
      notify('Mohon isi judul dan pilih berkas bukti tambahan (JPG/PNG/PDF).', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('title', supTitle.trim());
      fd.append('file', supFile);
      const res = await apiJson<{ message: string }>(`/api/reports/${reportId}/supplements`, {
        method: 'POST',
        body: fd,
      });
      notify(res.message, 'success');
      setSupTitle('');
      setSupFile(null);
      setUploadOpenFor(null);
      await loadSupplements(reportId);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengunggah dokumen tambahan.', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (loading) return <div className="p-6"><SkeletonCardList count={3} /></div>;

  if (reports.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-14 text-center space-y-3 bg-white">
        <Inbox className="w-9 h-9 text-slate-400" />
        <div className="text-sm font-bold text-ink">Belum Ada Riwayat Laporan</div>
        <p className="text-xs text-ink-muted max-w-md">
          Laporan yang Anda kirimkan akan tampil di daftar ini lengkap dengan perkembangan
          penanganannya.
        </p>
        <Link
          to="/pelapor/buat-laporan"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover"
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
        const repSups = supplements[rep.id] || [];
        const needsEvidence = rep.disposition.status.includes('Bukti Tambahan');
        return (
          <StaggerRow key={rep.id} index={idx}>
            <div
              className={`px-5 py-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                isOpen ? 'bg-slate-50/80' : 'hover:bg-slate-50/50'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleExpand(rep.id)}
                className="flex-1 min-w-0 text-left cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-2 font-bold text-sm text-ink">
                  <FileText className="w-4 h-4 text-brand shrink-0" />
                  <span className="font-telemetry text-brand">{rep.ticket_code}</span>
                  <span className="text-slate-300">|</span>
                  <span className="truncate">{rep.title}</span>
                </div>
                <div className="text-xs text-ink-muted mt-1 ml-6">
                  Dikirim pada: <span className="font-medium text-ink">{rep.created_at}</span>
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
                  className="p-2 rounded-lg border border-slate-200 bg-white text-ink-muted hover:text-brand hover:border-brand-border cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </motion.button>
                <StatusBadge status={rep.disposition.status} />
                <button
                  type="button"
                  onClick={() => toggleExpand(rep.id)}
                  className="p-1.5 rounded-lg text-ink-muted hover:bg-slate-200/60 cursor-pointer"
                >
                  <motion.div animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
                    <ChevronDown className="w-4 h-4" />
                  </motion.div>
                </button>
              </div>
            </div>

            <AnimatedCollapse open={isOpen}>
              <div className="px-5 pb-6 pt-4 bg-white border-t border-slate-100 space-y-6">
                <TrackingTimeline
                  status={rep.disposition.status}
                  createdAt={rep.created_at}
                  updatedAt={rep.disposition.updated_at}
                  notes={rep.disposition.notes}
                  decisionNumber={rep.disposition.decision_number}
                  verdictCategory={rep.disposition.verdict_category}
                  ticketCode={rep.ticket_code}
                />

                {/* Supplemental Evidence Upload & List */}
                <div
                  className={`rounded-xl border p-4 space-y-3 ${
                    needsEvidence
                      ? 'border-[#FDE68A] bg-[#FFFBEB]/50'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                        <UploadCloud className="w-4 h-4 text-brand" />
                        <span>Dokumen Bukti Tambahan (Akses Terkendali)</span>
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {needsEvidence
                          ? 'Petugas meminta bukti tambahan. Unggah di sini — petugas harus meminta izin Anda terlebih dahulu untuk membukanya.'
                          : 'Unggah berkas susulan (JPG/PNG/PDF). Berkas ini tetap terkunci bagi petugas sampai Anda menyetujui permintaan akses.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadOpenFor(uploadOpenFor === rep.id ? null : rep.id);
                        setSupTitle('');
                        setSupFile(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover cursor-pointer"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>
                        {uploadOpenFor === rep.id ? 'Tutup Form' : 'Unggah Dokumen Tambahan'}
                      </span>
                    </button>
                  </div>

                  {uploadOpenFor === rep.id && (
                    <form
                      onSubmit={(e) => handleUploadSupplement(e, rep.id)}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                    >
                      <div>
                        <label className="block text-xs font-semibold text-ink mb-1">
                          Judul Dokumen Tambahan
                        </label>
                        <input
                          type="text"
                          required
                          value={supTitle}
                          onChange={(e) => setSupTitle(e.target.value)}
                          placeholder="Contoh: Mutasi Rekening & Kwitansi Tambahan"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring"
                        />
                      </div>
                      <FileDropzone
                        id={`sup-file-${rep.id}`}
                        label="Berkas Bukti Tambahan"
                        hint="JPG, PNG (maks 5 MB) atau PDF (maks 15 MB)"
                        accept=".jpg,.jpeg,.png,.pdf"
                        icon={FileText}
                        file={supFile}
                        onChange={setSupFile}
                        maxSizeMb={15}
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={uploading}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                        >
                          {uploading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          <span>Amankan & Unggah</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {repSups.length > 0 && (
                    <div className="divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white">
                      {repSups.map((s) => (
                        <div
                          key={s.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {s.file_type === 'pdf' ? (
                              <FileText className="w-3.5 h-3.5 text-brand shrink-0" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5 text-brand shrink-0" />
                            )}
                            <span className="font-semibold text-ink truncate">{s.title}</span>
                            <span className="text-[11px] text-ink-muted">({s.created_at})</span>
                          </div>
                          <div className="text-[11px] text-ink-muted">
                            {s.approved_peers.length > 0 ? (
                              <span className="text-[#15803D] font-semibold">
                                Diizinkan untuk:{' '}
                                {s.approved_peers.map((p) => p.requester_username).join(', ')}
                              </span>
                            ) : (
                              <span>Terkunci (belum ada petugas berizin)</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </AnimatedCollapse>
          </StaggerRow>
        );
      })}
    </div>
  );
}
