import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FilePlus2,
  Lock,
  Unlock,
  KeyRound,
  Send,
  Loader2,
  AlertCircle,
  Download,
  UserCheck,
  Copy,
  Check,
  ExternalLink,
  Mail,
  FileText,
  Image as ImageIcon,
  AlertTriangle,
} from 'lucide-react';
import { apiBlob, apiJson } from '../../lib/api';
import type { SupplementalEvidenceItem, SupplementalPeerRequest } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { ShareStatusBadge } from '../ui/Badges';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface OpenedSupplement {
  url: string;
  filename: string;
  fileType: 'image' | 'pdf';
}

interface ForwardedCodeState {
  evidenceTitle: string;
  requesterUsername: string;
  accessCode: string;
}

export function SupplementalEvidenceSection({
  reportId,
  ticketCode,
}: {
  reportId: number;
  ticketCode: string;
}) {
  const { notify } = useToast();
  const [items, setItems] = useState<SupplementalEvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [codeInputs, setCodeInputs] = useState<Record<number, string>>({});
  const [claimErrors, setClaimErrors] = useState<Record<number, string>>({});
  const [opened, setOpened] = useState<Record<number, OpenedSupplement>>({});
  const [forwardedCode, setForwardedCode] = useState<ForwardedCodeState | null>(null);
  const [copied, setCopied] = useState(false);

  const blobUrlsRef = useRef<string[]>([]);

  const loadSupplements = useCallback(async () => {
    try {
      const res = await apiJson<{ supplements: SupplementalEvidenceItem[] }>(
        `/api/reports/${reportId}/supplements`
      );
      setItems(res.supplements || []);
    } catch {
      // silent fallback
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    loadSupplements();
    return () => {
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
    };
  }, [loadSupplements]);

  const fetchDecryptedFile = useCallback(async (ev: SupplementalEvidenceItem, reqId: number) => {
    const { blob, headers } = await apiBlob(`/api/sharing/supplements/requests/${reqId}/file`);
    const url = URL.createObjectURL(blob);
    blobUrlsRef.current.push(url);
    setOpened((prev) => ({
      ...prev,
      [ev.id]: {
        url,
        filename: headers.get('X-Original-Filename') || ev.original_filename,
        fileType: ev.file_type,
      },
    }));
  }, []);

  // Automatically restore already-claimed supplements in the active session
  useEffect(() => {
    items.forEach((ev) => {
      if (ev.is_claimed_in_session && ev.my_request_id && !opened[ev.id]) {
        fetchDecryptedFile(ev, ev.my_request_id).catch(() => {});
      }
    });
  }, [items, opened, fetchDecryptedFile]);

  const handleRequestAccess = async (ev: SupplementalEvidenceItem) => {
    setBusyId(`req-${ev.id}`);
    try {
      const res = await apiJson<{ message: string }>(`/api/sharing/supplements/${ev.id}/request`, {
        method: 'POST',
      });
      notify(res.message, 'success');
      await loadSupplements();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengajukan permintaan akses.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleClaim = async (ev: SupplementalEvidenceItem) => {
    if (!ev.my_request_id) return;
    const pasted = (codeInputs[ev.id] || '').trim();
    if (!pasted) {
      setClaimErrors((prev) => ({
        ...prev,
        [ev.id]: 'Tempelkan kode akses sementara terlebih dahulu.',
      }));
      return;
    }
    setBusyId(`claim-${ev.id}`);
    setClaimErrors((prev) => ({ ...prev, [ev.id]: '' }));
    try {
      await apiJson(`/api/sharing/supplements/requests/${ev.my_request_id}/claim`, {
        method: 'POST',
        body: JSON.stringify({ token_b64: pasted }),
      });
      await fetchDecryptedFile(ev, ev.my_request_id);
      notify(`Dokumen "${ev.title}" berhasil dibuka.`, 'success');
      await loadSupplements();
    } catch (err) {
      setClaimErrors((prev) => ({
        ...prev,
        [ev.id]:
          err instanceof Error
            ? err.message
            : 'Kode akses tidak cocok atau bukan untuk akun Anda.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleClose = async (ev: SupplementalEvidenceItem) => {
    if (!ev.my_request_id) return;
    try {
      await apiJson(`/api/sharing/supplements/requests/${ev.my_request_id}/close`, {
        method: 'DELETE',
      });
    } finally {
      setOpened((prev) => {
        const copy = { ...prev };
        if (copy[ev.id]?.url) URL.revokeObjectURL(copy[ev.id].url);
        delete copy[ev.id];
        return copy;
      });
      await loadSupplements();
      notify('Dokumen tambahan dikunci kembali.', 'info');
    }
  };

  const handleForwardApprove = async (
    ev: SupplementalEvidenceItem,
    peerReq: SupplementalPeerRequest
  ) => {
    setBusyId(`fwd-${peerReq.id}`);
    try {
      const res = await apiJson<{ message: string; token_b64: string }>(
        `/api/sharing/supplements/requests/${peerReq.id}/approve`,
        { method: 'POST' }
      );
      setForwardedCode({
        evidenceTitle: ev.title,
        requesterUsername: peerReq.requester_username,
        accessCode: res.token_b64,
      });
      setCopied(false);
      notify(res.message, 'success');
      await loadSupplements();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal meneruskan akses ke rekan petugas.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const shareText = forwardedCode
    ? `Kode Akses Dokumen Tambahan "${forwardedCode.evidenceTitle}" (${ticketCode}) untuk ${forwardedCode.requesterUsername}:\n\n${forwardedCode.accessCode}`
    : '';

  return (
    <section className="pt-6 border-t border-slate-200/80 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-editorial text-base font-bold text-ink flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-brand" />
            <span>Dokumen Bukti Tambahan (Akses Terbatas Per Petugas)</span>
          </h3>
          <p className="text-xs text-ink-muted mt-0.5">
            Berkas tambahan dari pelapor dilindungi secara terpisah dan memerlukan izin akses
            masing-masing petugas (atau diteruskan oleh rekan yang sudah membukanya).
          </p>
        </div>
      </div>

      {/* One-Time Forwarded Access Code Banner for Teammate */}
      <AnimatePresence>
        {forwardedCode && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={SPRING_SNAPPY}
            className="rounded-xl border-2 border-brand bg-brand-soft/70 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-ink">
                <KeyRound className="w-4 h-4 text-brand" />
                <span>Kode Akses Diteruskan untuk {forwardedCode.requesterUsername}</span>
              </div>
              <span className="text-[11px] font-semibold text-brand">
                Dokumen: {forwardedCode.evidenceTitle}
              </span>
            </div>
            <div className="border-l-4 border-[#D97706] bg-[#FFFBEB] px-3 py-2 rounded-r-lg text-[11px] text-[#92400E] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                Kode ini hanya tampil satu kali dan hanya bisa dibuka oleh akun{' '}
                <strong>{forwardedCode.requesterUsername}</strong>. Kirimkan lewat WhatsApp atau
                Email.
              </span>
            </div>
            <pre className="p-3 rounded-lg bg-white border border-slate-300 font-telemetry text-[11px] text-[#0F172A] break-all whitespace-pre-wrap select-all max-h-28 overflow-auto">
              {forwardedCode.accessCode}
            </pre>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(forwardedCode.accessCode);
                  setCopied(true);
                  notify('Kode akses disalin.', 'success');
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Tersalin' : 'Salin Kode'}</span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7]"
              >
                <ExternalLink className="w-3.5 h-3.5" /> WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(
                  `Kode Akses Dokumen Tambahan ${ticketCode}`
                )}&body=${encodeURIComponent(shareText)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-ink hover:bg-slate-50"
              >
                <Mail className="w-3.5 h-3.5 text-brand" /> Email
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-5 text-xs text-ink-muted text-center">
          Pelapor belum mengunggah dokumen bukti tambahan untuk kasus ini. Ubah status ke{' '}
          <strong>Perlu Bukti Tambahan</strong> jika membutuhkan berkas susulan.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((ev) => {
            const preview = opened[ev.id];
            return (
              <div
                key={ev.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                <div className="px-4 py-3.5 bg-slate-50/70 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-ink">
                      {ev.file_type === 'pdf' ? (
                        <FileText className="w-4 h-4 text-brand shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-brand shrink-0" />
                      )}
                      <span className="truncate">{ev.title}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-ink-muted">
                        {ev.file_type === 'pdf' ? 'PDF' : 'Gambar'}
                      </span>
                    </div>
                    <div className="text-[11px] text-ink-muted mt-0.5 ml-6">
                      Diunggah pelapor pada {ev.created_at}
                      {ev.approved_peers.length > 0 && (
                        <>
                          {' '}
                          • Petugas berizin:{' '}
                          <strong className="text-ink">
                            {ev.approved_peers.map((p) => p.requester_username).join(', ')}
                          </strong>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {ev.my_request_status && <ShareStatusBadge status={ev.my_request_status} />}
                    {(!ev.my_request_status || ev.my_request_status === 'rejected') && (
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleRequestAccess(ev)}
                        disabled={busyId === `req-${ev.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                      >
                        {busyId === `req-${ev.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>Minta Akses</span>
                      </motion.button>
                    )}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {!ev.my_request_status && (
                    <div className="flex items-center gap-2 text-xs text-ink-muted">
                      <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        Dokumen ini terkunci untuk akun Anda. Ajukan permintaan akses kepada
                        pelapor atau rekan petugas yang sudah memiliki izin.
                      </span>
                    </div>
                  )}

                  {ev.my_request_status === 'pending' && (
                    <div className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3.5 py-2.5">
                      Permintaan akses Anda sedang menunggu persetujuan dari pelapor atau rekan
                      petugas yang sudah membuka dokumen ini.
                    </div>
                  )}

                  {ev.my_request_status === 'rejected' && (
                    <div className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5">
                      Permintaan sebelumnya ditolak atau akses dicabut. Anda dapat mengajukan
                      permintaan ulang.
                    </div>
                  )}

                  {ev.my_request_status === 'approved' && !preview && (
                    <div className="border-l-4 border-brand bg-slate-50/90 pl-4 pr-3 py-3 rounded-r-lg space-y-2.5">
                      <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-brand" />
                        <span>
                          Masukkan Kode Akses Sementara
                          {ev.approved_by_username ? ` (dari ${ev.approved_by_username})` : ''}
                        </span>
                      </div>
                      {claimErrors[ev.id] && (
                        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2 text-xs text-[#991B1B] flex items-center gap-2">
                          <AlertCircle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                          <span>{claimErrors[ev.id]}</span>
                        </div>
                      )}
                      <textarea
                        rows={2}
                        value={codeInputs[ev.id] || ''}
                        onChange={(e) =>
                          setCodeInputs((prev) => ({ ...prev, [ev.id]: e.target.value }))
                        }
                        placeholder="Tempelkan kode akses dari WhatsApp atau Email di sini..."
                        className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-telemetry text-xs text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring"
                      />
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleClaim(ev)}
                        disabled={busyId === `claim-${ev.id}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                      >
                        {busyId === `claim-${ev.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                        <span>Buka Dokumen Tambahan</span>
                      </motion.button>
                    </div>
                  )}

                  {preview && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3.5 py-2">
                        <span className="text-xs font-semibold text-[#15803D] inline-flex items-center gap-1.5">
                          <Unlock className="w-3.5 h-3.5" /> Dokumen Terbuka di Sesi Anda
                        </span>
                        <div className="flex items-center gap-2">
                          <a
                            href={preview.url}
                            download={preview.filename}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-ink hover:bg-slate-50"
                          >
                            <Download className="w-3.5 h-3.5 text-brand" /> Unduh
                          </a>
                          <button
                            type="button"
                            onClick={() => handleClose(ev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" /> Kunci Kembali
                          </button>
                        </div>
                      </div>

                      {preview.fileType === 'pdf' ? (
                        <iframe
                          src={preview.url}
                          title={`Pratinjau ${ev.title}`}
                          className="w-full h-[440px] rounded-lg border border-slate-200 bg-white"
                        />
                      ) : (
                        <div className="flex justify-center bg-slate-50 rounded-lg p-3 border border-slate-200">
                          <img
                            src={preview.url}
                            alt={ev.title}
                            className="max-h-[400px] object-contain rounded"
                          />
                        </div>
                      )}

                      {/* Teammate Forwarding Panel (only visible when THIS investigator has unlocked the file) */}
                      {ev.pending_peer_requests.length > 0 && (
                        <div className="rounded-lg border border-brand-border bg-brand-soft/60 p-3 space-y-2">
                          <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                            <UserCheck className="w-4 h-4 text-brand" />
                            <span>Permintaan Akses dari Rekan Tim Petugas</span>
                          </div>
                          {ev.pending_peer_requests.map((pr) => (
                            <div
                              key={pr.id}
                              className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-slate-200 px-3 py-2"
                            >
                              <div className="text-xs text-ink">
                                <strong>{pr.requester_username}</strong> meminta izin membuka
                                dokumen ini ({pr.created_at})
                              </div>
                              <button
                                type="button"
                                onClick={() => handleForwardApprove(ev, pr)}
                                disabled={busyId === `fwd-${pr.id}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                              >
                                {busyId === `fwd-${pr.id}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <KeyRound className="w-3.5 h-3.5" />
                                )}
                                <span>Teruskan & Buat Kode</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
