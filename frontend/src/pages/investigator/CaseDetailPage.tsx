import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  FileText,
  Scale,
  User,
  Clock,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  BadgeCheck,
  ShieldX,
  FileCheck2,
  UploadCloud,
  Download,
  Paperclip,
} from 'lucide-react';
import { apiBlob, apiJson } from '../../lib/api';
import type { CaseDetail, PdfVerifyResult } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { StatusBadge } from '../../components/ui/Badges';
import { EvidencePreviewer } from '../../components/previewers/EvidencePreviewer';
import { SupplementalEvidenceSection } from '../../components/investigator/SupplementalEvidenceSection';
import { SkeletonCardList } from '../../components/ui/Skeleton';
import { CustomSelect, statusDotClass } from '../../components/ui/CustomSelect';

export function CaseDetailPage() {
  const { id } = useParams();
  const reportId = Number(id);
  const { notify } = useToast();

  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [chronology, setChronology] = useState<string | null>(null);
  const [chronoLoading, setChronoLoading] = useState(true);
  const [chronoError, setChronoError] = useState<string | null>(null);

  const [showFiles, setShowFiles] = useState(true);
  const [sigCheck, setSigCheck] = useState<PdfVerifyResult | null>(null);
  const [sigLoading, setSigLoading] = useState(false);

  const [statusChoices, setStatusChoices] = useState<string[]>([]);
  const [verdictChoices, setVerdictChoices] = useState<string[]>([]);
  const [dispStatus, setDispStatus] = useState('');
  const [dispVerdict, setDispVerdict] = useState('');
  const [dispNumber, setDispNumber] = useState('');
  const [dispNotes, setDispNotes] = useState('');
  const [savingDisp, setSavingDisp] = useState(false);

  const [verdictPdf, setVerdictPdf] = useState<File | null>(null);
  const [signingVerdict, setSigningVerdict] = useState(false);
  const [signedVerdictInfo, setSignedVerdictInfo] = useState<{
    url: string;
    filename: string;
    signerName: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiJson<CaseDetail>(`/api/investigator/reports/${reportId}`),
      apiJson<{ status_choices: string[]; verdict_choices: string[] }>('/api/investigator/meta'),
    ])
      .then(([d, meta]) => {
        setDetail(d);
        setStatusChoices(meta.status_choices || []);
        setVerdictChoices(meta.verdict_choices || []);
        setDispStatus(d.disposition.status || meta.status_choices[0] || '');
        setDispVerdict(d.disposition.verdict_category || meta.verdict_choices[0] || '');
        setDispNumber(d.disposition.decision_number || '');
        setDispNotes(d.disposition.notes || '');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat detail laporan.'))
      .finally(() => setLoading(false));

    apiJson<{ chronology: string }>(`/api/investigator/reports/${reportId}/decrypt-chronology`, {
      method: 'POST',
    })
      .then((res) => setChronology(res.chronology))
      .catch((err) =>
        setChronoError(
          err instanceof Error
            ? err.message
            : 'Isi kronologi tidak dapat dibuka untuk laporan ini.'
        )
      )
      .finally(() => setChronoLoading(false));
  }, [reportId]);

  useEffect(() => {
    return () => {
      if (signedVerdictInfo?.url) URL.revokeObjectURL(signedVerdictInfo.url);
    };
  }, [signedVerdictInfo]);

  const handleCheckPdfAuthenticity = async () => {
    setSigLoading(true);
    try {
      const res = await apiJson<PdfVerifyResult>(
        `/api/investigator/reports/${reportId}/verify-doc-signature`
      );
      setSigCheck(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memeriksa keaslian dokumen PDF.', 'error');
    } finally {
      setSigLoading(false);
    }
  };

  const handleSaveDisposition = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDisp(true);
    try {
      const res = await apiJson<{ message: string; disposition: CaseDetail['disposition'] }>(
        `/api/investigator/reports/${reportId}/disposition`,
        {
          method: 'PUT',
          body: JSON.stringify({
            status: dispStatus,
            verdict_category: dispVerdict,
            decision_number: dispNumber,
            notes: dispNotes,
          }),
        }
      );
      setDetail((prev) => (prev ? { ...prev, disposition: res.disposition } : prev));
      notify('Status penanganan dan keputusan resmi berhasil disimpan.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan keputusan.', 'error');
    } finally {
      setSavingDisp(false);
    }
  };

  const handleSignVerdictPdf = async () => {
    if (!verdictPdf) return;
    setSigningVerdict(true);
    try {
      const fd = new FormData();
      fd.append('pdf_file', verdictPdf);
      fd.append('report_id', String(reportId));
      fd.append('reason', `Pengesahan Surat Putusan Kasus ${detail?.ticket_code || reportId}`);
      fd.append('location', 'Portal Petugas SecureReport');
      const { blob, headers } = await apiBlob('/api/signatures/sign', {
        method: 'POST',
        body: fd,
      });
      if (signedVerdictInfo?.url) URL.revokeObjectURL(signedVerdictInfo.url);
      setSignedVerdictInfo({
        url: URL.createObjectURL(blob),
        filename: headers.get('X-Signed-Filename') || `surat_putusan_${reportId}_resmi.pdf`,
        signerName: headers.get('X-Signer-Name') || 'Petugas Pemeriksa',
      });
      notify('Surat Putusan PDF resmi berhasil disahkan dan siap diunduh.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengesahkan Surat Putusan PDF.', 'error');
    } finally {
      setSigningVerdict(false);
    }
  };

  if (loading) return <div className="p-6"><SkeletonCardList count={3} /></div>;

  if (error || !detail) {
    return (
      <div className="p-6 space-y-4">
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#991B1B]">
          {error || 'Laporan tidak ditemukan.'}
        </div>
        <Link
          to="/investigator"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Daftar Laporan
        </Link>
      </div>
    );
  }

  return (
    /* Full-Bleed Edge-to-Edge Case Workspace */
    <div className="w-full flex-1 flex flex-col bg-white">
      {/* Flush Sub-Header Breadcrumb + Case Title */}
      <div className="px-5 sm:px-7 py-4 border-b border-slate-200 bg-slate-50/70 space-y-2">
        <Link
          to="/investigator"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Daftar Laporan
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="font-telemetry text-xs font-bold text-brand">
              {detail.ticket_code}
            </span>
            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-ink mt-0.5">
              {detail.title}
            </h2>
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted mt-1.5">
              <span className="inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-brand" /> Pelapor:{' '}
                <strong className="text-ink">{detail.reporter}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-brand" /> Masuk pada:{' '}
                <span className="font-medium text-ink">{detail.created_at}</span>
              </span>
            </div>
          </div>
          <StatusBadge status={detail.disposition.status} />
        </div>
      </div>

      {/* 2-Column Full-Height Split Body (8 : 4 divided by hairline) */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 xl:divide-x divide-slate-200">
          {/* Left 8 Cols: Chronology + Evidence */}
          <div className="xl:col-span-8 bg-white p-6 sm:p-7 space-y-8">
            {/* Chronology Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-editorial text-base font-bold text-ink flex items-center gap-2">
                  <FileText className="w-4 h-4 text-brand" />
                  <span>Kronologi Kejadian</span>
                </h3>
                {chronology && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Terverifikasi Utuh
                  </span>
                )}
              </div>

              {chronoLoading ? (
                <div className="space-y-2 animate-pulse">
                  <div className="h-3.5 bg-slate-200 rounded w-full" />
                  <div className="h-3.5 bg-slate-100 rounded w-5/6" />
                  <div className="h-3.5 bg-slate-100 rounded w-2/3" />
                </div>
              ) : chronoError ? (
                <div className="border-l-4 border-[#DC2626] bg-[#FEF2F2] p-4 rounded-r-lg text-xs text-[#991B1B] flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Kronologi Tidak Dapat Ditampilkan</div>
                    <div className="mt-0.5">{chronoError}</div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#1F2937] whitespace-pre-wrap leading-relaxed bg-slate-50/70 rounded-xl p-4 border border-slate-100">
                  {chronology}
                </p>
              )}
            </section>

            {/* Evidence Section */}
            <section className="pt-6 border-t border-slate-200/80 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-editorial text-base font-bold text-ink flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-brand" />
                  <span>Berkas Bukti Lampiran</span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={handleCheckPdfAuthenticity}
                    disabled={sigLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-brand-soft border border-brand-border text-brand hover:bg-brand-ring cursor-pointer"
                  >
                    {sigLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileCheck2 className="w-3.5 h-3.5" />
                    )}
                    <span>Cek Keaslian Dokumen PDF</span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => setShowFiles((s) => !s)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-ink-muted hover:bg-slate-100 cursor-pointer"
                  >
                    {showFiles ? 'Sembunyikan' : 'Tampilkan'}
                  </button>
                </div>
              </div>

              {sigCheck && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`border-l-4 pl-4 pr-4 py-3 rounded-r-xl text-xs flex items-start gap-3 ${
                    sigCheck.is_valid
                      ? 'border-[#15803D] bg-[#F0FDF4]/80 text-[#14532D]'
                      : 'border-[#D97706] bg-[#FFFBEB]/80 text-[#92400E]'
                  }`}
                >
                  {sigCheck.is_valid ? (
                    <BadgeCheck className="w-5 h-5 text-[#15803D] shrink-0" />
                  ) : (
                    <ShieldX className="w-5 h-5 text-[#D97706] shrink-0" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold text-sm">
                      {sigCheck.is_valid
                        ? 'Dokumen PDF Asli & Belum Pernah Diubah'
                        : sigCheck.has_signature
                          ? 'Keaslian Dokumen PDF Tidak Valid'
                          : 'Dokumen PDF Ini Belum Memiliki Pengesahan Digital'}
                    </div>
                    {sigCheck.has_signature && sigCheck.signer_name && (
                      <div>
                        Disahkan oleh: <strong>{sigCheck.signer_name}</strong>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {showFiles && (
                <EvidencePreviewer
                  ktpUrl={`/api/investigator/reports/${reportId}/files/ktp`}
                  docUrl={`/api/investigator/reports/${reportId}/files/doc`}
                  videoUrl={`/api/investigator/reports/${reportId}/files/video`}
                />
              )}
            </section>

            {/* Supplemental Evidences (Team Investigator Per-Officer RSA Sharing) */}
            <SupplementalEvidenceSection reportId={reportId} ticketCode={detail.ticket_code} />
          </div>

          {/* Right 4 Cols: Integrated Disposition & Verdict Column */}
          <aside className="xl:col-span-4 bg-slate-50/70 p-6 sm:p-7 space-y-7">
            <section className="space-y-4">
              <div>
                <h3 className="font-editorial text-base font-bold text-ink flex items-center gap-2">
                  <Scale className="w-4 h-4 text-brand" />
                  <span>Keputusan & Tindak Lanjut</span>
                </h3>
                <p className="text-xs text-ink-muted mt-1">
                  Pembaruan status dan catatan akan langsung tampil pada pelacakan pelapor.
                </p>
              </div>

              <form onSubmit={handleSaveDisposition} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Status Penanganan
                  </label>
                  <CustomSelect
                    value={dispStatus}
                    onChange={setDispStatus}
                    ariaLabel="Status Penanganan"
                    options={statusChoices.map((s) => ({
                      value: s,
                      label: s,
                      dotClass: statusDotClass(s),
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Klasifikasi Putusan
                  </label>
                  <CustomSelect
                    value={dispVerdict}
                    onChange={setDispVerdict}
                    ariaLabel="Klasifikasi Putusan"
                    options={verdictChoices.map((v) => ({
                      value: v,
                      label: v,
                    }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Nomor Surat Keputusan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={dispNumber}
                    onChange={(e) => setDispNumber(e.target.value)}
                    placeholder="Contoh: SK-INV/2026/0014"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    Catatan & Pertimbangan untuk Pelapor
                  </label>
                  <textarea
                    rows={4}
                    value={dispNotes}
                    onChange={(e) => setDispNotes(e.target.value)}
                    placeholder="Tuliskan temuan pemeriksaan atau tindak lanjut resmi..."
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={savingDisp}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                >
                  {savingDisp ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Simpan & Sahkan Keputusan</span>
                </motion.button>
              </form>
            </section>

            {/* Official Verdict PDF Signing Section */}
            <section className="pt-6 border-t border-slate-200 space-y-3.5">
              <div>
                <h3 className="font-editorial text-sm font-bold text-ink flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#15803D]" />
                  <span>Terbitkan Surat Putusan PDF Resmi</span>
                </h3>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Unggah berkas PDF Surat Putusan untuk diberi pengesahan digital resmi petugas.
                </p>
              </div>

              <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 bg-white hover:border-brand text-xs font-semibold text-ink cursor-pointer transition-colors">
                <UploadCloud className="w-4 h-4 text-brand shrink-0" />
                <span className="truncate">
                  {verdictPdf ? verdictPdf.name : 'Pilih berkas PDF Surat Putusan...'}
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => setVerdictPdf(e.target.files?.[0] || null)}
                />
              </label>

              <motion.button
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={handleSignVerdictPdf}
                disabled={!verdictPdf || signingVerdict}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#15803D] text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
              >
                {signingVerdict ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <BadgeCheck className="w-4 h-4" />
                )}
                <span>Sahkan Surat Putusan PDF</span>
              </motion.button>

              {signedVerdictInfo && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 space-y-2.5 text-xs"
                >
                  <div className="font-bold text-[#15803D] flex items-center gap-1.5">
                    <BadgeCheck className="w-4 h-4" />
                    <span>Disahkan oleh {signedVerdictInfo.signerName}</span>
                  </div>
                  <a
                    href={signedVerdictInfo.url}
                    download={signedVerdictInfo.filename}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#BBF7D0] text-[#15803D] font-semibold hover:bg-[#F0FDF4]"
                  >
                    <Download className="w-3.5 h-3.5" /> Unduh Surat Putusan Resmi
                  </a>
                </motion.div>
              )}
            </section>
          </aside>
      </div>
    </div>
  );
}
