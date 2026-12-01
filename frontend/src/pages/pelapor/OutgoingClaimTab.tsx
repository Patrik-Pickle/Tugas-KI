import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FileText,
  User,
  Unlock,
  Lock,
  KeyRound,
  Send,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { ClaimedSharedReport, OutgoingRequest } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { ShareStatusBadge } from '../../components/ui/Badges';
import { EvidencePreviewer } from '../../components/previewers/EvidencePreviewer';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { AnimatedCollapse, StaggerRow } from '../../components/ui/MotionPrimitives';

export function OutgoingClaimTab() {
  const { notify } = useToast();
  const [requests, setRequests] = useState<OutgoingRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [codeInputs, setCodeInputs] = useState<Record<number, string>>({});
  const [opened, setOpened] = useState<Record<number, ClaimedSharedReport>>({});
  const [claimingId, setClaimingId] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    apiJson<{ requests: OutgoingRequest[] }>('/api/sharing/outgoing')
      .then((res) => setRequests(res.requests || []))
      .finally(() => setLoading(false));
  }, []);

  const handleClaim = async (reqId: number) => {
    const pasted = (codeInputs[reqId] || '').trim();
    if (!pasted) {
      setErrors((prev) => ({
        ...prev,
        [reqId]: 'Tempelkan kode akses dari pemilik terlebih dahulu.',
      }));
      return;
    }

    setClaimingId(reqId);
    setErrors((prev) => ({ ...prev, [reqId]: '' }));
    try {
      const res = await apiJson<{ message: string; report: ClaimedSharedReport }>(
        `/api/sharing/requests/${reqId}/claim`,
        {
          method: 'POST',
          body: JSON.stringify({ token_b64: pasted }),
        }
      );
      setOpened((prev) => ({ ...prev, [reqId]: res.report }));
      notify('Laporan berhasil dibuka.', 'success');
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [reqId]:
          err instanceof Error
            ? err.message
            : 'Kode akses tidak cocok atau sudah tidak berlaku.',
      }));
    } finally {
      setClaimingId(null);
    }
  };

  const handleClose = async (reqId: number) => {
    try {
      await apiJson(`/api/sharing/requests/${reqId}/close`, { method: 'DELETE' });
    } finally {
      setOpened((prev) => {
        const copy = { ...prev };
        delete copy[reqId];
        return copy;
      });
      notify('Tampilan laporan telah ditutup kembali.', 'info');
    }
  };

  if (loading) {
    return (
      <div className="w-full flex-1 bg-white">
        <SkeletonTable rows={3} />
      </div>
    );
  }

  if (requests.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-white p-14 text-center space-y-3">
        <Send className="w-8 h-8 text-slate-400" />
        <div className="text-sm font-semibold text-[#0B0F19]">Belum Ada Permintaan Akses Keluar</div>
        <p className="text-xs text-[#475569]">
          Pilih laporan pengguna lain pada menu <strong>Minta Akses</strong> untuk memulai.
        </p>
        <Link
          to="/pelapor/berbagi/minta-akses"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
        >
          Jelajah Laporan
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full flex-1 bg-white divide-y divide-slate-200/80">
      {requests.map((req, idx) => {
        const sharedData = opened[req.id];
        return (
          <StaggerRow key={req.id} index={idx} className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-bold text-sm text-[#0B0F19]">
                  <FileText className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                  <span className="font-telemetry text-[#1D4ED8]">{req.ticket_code}</span>
                  <span className="text-slate-300">|</span>
                  <span className="truncate">{req.report_title}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569] mt-1 ml-6">
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#1D4ED8]" /> Pemilik:{' '}
                    <strong className="text-[#0B0F19]">{req.owner_username}</strong>
                  </span>
                  <span>•</span>
                  <span>Diajukan: {req.created_at}</span>
                </div>
              </div>
              <ShareStatusBadge status={req.status} />
            </div>

            {req.status === 'pending' && (
              <p className="text-xs text-[#475569] ml-6">
                Menunggu persetujuan dari pemilik laporan.
              </p>
            )}

            {req.status === 'rejected' && (
              <p className="text-xs text-[#B91C1C] ml-6">
                Permintaan ditolak atau akses dicabut. Anda dapat mengajukan lagi melalui menu Minta
                Akses.
              </p>
            )}

            {req.status === 'approved' && !sharedData && (
              <div className="ml-0 sm:ml-6 border-l-4 border-[#1D4ED8] bg-slate-50/90 pl-4 pr-4 py-4 rounded-r-xl space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B0F19]">
                  <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Masukkan Kode Akses dari Pemilik Laporan</span>
                </div>
                <p className="text-xs text-[#475569]">
                  Tempelkan kode akses sementara yang Anda terima lewat WhatsApp atau Email.
                </p>

                {errors[req.id] && (
                  <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-xs text-[#991B1B] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <span>{errors[req.id]}</span>
                  </div>
                )}

                <textarea
                  rows={3}
                  value={codeInputs[req.id] || ''}
                  onChange={(e) => setCodeInputs((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Tempelkan kode akses sementara di sini..."
                  className="w-full p-3 rounded-xl border border-slate-300 bg-white font-telemetry text-xs text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
                />

                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => handleClaim(req.id)}
                  disabled={claimingId === req.id}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
                >
                  {claimingId === req.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                  <span>Buka Laporan dengan Kode Akses</span>
                </motion.button>
              </div>
            )}

            <AnimatedCollapse open={Boolean(req.status === 'approved' && sharedData)}>
              {sharedData && (
                <div className="space-y-4 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-2.5">
                    <span className="text-xs font-semibold text-[#059669] inline-flex items-center gap-1.5">
                      <Unlock className="w-4 h-4" /> Laporan Terbuka dengan Izin Pemilik
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => handleClose(req.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" /> Tutup Laporan
                    </motion.button>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-[#0B0F19] mb-1.5">
                      Kronologi Peristiwa
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-[#0B0F19] whitespace-pre-wrap leading-relaxed">
                      {sharedData.chronology}
                    </div>
                  </div>

                  <EvidencePreviewer
                    ktpUrl={`/api/sharing/requests/${req.id}/files/ktp`}
                    docUrl={`/api/sharing/requests/${req.id}/files/doc`}
                    videoUrl={`/api/sharing/requests/${req.id}/files/video`}
                  />
                </div>
              )}
            </AnimatedCollapse>
          </StaggerRow>
        );
      })}
    </div>
  );
}
