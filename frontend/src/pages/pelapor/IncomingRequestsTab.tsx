import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Inbox,
  FileText,
  User,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Copy,
  Check,
  KeyRound,
  ExternalLink,
  Mail,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { IncomingRequest } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { ShareStatusBadge } from '../../components/ui/Badges';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SPRING_SNAPPY, StaggerRow } from '../../components/ui/MotionPrimitives';

interface IssuedCodeState {
  requestId: number;
  requesterUsername: string;
  ticketCode: string;
  accessCode: string;
}

export function IncomingRequestsTab() {
  const { notify } = useToast();
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [issuedCode, setIssuedCode] = useState<IssuedCodeState | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<IncomingRequest | null>(null);

  const load = () => {
    setLoading(true);
    apiJson<{ requests: IncomingRequest[] }>('/api/sharing/incoming')
      .then((res) => setRequests(res.requests || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleAction = async (req: IncomingRequest, action: 'approve' | 'reissue' | 'reject') => {
    setBusyId(req.id);
    try {
      const res = await apiJson<{ message: string; token_b64?: string }>(
        `/api/sharing/requests/${req.id}/${action}`,
        { method: 'POST' }
      );
      notify(res.message, 'success');
      if (res.token_b64) {
        setIssuedCode({
          requestId: req.id,
          requesterUsername: req.requester_username,
          ticketCode: req.ticket_code,
          accessCode: res.token_b64,
        });
        setCopied(false);
      } else if (action === 'reject' && issuedCode?.requestId === req.id) {
        setIssuedCode(null);
      }
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses permintaan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = async () => {
    if (!issuedCode) return;
    await navigator.clipboard.writeText(issuedCode.accessCode);
    setCopied(true);
    notify('Kode akses sementara berhasil disalin.', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const shareText = issuedCode
    ? `Kode Akses Laporan SecureReport (${issuedCode.ticketCode}) untuk ${issuedCode.requesterUsername}:\n\n${issuedCode.accessCode}`
    : '';

  return (
    <div className="w-full flex-1 flex flex-col bg-white">
      {/* Flush One-Time Access Code Highlight */}
      <AnimatePresence>
        {issuedCode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING_SNAPPY}
            className="border-b-2 border-[#1D4ED8] px-5 sm:px-7 py-5 bg-[#EFF6FF]/70 space-y-3.5 overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-editorial font-bold text-base text-[#0B0F19]">
                <KeyRound className="w-5 h-5 text-[#1D4ED8]" />
                <span>Kode Akses Sementara ({issuedCode.ticketCode})</span>
              </div>
              <span className="text-xs font-semibold text-[#1D4ED8]">
                Penerima: {issuedCode.requesterUsername}
              </span>
            </div>

            <div className="border-l-4 border-[#D97706] bg-[#FFFBEB] px-3.5 py-2.5 rounded-r-lg text-xs text-[#92400E] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                <strong>Perhatian:</strong> Kode akses ini hanya tampil <strong>satu kali</strong>.
                Salin dan kirimkan ke penerima via WhatsApp atau Email. Jika lupa menyalin, klik{' '}
                <em>Buat Kode Baru</em>.
              </span>
            </div>

            <pre className="p-3.5 rounded-xl bg-white border border-slate-300 text-[#0F172A] font-telemetry text-xs break-all whitespace-pre-wrap select-all max-h-32 overflow-auto shadow-xs">
              {issuedCode.accessCode}
            </pre>

            <div className="flex flex-wrap items-center gap-2.5">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Kode Tersalin' : 'Salin Kode Akses'}</span>
              </motion.button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#ECFDF5] border border-[#A7F3D0] text-[#059669] hover:bg-[#D1FAE5]"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Kirim via WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(
                  `Kode Akses Laporan ${issuedCode.ticketCode}`
                )}&body=${encodeURIComponent(shareText)}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-[#0B0F19] hover:bg-slate-50"
              >
                <Mail className="w-3.5 h-3.5 text-[#1D4ED8]" /> Kirim via Email
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Bleed Flat Hairline List */}
      <div className="w-full flex-1 bg-white">
        {loading ? (
          <SkeletonTable rows={3} />
        ) : requests.length === 0 ? (
          <div className="p-14 text-center">
            <Inbox className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-[#0B0F19]">Belum Ada Permintaan Masuk</div>
            <p className="text-xs text-[#475569] mt-1">
              Permintaan akses dari pengguna lain terhadap laporan Anda akan muncul di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {requests.map((req, idx) => (
              <StaggerRow
                key={req.id}
                index={idx}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#0B0F19]">
                    <FileText className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                    <span className="font-telemetry text-[#1D4ED8]">{req.ticket_code}</span>
                    <span className="text-slate-300">|</span>
                    <span className="truncate">{req.report_title}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569] mt-1 ml-6">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-[#1D4ED8]" /> Peminta:{' '}
                      <strong className="text-[#0B0F19]">{req.requester_username}</strong>
                    </span>
                    <span>•</span>
                    <span>Diajukan: {req.created_at}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ShareStatusBadge status={req.status} />

                  {req.status === 'pending' && (
                    <>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleAction(req, 'approve')}
                        disabled={busyId === req.id}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
                      >
                        {busyId === req.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Setujui & Buat Kode</span>
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setConfirmTarget(req)}
                        disabled={busyId === req.id}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FEF2F2] border border-[#FCA5A5] text-[#DC2626] hover:bg-[#DC2626] hover:text-white cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Tolak
                      </motion.button>
                    </>
                  )}

                  {req.status === 'approved' && (
                    <>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleAction(req, 'reissue')}
                        disabled={busyId === req.id}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-[#BFDBFE] text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Buat Kode Baru
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setConfirmTarget(req)}
                        disabled={busyId === req.id}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FEF2F2] border border-[#FCA5A5] text-[#DC2626] hover:bg-[#DC2626] hover:text-white cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cabut Akses
                      </motion.button>
                    </>
                  )}
                </div>
              </StaggerRow>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={confirmTarget?.status === 'approved' ? 'Cabut Akses Laporan?' : 'Tolak Permintaan Akses?'}
        description={
          confirmTarget?.status === 'approved'
            ? `Akses milik ${confirmTarget.requester_username} untuk laporan ${confirmTarget.ticket_code} akan langsung dihentikan dan kode akses lama tidak dapat digunakan lagi.`
            : `Permintaan akses dari ${confirmTarget?.requester_username || ''} akan ditolak.`
        }
        confirmLabel={confirmTarget?.status === 'approved' ? 'Ya, Cabut Akses' : 'Ya, Tolak'}
        danger
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (confirmTarget) handleAction(confirmTarget, 'reject');
          setConfirmTarget(null);
        }}
      />
    </div>
  );
}
