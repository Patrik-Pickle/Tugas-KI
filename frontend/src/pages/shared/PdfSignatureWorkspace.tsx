import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FileCheck2,
  BadgeCheck,
  ShieldX,
  Download,
  Loader2,
  ClipboardList,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { apiBlob, apiJson } from '../../lib/api';
import type { MyReportItem, PdfSignatureLog, PdfVerifyResult } from '../../lib/types';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { FileDropzone } from '../../components/ui/FileDropzone';
import { CustomSelect } from '../../components/ui/CustomSelect';
import { SPRING_SNAPPY } from '../../components/ui/MotionPrimitives';

interface SignedResult {
  blobUrl: string;
  filename: string;
  signatureId: string;
  signerName: string;
}

interface PublicUserOption {
  id: number;
  username: string;
  role: string;
}

export function PdfSignatureWorkspace() {
  const { user } = useAuth();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<'sign' | 'verify' | 'logs'>(
    user?.role === 'investigator' ? 'verify' : 'sign'
  );

  const [signSource, setSignSource] = useState<'upload' | 'report'>('upload');
  const [signFile, setSignFile] = useState<File | null>(null);
  const [myReports, setMyReports] = useState<MyReportItem[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>('');
  const [reason, setReason] = useState('Pengesahan Keaslian Dokumen Resmi SecureReport');
  const [location, setLocation] = useState('Portal SecureReport');
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [signedResult, setSignedResult] = useState<SignedResult | null>(null);

  const [verifyFile, setVerifyFile] = useState<File | null>(null);
  const [users, setUsers] = useState<PublicUserOption[]>([]);
  const [signerUsername, setSignerUsername] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<PdfVerifyResult | null>(null);

  const [logs, setLogs] = useState<PdfSignatureLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const loadLogs = () => {
    setLogsLoading(true);
    apiJson<{ logs: PdfSignatureLog[] }>('/api/signatures/logs')
      .then((res) => setLogs(res.logs || []))
      .finally(() => setLogsLoading(false));
  };

  useEffect(() => {
    apiJson<{ users: PublicUserOption[] }>('/api/auth/users/public')
      .then((res) => setUsers(res.users || []))
      .catch(() => {});

    if (user?.role === 'pelapor') {
      apiJson<{ reports: MyReportItem[] }>('/api/reports/mine')
        .then((res) => setMyReports(res.reports || []))
        .catch(() => {});
    }
    loadLogs();
  }, [user?.role]);

  useEffect(() => {
    return () => {
      if (signedResult?.blobUrl) URL.revokeObjectURL(signedResult.blobUrl);
    };
  }, [signedResult]);

  const handleSign = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignError(null);
    if (signSource === 'upload' && !signFile) {
      setSignError('Harap pilih berkas PDF yang ingin disahkan.');
      return;
    }
    if (signSource === 'report' && !selectedReportId) {
      setSignError('Harap pilih laporan sumber dokumen PDF.');
      return;
    }

    const fd = new FormData();
    if (signSource === 'upload' && signFile) {
      fd.append('pdf_file', signFile);
    } else if (signSource === 'report' && selectedReportId) {
      fd.append('report_id', selectedReportId);
    }
    fd.append('reason', reason);
    fd.append('location', location);

    setSigning(true);
    try {
      const { blob, headers } = await apiBlob('/api/signatures/sign', {
        method: 'POST',
        body: fd,
      });
      if (signedResult?.blobUrl) URL.revokeObjectURL(signedResult.blobUrl);
      const url = URL.createObjectURL(blob);
      setSignedResult({
        blobUrl: url,
        filename: headers.get('X-Signed-Filename') || 'dokumen_resmi.pdf',
        signatureId: headers.get('X-Signature-Id') || '-',
        signerName: headers.get('X-Signer-Name') || user?.username || '-',
      });
      notify('Dokumen PDF berhasil diberi pengesahan digital resmi.', 'success');
      loadLogs();
    } catch (err) {
      setSignError(err instanceof Error ? err.message : 'Gagal mengesahkan dokumen PDF.');
    } finally {
      setSigning(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    setVerifyResult(null);
    if (!verifyFile) {
      setVerifyError('Harap unggah berkas PDF yang ingin diperiksa keasliannya.');
      return;
    }

    const fd = new FormData();
    fd.append('pdf_file', verifyFile);
    if (signerUsername) {
      fd.append('signer_username', signerUsername);
    }

    setVerifying(true);
    try {
      const res = await apiJson<PdfVerifyResult>('/api/signatures/verify', {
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

  const tabs = [
    { id: 'sign' as const, label: 'Sahkan Dokumen PDF', icon: FileCheck2 },
    { id: 'verify' as const, label: 'Cek Keaslian PDF', icon: BadgeCheck },
    { id: 'logs' as const, label: `Riwayat Pengesahan (${logs.length})`, icon: ClipboardList },
  ];

  return (
    /* Full-Bleed Edge-to-Edge Surface with Flush Sliding Top Tabs */
    <div className="w-full flex-1 flex flex-col bg-white">
      <div className="px-5 sm:px-7 pt-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
        <div className="flex items-center gap-6 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative pb-3.5 inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === t.id ? 'text-[#1D4ED8]' : 'text-[#475569] hover:text-[#0B0F19]'
              }`}
            >
              <t.icon className="w-4 h-4" />
              <span>{t.label}</span>
              {activeTab === t.id && (
                <motion.div
                  layoutId="pdf-workspace-tab"
                  transition={SPRING_SNAPPY}
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1D4ED8] rounded-full"
                />
              )}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'sign' && (
          <motion.div
            key="tab-sign"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="flex-1 grid grid-cols-1 xl:grid-cols-12 xl:divide-x divide-slate-200"
          >
            <form onSubmit={handleSign} className="xl:col-span-6 bg-white p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="font-editorial text-lg font-bold text-[#0B0F19]">
                  Beri Pengesahan Digital Resmi pada PDF
                </h2>
                <p className="text-xs text-[#475569] mt-1">
                  Dokumen PDF yang disahkan dapat dibuktikan keasliannya kapan pun dibutuhkan.
                </p>
              </div>

              {user?.role === 'pelapor' && myReports.length > 0 && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
                  {[
                    { id: 'upload' as const, label: 'Unggah PDF Baru' },
                    { id: 'report' as const, label: 'Ambil dari Laporan Saya' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSignSource(s.id)}
                      className={`relative py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                        signSource === s.id ? 'text-[#1D4ED8]' : 'text-[#475569]'
                      }`}
                    >
                      {signSource === s.id && (
                        <motion.div
                          layoutId="pdf-source-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{s.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {signSource === 'upload' ? (
                <FileDropzone
                  id="pdf-sign-upload"
                  label="Dokumen PDF yang Akan Disahkan"
                  hint="Format berkas .pdf"
                  accept=".pdf"
                  icon={FileText}
                  file={signFile}
                  onChange={setSignFile}
                />
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">
                    Pilih Laporan Sumber Dokumen PDF
                  </label>
                  <CustomSelect
                    value={selectedReportId}
                    onChange={setSelectedReportId}
                    placeholder="Pilih laporan Anda..."
                    searchable
                    ariaLabel="Pilih Laporan Sumber Dokumen PDF"
                    options={myReports.map((r) => ({
                      value: String(r.id),
                      label: r.title,
                      subtitle: `${r.ticket_code} • ${r.created_at}`,
                    }))}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0B0F19] mb-1">
                    Pihak Pengesah
                  </label>
                  <input
                    type="text"
                    value={user?.username || ''}
                    readOnly
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#475569]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B0F19] mb-1">Lokasi</label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-[#0B0F19]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B0F19] mb-1">
                  Keterangan Pengesahan
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-[#0B0F19]"
                />
              </div>

              {signError && (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                  <span>{signError}</span>
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={signing}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
              >
                {signing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileCheck2 className="w-4 h-4" />
                )}
                <span>Sahkan Dokumen PDF Sekarang</span>
              </motion.button>
            </form>

            <div className="xl:col-span-6 p-6 sm:p-8 bg-slate-50/70">
              <h3 className="font-editorial text-base font-bold text-[#0B0F19] mb-4">
                Pratinjau & Unduh Dokumen Resmi
              </h3>
              {!signedResult ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-14 text-center text-xs text-[#475569]">
                  Dokumen PDF yang telah diberi pengesahan digital akan muncul di sini dan siap Anda
                  unduh.
                </div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-bold text-[#059669]">
                        <BadgeCheck className="w-5 h-5" />
                        <span>Dokumen Berhasil Disahkan (#{signedResult.signatureId})</span>
                      </div>
                      <div className="text-xs text-[#065F46] mt-0.5">
                        Disahkan atas nama <strong>{signedResult.signerName}</strong>
                      </div>
                    </div>
                    <a
                      href={signedResult.blobUrl}
                      download={signedResult.filename}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#059669] text-white hover:bg-[#047857]"
                    >
                      <Download className="w-3.5 h-3.5" /> Unduh PDF Resmi
                    </a>
                  </div>

                  <iframe
                    src={signedResult.blobUrl}
                    title="Pratinjau Dokumen PDF Resmi"
                    className="w-full h-[380px] rounded-xl border border-slate-200 bg-white"
                  />
                </motion.div>
              )}
            </div>
          </motion.div>
        )}

        {activeTab === 'verify' && (
          <motion.div
            key="tab-verify"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="flex-1 grid grid-cols-1 xl:grid-cols-12 xl:divide-x divide-slate-200"
          >
            <form onSubmit={handleVerify} className="xl:col-span-6 bg-white p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="font-editorial text-lg font-bold text-[#0B0F19]">
                  Periksa Keaslian Dokumen PDF
                </h2>
                <p className="text-xs text-[#475569] mt-1">
                  Pastikan berkas PDF yang Anda terima masih asli dan belum diubah oleh pihak mana
                  pun.
                </p>
              </div>

              <FileDropzone
                id="pdf-verify-upload"
                label="Unggah Dokumen PDF untuk Diperiksa"
                hint="Format .pdf (Surat Putusan atau Dokumen Bukti)"
                accept=".pdf"
                icon={FileCheck2}
                file={verifyFile}
                onChange={setVerifyFile}
              />

              <div>
                <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">
                  Pihak Pengesah (Opsional : Kosongkan untuk Deteksi Otomatis)
                </label>
                <CustomSelect
                  value={signerUsername}
                  onChange={setSignerUsername}
                  placeholder="Deteksi otomatis dari dokumen"
                  searchable
                  ariaLabel="Pilih Pihak Pengesah"
                  options={[
                    {
                      value: '',
                      label: 'Deteksi otomatis dari dokumen',
                      subtitle: 'Sistem membaca nama pihak pengesah langsung dari berkas PDF',
                    },
                    ...users.map((u) => ({
                      value: u.username,
                      label: u.username,
                      subtitle: u.role === 'investigator' ? 'Petugas Pemeriksa' : 'Pelapor',
                      dotClass: u.role === 'investigator' ? 'bg-[#059669]' : 'bg-[#1D4ED8]',
                    })),
                  ]}
                />
              </div>

              {verifyError && (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                  <span>{verifyError}</span>
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={verifying}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
              >
                {verifying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <BadgeCheck className="w-4 h-4" />
                )}
                <span>Periksa Keaslian Dokumen</span>
              </motion.button>
            </form>

            <div className="xl:col-span-6 p-6 sm:p-8 bg-slate-50/70">
              <h3 className="font-editorial text-base font-bold text-[#0B0F19] mb-4">
                Hasil Pemeriksaan Keaslian
              </h3>
              {!verifyResult ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-14 text-center text-xs text-[#475569]">
                  Unggah berkas PDF lalu klik <strong>Periksa Keaslian Dokumen</strong> untuk
                  melihat status keutuhannya.
                </div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-4"
                >
                  <div
                    className={`rounded-xl border p-5 flex items-start gap-3 ${
                      verifyResult.is_valid
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                        : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    }`}
                  >
                    {verifyResult.is_valid ? (
                      <BadgeCheck className="w-6 h-6 text-[#059669] shrink-0" />
                    ) : (
                      <ShieldX className="w-6 h-6 text-[#DC2626] shrink-0" />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold text-sm">
                        {verifyResult.is_valid
                          ? 'Dokumen Asli & Belum Pernah Diubah'
                          : 'Dokumen Tidak Valid atau Telah Diubah'}
                      </div>
                      <p className="text-xs leading-relaxed">
                        {verifyResult.is_valid
                          ? 'Pengesahan digital cocok dan isi dokumen dipastikan utuh sejak disahkan.'
                          : verifyResult.has_signature
                            ? 'Terdeteksi perubahan isi pada dokumen atau pihak pengesah tidak sesuai.'
                            : 'Dokumen ini tidak memiliki pengesahan digital resmi SecureReport.'}
                      </p>
                    </div>
                  </div>

                  {verifyResult.has_signature && (
                    <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
                      <div className="px-4 py-3 flex justify-between gap-2">
                        <span className="text-[#475569]">Disahkan Oleh</span>
                        <span className="font-bold text-[#0B0F19]">
                          {verifyResult.signer_name || '-'}
                        </span>
                      </div>
                      <div className="px-4 py-3 flex justify-between gap-2">
                        <span className="text-[#475569]">Keterangan</span>
                        <span className="font-medium text-[#0B0F19] text-right">
                          {verifyResult.reason || '-'}
                        </span>
                      </div>
                      <div className="px-4 py-3 flex justify-between gap-2">
                        <span className="text-[#475569]">Keutuhan Berkas</span>
                        <span
                          className={`font-bold ${
                            verifyResult.is_valid ? 'text-[#059669]' : 'text-[#DC2626]'
                          }`}
                        >
                          {verifyResult.is_valid ? 'Utuh & Asli' : 'Tidak Cocok / Berubah'}
                        </span>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </div>
          </motion.div>
        )}

        {activeTab === 'logs' && (
          <motion.div
            key="tab-logs"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
          >
            {logsLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#475569]">
                <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" /> Memuat riwayat
                pengesahan...
              </div>
            ) : logs.length === 0 ? (
              <div className="p-14 text-center text-xs text-[#475569]">
                Belum ada dokumen PDF yang disahkan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] uppercase tracking-wider text-[#475569]">
                      <th className="py-3.5 px-5">Nomor</th>
                      <th className="py-3.5 px-5">Nama Dokumen</th>
                      <th className="py-3.5 px-5">Disahkan Oleh</th>
                      <th className="py-3.5 px-5">Waktu Pengesahan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-telemetry font-bold text-[#1D4ED8]">
                          #{l.id}
                        </td>
                        <td className="py-3.5 px-5 font-semibold text-[#0B0F19]">
                          {l.document_type}
                        </td>
                        <td className="py-3.5 px-5 text-[#475569]">{l.signer_username}</td>
                        <td className="py-3.5 px-5 font-telemetry text-[#475569]">
                          {l.timestamp}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
