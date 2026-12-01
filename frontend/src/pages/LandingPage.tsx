import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShieldCheck,
  Lock,
  Search,
  FileCheck2,
  ArrowRight,
  Loader2,
  AlertTriangle,
  BadgeCheck,
  ShieldX,
  Scale,
  UploadCloud,
  CheckCircle2,
  FileText,
  IdCard,
  Video,
  UserCheck,
} from 'lucide-react';
import { apiJson } from '../lib/api';
import type { PdfVerifyResult, PublicTrackResult } from '../lib/types';
import { StatusBadge } from '../components/ui/Badges';
import { TrackingTimeline } from '../components/tracking/TrackingTimeline';
import { ScrollReveal, SPRING_SNAPPY } from '../components/ui/MotionPrimitives';

const PROCESS_STEPS = [
  {
    id: 0,
    num: '01',
    title: 'Tulis Kronologi & Unggah 3 Bukti',
    subtitle: 'Lengkapi pokok pengaduan, foto KTP, dokumen PDF, dan rekaman video dari satu layar.',
    badge: 'Tahap Pengiriman',
  },
  {
    id: 1,
    num: '02',
    title: 'Pengamanan Otomatis & Nomor Tiket',
    subtitle: 'Seluruh isi laporan langsung diamankan sistem dan Anda memperoleh nomor tiket pelacakan unik.',
    badge: 'Perlindungan Aktif',
  },
  {
    id: 2,
    num: '03',
    title: 'Penelaahan & Berbagi Terkendali',
    subtitle: 'Petugas pemeriksa menelaah bukti secara objektif; Anda juga dapat berbagi akses ke pendamping tepercaya.',
    badge: 'Pemeriksaan Resmi',
  },
  {
    id: 3,
    num: '04',
    title: 'Keputusan Akhir & Dokumen Sah',
    subtitle: 'Hasil tindak lanjut dan Surat Putusan resmi diterbitkan lengkap dengan pengesahan digital yang dapat dicek keasliannya.',
    badge: 'Putusan Final',
  },
];

