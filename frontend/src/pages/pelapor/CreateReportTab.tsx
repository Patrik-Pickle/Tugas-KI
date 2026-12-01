import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShieldCheck,
  Send,
  IdCard,
  FileText,
  Video,
  Loader2,
  Copy,
  Check,
  AlertTriangle,
  BadgeCheck,
  ArrowRight,
  Circle,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { StepBadge } from '../../components/ui/Badges';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { SPRING_SNAPPY } from '../../components/ui/MotionPrimitives';

interface CreateReportResponse {
  report_id: number;
  ticket_code: string;
  pdf_signed?: boolean;
  message: string;
}

export function CreateReportTab() {
  const { user } = useAuth();
  const { notify } = useToast();

  const [title, setTitle] = useState('');
  const [chronology, setChronology] = useState('');
  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [signPdf, setSignPdf] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateReportResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const checklist = [
    { label: 'Judul pengaduan', done: title.trim().length > 0 },
    { label: 'Kronologi lengkap', done: chronology.trim().length >= 10 },
    { label: 'Scan KTP (JPG/PNG)', done: Boolean(ktpFile) },
    { label: 'Dokumen bukti (PDF)', done: Boolean(docFile) },
    { label: 'Rekaman video (MP4)', done: Boolean(videoFile) },
  ];
  const completedCount = checklist.filter((c) => c.done).length;
  const progressPct = Math.round((completedCount / checklist.length) * 100);
  const isReady = completedCount === checklist.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim() || !chronology.trim()) {
      setError('Judul laporan dan kronologi kejadian wajib diisi.');
      return;
    }
    if (!ktpFile || !docFile || !videoFile) {
      setError('Harap lengkapi ketiga berkas bukti: Scan KTP, Dokumen PDF, dan Rekaman Video MP4.');
      return;
    }

    const fd = new FormData();
    fd.append('title', title.trim());
    fd.append('chronology', chronology.trim());
    fd.append('ktp', ktpFile);
    fd.append('doc', docFile);
    fd.append('video', videoFile);
    fd.append('sign_pdf', String(signPdf));

    setSubmitting(true);
    try {
      const res = await apiJson<CreateReportResponse>('/api/reports', {
        method: 'POST',
        body: fd,
      });
      setResult(res);
      setTitle('');
      setChronology('');
      setKtpFile(null);
      setDocFile(null);
      setVideoFile(null);
      notify(`Laporan berhasil dikirim dengan tiket ${res.ticket_code}.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim laporan. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyTicket = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.ticket_code);
    setCopied(true);
    notify('Nomor tiket berhasil disalin.', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-full flex-1 flex flex-col bg-white">
      {/* Flush Live Progress Bar Right Beneath Header */}
      <div className="h-1 w-full bg-slate-100">
        <motion.div
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className={`h-full transition-colors ${isReady ? 'bg-[#059669]' : 'bg-[#1D4ED8]'}`}
        />
      </div>

      {/* Flush Celebratory Success Strip */}
      <AnimatePresence>
        {result && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING_SNAPPY}
            className="border-b border-[#A7F3D0] bg-[#ECFDF5] px-6 sm:px-8 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 overflow-hidden"
          >
            <div className="space-y-1">
              <div className="text-sm font-bold text-[#059669] flex items-center gap-2">
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ ...SPRING_SNAPPY, delay: 0.1 }}
                >
                  <BadgeCheck className="w-5 h-5" />
                </motion.span>
                <span>Laporan Anda Berhasil Diterima & Diamankan</span>
              </div>
              <p className="text-xs text-[#065F46]">
                Simpan nomor tiket berikut untuk melacak perkembangan laporan Anda:
              </p>
              <div className="font-telemetry text-xl font-bold text-[#0B0F19] pt-0.5">
                {result.ticket_code}
              </div>
              {result.pdf_signed && (
                <div className="flex items-center gap-1.5 pt-1 text-xs font-semibold text-[#059669]">
                  <BadgeCheck className="w-3.5 h-3.5" />
                  <span>Dokumen PDF disahkan atas nama {user?.username}</span>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={copyTicket}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-[#A7F3D0] text-[#059669] hover:bg-[#F0FDF4] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Tersalin' : 'Salin Tiket'}</span>
              </motion.button>
              <Link
                to="/pelapor/riwayat"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#059669] text-white hover:bg-[#047857]"
              >
                <span>Lihat Riwayat</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Height Edge-to-Edge Split (Form Left 8 Cols + Live Readiness Right 4 Cols) */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 xl:divide-x divide-slate-200">
          {/* Form Column (8 cols) */}
          <form onSubmit={handleSubmit} className="xl:col-span-8 bg-white p-6 sm:p-8 space-y-7">
            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B] flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <span>{error}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <div>
              <StepBadge step={1} title="Informasi & Kronologi Kejadian" />
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">
                    Judul / Pokok Pengaduan
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Dugaan Penyalahgunaan Wewenang Proyek Pengadaan..."
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] transition-shadow"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#0B0F19]">
                      Kronologi Lengkap Peristiwa
                    </label>
                    <span className="text-[11px] text-[#475569]">{chronology.length} karakter</span>
                  </div>
                  <textarea
                    rows={6}
                    value={chronology}
                    onChange={(e) => setChronology(e.target.value)}
                    placeholder="Tuliskan rincian waktu kejadian, lokasi, pihak yang terlibat, serta kronologi lengkap..."
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE] transition-shadow"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200/80 pt-6">
              <StepBadge step={2} title="Lampirkan 3 Berkas Bukti Pendukung" />
              <p className="text-xs text-[#475569] mb-4">
                Seret berkas langsung dari perangkat Anda atau klik kotak untuk memilih file. Foto
                KTP akan langsung menampilkan pratinjau.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <FileDropzone
                  id="ktp-input"
                  label="Scan KTP Pelapor"
                  hint="JPG atau PNG"
                  accept=".jpg,.jpeg,.png"
                  icon={IdCard}
                  file={ktpFile}
                  onChange={setKtpFile}
                />
                <FileDropzone
                  id="doc-input"
                  label="Dokumen Pendukung"
                  hint="Format PDF"
                  accept=".pdf"
                  icon={FileText}
                  file={docFile}
                  onChange={setDocFile}
                />
                <FileDropzone
                  id="vid-input"
                  label="Video Rekaman Bukti"
                  hint="Format MP4"
                  accept=".mp4"
                  icon={Video}
                  file={videoFile}
                  onChange={setVideoFile}
                />
              </div>
            </div>

            <ToggleSwitch
              checked={signPdf}
              onChange={setSignPdf}
              label="Sertakan Pengesahan Digital Resmi pada Dokumen PDF"
              description="Memastikan dokumen bukti PDF terbukti asli berasal dari akun Anda dan tidak berubah sejak dikirimkan."
            />

            <motion.button
              whileTap={{ scale: 0.985 }}
              type="submit"
              disabled={submitting}
              className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60 ${
                isReady ? 'bg-[#059669] hover:bg-[#047857]' : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? 'Mengamankan & Mengirim Laporan...'
                  : isReady
                    ? 'Semua Lengkap — Kirim Laporan Sekarang'
                    : 'Kirim Laporan dengan Aman'}
              </span>
            </motion.button>
          </form>

          {/* Right Integrated Live Readiness Panel (4 cols) */}
          <aside className="xl:col-span-4 bg-slate-50/70 p-6 sm:p-8 flex flex-col justify-between gap-8">
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-[#0B0F19] mb-1">
                  <span>Kelengkapan Laporan</span>
                  <span
                    className={`font-telemetry ${isReady ? 'text-[#059669]' : 'text-[#1D4ED8]'}`}
                  >
                    {progressPct}%
                  </span>
                </div>
                <p className="text-[11px] text-[#475569]">
                  {isReady
                    ? 'Seluruh bagian wajib telah siap dikirim.'
                    : `Lengkapi ${checklist.length - completedCount} bagian lagi sebelum mengirim.`}
                </p>
              </div>

              <ul className="space-y-3">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2.5 text-xs">
                    <motion.div
                      animate={{ scale: item.done ? [1, 1.2, 1] : 1 }}
                      transition={{ duration: 0.25 }}
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        item.done
                          ? 'bg-[#059669] text-white'
                          : 'bg-white border border-slate-300 text-slate-300'
                      }`}
                    >
                      {item.done ? <Check className="w-3 h-3" /> : <Circle className="w-2 h-2" />}
                    </motion.div>
                    <span
                      className={`transition-colors ${
                        item.done ? 'text-[#0B0F19] font-semibold' : 'text-[#475569]'
                      }`}
                    >
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="pt-5 border-t border-slate-200/80 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B0F19]">
                  <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Pelindungan Pelapor</span>
                </div>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Seluruh laporan dan lampiran diamankan otomatis oleh sistem dan dilindungi penuh
                  oleh <strong>UU No. 27 Tahun 2022</strong> tentang Pelindungan Data Pribadi.
                </p>
              </div>
            </div>

            <div className="text-[11px] text-[#475569] pt-4 border-t border-slate-200/80">
              Butuh melihat laporan yang sudah pernah dikirim?{' '}
              <Link to="/pelapor/riwayat" className="text-[#1D4ED8] font-semibold hover:underline">
                Buka Riwayat Laporan
              </Link>
            </div>
          </aside>
      </div>
    </div>
  );
}