export function LandingPage() {
  const [heroTool, setHeroTool] = useState<'track' | 'verify'>('track');
  const [activeStep, setActiveStep] = useState(0);

  const [ticketInput, setTicketInput] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<PublicTrackResult | null>(null);

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<PdfVerifyResult | null>(null);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketInput.trim()) return;
    setTracking(true);
    setTrackError(null);
    setTrackResult(null);
    try {
      const res = await apiJson<PublicTrackResult>(
        `/api/public/track/${encodeURIComponent(ticketInput.trim())}`
      );
      setTrackResult(res);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Nomor tiket tidak ditemukan.');
    } finally {
      setTracking(false);
    }
  };

  const handleVerifyPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile) return;
    setVerifying(true);
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const fd = new FormData();
      fd.append('pdf_file', pdfFile);
      const res = await apiJson<PdfVerifyResult>('/api/public/verify-pdf', {
        method: 'POST',
        body: fd,
      });
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Gagal memeriksa keaslian dokumen.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="w-full overflow-x-clip">
      {/* 1. FULL-BLEED ASYMMETRIC SPLIT HERO (White Grid Left + Soft Slate Gray Grid Right) */}
      <section className="w-full grid grid-cols-1 lg:grid-cols-12 border-b border-slate-200">
        {/* Left 7 Cols: Editorial Light Surface with Architectural Grid */}
        <div className="lg:col-span-7 relative px-6 sm:px-10 lg:px-14 xl:px-20 py-14 lg:py-20 flex flex-col justify-between bg-arch-grid">
          <div className="relative z-10 max-w-2xl">
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="font-editorial text-4xl sm:text-5xl xl:text-[54px] font-bold text-[#0B0F19] leading-[1.14] tracking-tight"
            >
              Suarakan Kebenaran Tanpa Rasa Takut.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.1 }}
              className="mt-5 text-sm sm:text-base text-[#475569] leading-relaxed max-w-xl"
            >
              SecureReport menjaga kerahasiaan identitas pelapor dan keutuhan setiap berkas bukti
              secara otomatis, dari saat laporan dikirim hingga keputusan akhir disahkan.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.15 }}
              className="mt-8 flex flex-wrap items-center gap-3"
            >
              <motion.div whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }}>
                <Link
                  to="/auth?portal=pelapor"
                  className="group inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl text-sm font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] shadow-sm transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  <span>Buat Laporan Sekarang</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </motion.div>
              <motion.div whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }}>
                <Link
                  to="/auth?portal=investigator"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold bg-white border border-slate-300 text-[#0B0F19] hover:bg-slate-50 transition-colors"
                >
                  <Scale className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Portal Petugas</span>
                </Link>
              </motion.div>
            </motion.div>
          </div>

          {/* Bottom Architectural Metrics Bar */}
          <div className="relative z-10 mt-14 pt-6 border-t border-slate-200/90 grid grid-cols-3 gap-6 max-w-xl">
            <div>
              <div className="font-editorial text-2xl sm:text-3xl font-bold text-[#0B0F19]">100%</div>
              <div className="text-[11px] text-[#475569] mt-0.5">Identitas Dirahasiakan</div>
            </div>
            <div>
              <div className="font-editorial text-2xl sm:text-3xl font-bold text-[#0B0F19]">3 Jenis</div>
              <div className="text-[11px] text-[#475569] mt-0.5">Bukti KTP, PDF & Video</div>
            </div>
            <div>
              <div className="font-editorial text-2xl sm:text-3xl font-bold text-[#0B0F19]">24/7</div>
              <div className="text-[11px] text-[#475569] mt-0.5">Pelacakan Status Tiket</div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Full-Bleed Soft Slate Gray Interactive Panel */}
        <div className="lg:col-span-5 bg-[#F1F5F9] border-t lg:border-t-0 lg:border-l border-slate-200 px-6 sm:px-10 lg:px-12 py-12 lg:py-16 flex flex-col justify-center">
          <div className="w-full max-w-md mx-auto lg:mx-0 lg:max-w-none space-y-6">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-[#1D4ED8]">
                Layanan Publik Instan
              </div>
              <h2 className="font-editorial text-xl sm:text-2xl font-bold text-[#0F172A] mt-1">
                Lacak Tiket atau Cek Keaslian Dokumen
              </h2>
            </div>

            {/* Clean Sliding Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/75 border border-slate-300/60">
              {[
                { id: 'track' as const, label: 'Lacak Nomor Tiket', icon: Search },
                { id: 'verify' as const, label: 'Cek Keaslian PDF', icon: BadgeCheck },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHeroTool(tab.id)}
                  className={`relative py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    heroTool === tab.id ? 'text-[#1D4ED8]' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {heroTool === tab.id && (
                    <motion.div
                      layoutId="hero-slate-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-lg bg-white shadow-xs"
                    />
                  )}
                  <tab.icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              ))}
            </div>

            <AnimatePresence mode="wait">
              {heroTool === 'track' ? (
                <motion.div
                  key="slate-track"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-4"
                >
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Masukkan nomor tiket yang Anda terima saat melapor untuk melihat status
                    penanganan terbaru secara langsung.
                  </p>
                  <form onSubmit={handleTrack} className="space-y-3">
                    <input
                      type="text"
                      value={ticketInput}
                      onChange={(e) => setTicketInput(e.target.value)}
                      placeholder="WBS-A1B2-C3D4-E5F6"
                      className="w-full px-4 py-3 rounded-xl bg-white border border-slate-300 font-telemetry text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
                    />
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="submit"
                      disabled={tracking}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
                    >
                      {tracking ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                      <span>Periksa Status Laporan</span>
                    </motion.button>
                  </form>

                  {trackError && (
                    <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" />
                      <span>{trackError}</span>
                    </div>
                  )}

                  {trackResult && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-xl bg-white border border-slate-200 p-4 space-y-2.5 shadow-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-telemetry text-sm font-bold text-[#1D4ED8]">
                          {trackResult.ticket_code}
                        </span>
                        <StatusBadge status={trackResult.status} />
                      </div>
                      <div className="text-xs text-[#475569]">
                        Dikirim pada:{' '}
                        <strong className="text-[#0F172A]">{trackResult.created_at}</strong>
                      </div>
                      <a
                        href="#hasil-pelacakan"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                      >
                        Lihat rincian tahapan di bawah <ArrowRight className="w-3.5 h-3.5" />
                      </a>
                    </motion.div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="slate-verify"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-4"
                >
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Unggah berkas dokumen bukti atau Surat Putusan PDF untuk memastikan dokumen
                    masih asli dan belum pernah diubah.
                  </p>
                  <form onSubmit={handleVerifyPdf} className="space-y-3">
                    <label className="flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed border-slate-300 bg-white/90 hover:bg-white hover:border-[#1D4ED8] transition-colors cursor-pointer text-center">
                      <UploadCloud className="w-6 h-6 text-[#1D4ED8] mb-2" />
                      <span className="text-xs font-semibold text-[#0F172A]">
                        {pdfFile ? pdfFile.name : 'Pilih atau seret berkas PDF (.pdf)'}
                      </span>
                      <span className="text-[11px] text-[#475569] mt-0.5">
                        {pdfFile
                          ? `${(pdfFile.size / 1024).toFixed(1)} KB siap diperiksa`
                          : 'Surat Putusan atau Dokumen Bukti Resmi'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf"
                        className="hidden"
                        onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                      />
                    </label>

                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="submit"
                      disabled={!pdfFile || verifying}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
                    >
                      {verifying ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <BadgeCheck className="w-4 h-4" />
                      )}
                      <span>Periksa Keaslian Dokumen</span>
                    </motion.button>
                  </form>

                  {verifyError && (
                    <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                      {verifyError}
                    </div>
                  )}

                  {verifyResult && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className={`rounded-xl border p-4 flex items-start gap-2.5 text-xs ${
                        verifyResult.is_valid
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                      }`}
                    >
                      {verifyResult.is_valid ? (
                        <BadgeCheck className="w-5 h-5 text-[#059669] shrink-0" />
                      ) : (
                        <ShieldX className="w-5 h-5 text-[#DC2626] shrink-0" />
                      )}
                      <div className="space-y-1">
                        <div className="font-bold text-sm">
                          {verifyResult.is_valid
                            ? 'Dokumen Asli & Belum Pernah Diubah'
                            : 'Dokumen Tidak Valid atau Telah Diubah'}
                        </div>
                        {verifyResult.has_signature && verifyResult.signer_name && (
                          <div>
                            Disahkan oleh: <strong>{verifyResult.signer_name}</strong>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* Expandable Full-Bleed Tracking Result Bar when user tracks a ticket */}
      <AnimatePresence>
        {trackResult && (
          <motion.section
            id="hasil-pelacakan"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="w-full bg-slate-50 border-b border-slate-200 overflow-hidden"
          >
            <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-20 py-8">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <h3 className="font-editorial text-lg font-bold text-[#0B0F19]">
                  Tahapan Penanganan Laporan ({trackResult.ticket_code})
                </h3>
                <StatusBadge status={trackResult.status} />
              </div>
              <TrackingTimeline
                status={trackResult.status}
                createdAt={trackResult.created_at}
                updatedAt={trackResult.updated_at}
                notes={trackResult.notes}
                decisionNumber={trackResult.decision_number}
                verdictCategory={trackResult.verdict_category}
                ticketCode={trackResult.ticket_code}
              />
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 2. INTERACTIVE PROCESS SHOWCASE */}
      <section id="alur-pelaporan" className="w-full bg-white border-b border-slate-200">
        <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-20 py-16 lg:py-24">
          <ScrollReveal className="max-w-2xl mb-12">
            <div className="text-xs font-bold uppercase tracking-widest text-[#1D4ED8] mb-2">
              Alur Penanganan Terpadu
            </div>
            <h2 className="font-editorial text-3xl sm:text-4xl font-bold text-[#0B0F19] leading-tight">
              Dari Pengaduan hingga Putusan Resmi, Sepenuhnya Terjaga.
            </h2>
          </ScrollReveal>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            {/* Left 5 Cols: Interactive Vertical Steps */}
            <div className="lg:col-span-5 space-y-1">
              {PROCESS_STEPS.map((step) => {
                const isActive = activeStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveStep(step.id)}
                    onMouseEnter={() => setActiveStep(step.id)}
                    className={`relative w-full text-left pl-5 pr-4 py-4 rounded-r-xl transition-colors cursor-pointer ${
                      isActive ? 'bg-[#EFF6FF]/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-slate-200" />
                    {isActive && (
                      <motion.div
                        layoutId="process-step-bar"
                        transition={SPRING_SNAPPY}
                        className="absolute left-0 top-0 bottom-0 w-1 bg-[#1D4ED8] rounded-full"
                      />
                    )}
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-telemetry text-xs font-bold ${
                          isActive ? 'text-[#1D4ED8]' : 'text-slate-400'
                        }`}
                      >
                        {step.num}
                      </span>
                      <span
                        className={`font-editorial text-base font-bold ${
                          isActive ? 'text-[#0B0F19]' : 'text-[#475569]'
                        }`}
                      >
                        {step.title}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed mt-1.5 pl-6">
                      {step.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Right 7 Cols: Dynamic Live Preview Stage */}
            <div className="lg:col-span-7 rounded-2xl bg-[#F1F5F9] border border-slate-200 p-6 sm:p-10 min-h-[340px] flex flex-col justify-center">
              <AnimatePresence mode="wait">
                {activeStep === 0 && (
                  <motion.div
                    key="stage-0"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#1D4ED8] uppercase tracking-wider">
                        Pratinjau Formulir Pelapor
                      </span>
                      <span className="font-semibold text-[#059669]">Siap Dikirim • 100%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <motion.div
                        initial={{ width: '25%' }}
                        animate={{ width: '100%' }}
                        transition={{ duration: 0.7 }}
                        className="h-full bg-[#059669]"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-3 pt-2">
                      {[
                        { icon: IdCard, label: 'Scan KTP', status: 'Terlampir' },
                        { icon: FileText, label: 'Dokumen PDF', status: 'Disahkan' },
                        { icon: Video, label: 'Video Bukti', status: 'Terlampir' },
                      ].map((f) => (
                        <div
                          key={f.label}
                          className="rounded-xl bg-white border border-slate-200 p-4 text-center"
                        >
                          <f.icon className="w-5 h-5 text-[#1D4ED8] mx-auto mb-2" />
                          <div className="text-xs font-bold text-[#0B0F19]">{f.label}</div>
                          <div className="text-[11px] text-[#059669] font-semibold mt-0.5">
                            {f.status}
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                {activeStep === 1 && (
                  <motion.div
                    key="stage-1"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-[#059669]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Laporan Diterima & Diamankan Otomatis</span>
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 p-5 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[11px] text-[#475569]">Nomor Tiket Pengaduan Anda</div>
                        <div className="font-telemetry text-2xl font-bold text-[#0B0F19] mt-0.5">
                          WBS-8F2A-4C91-D30E
                        </div>
                      </div>
                      <Lock className="w-8 h-8 text-[#1D4ED8]" />
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed">
                      Identitas Anda tidak ditampilkan ke publik. Cukup gunakan nomor tiket untuk
                      memantau perkembangan laporan dari mana saja.
                    </p>
                  </motion.div>
                )}

                {activeStep === 2 && (
                  <motion.div
                    key="stage-2"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
                        Kendali Akses Penuh
                      </span>
                      <StatusBadge status="Dalam Proses Investigasi" />
                    </div>
                    <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100">
                      <div className="p-4 flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-semibold text-[#0B0F19]">
                          <Scale className="w-4 h-4 text-[#1D4ED8]" /> Petugas Pemeriksa Resmi
                        </span>
                        <span className="text-[#059669] font-semibold">Berwenang Menelaah</span>
                      </div>
                      <div className="p-4 flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-semibold text-[#0B0F19]">
                          <UserCheck className="w-4 h-4 text-[#1D4ED8]" /> Pendamping Pilihan Pelapor
                        </span>
                        <span className="text-[#1D4ED8] font-semibold">Izin via Kode Sementara</span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeStep === 3 && (
                  <motion.div
                    key="stage-3"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-4"
                  >
                    <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] p-5 flex items-start gap-3">
                      <BadgeCheck className="w-6 h-6 text-[#059669] shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-sm text-[#065F46]">
                          Surat Putusan Resmi Diterbitkan & Terbukti Asli
                        </div>
                        <p className="text-xs text-[#047857] mt-1 leading-relaxed">
                          Pelapor maupun auditor dapat mengunggah ulang Surat Putusan PDF kapan saja
                          di halaman depan untuk memastikan dokumen utuh dan belum pernah diubah.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#475569] px-1">
                      <span>Status Akhir</span>
                      <StatusBadge status="Laporan Selesai & Ditindaklanjuti" />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* 3. FULL-BLEED SOFT SLATE GRAY INSTITUTIONAL MANIFESTO & CLOSING CTA */}
      <section id="keunggulan" className="w-full bg-[#F1F5F9]">
        <div className="w-full px-6 sm:px-10 lg:px-14 xl:px-20 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#1D4ED8]">
              <ShieldCheck className="w-4 h-4" />
              <span>Komitmen Pelindungan Hukum</span>
            </div>
            <h2 className="font-editorial text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0F172A] leading-snug">
              Setiap Laporan Dilindungi Mutlak di Bawah UU No. 27 Tahun 2022 tentang Pelindungan Data
              Pribadi.
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed max-w-2xl">
              Baik pelapor, pendamping, maupun petugas pemeriksa mendapatkan ruang kerja yang bersih,
              transparan, dan akuntabel tanpa mengorbankan privasi sedikit pun.
            </p>
          </div>
          <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3 lg:justify-end">
            <Link
              to="/auth?portal=pelapor"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] shadow-xs transition-colors"
            >
              <span>Mulai Buat Laporan</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/auth?portal=investigator"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-semibold bg-white border border-slate-300 text-[#0F172A] hover:bg-slate-50 transition-colors"
            >
              <FileCheck2 className="w-4 h-4 text-[#1D4ED8]" />
              <span>Masuk Petugas</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
