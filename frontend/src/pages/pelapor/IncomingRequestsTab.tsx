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
  FilePlus2,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { IncomingRequest, IncomingSupplementRequest } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { ShareStatusBadge } from '../../components/ui/Badges';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SPRING_SNAPPY, StaggerRow } from '../../components/ui/MotionPrimitives';

interface UnifiedIncomingItem {
  kind: 'report' | 'supplement';
  key: string;
  id: number;
  ticket_code: string;
  title: string;
  subtitle?: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  requester_username: string;
  requester_role?: string;
}

interface IssuedCodeState {
  key: string;
  requesterUsername: string;
  ticketCode: string;
  label: string;
  accessCode: string;
}

export function IncomingRequestsTab() {
  const { notify } = useToast();
  const [items, setItems] = useState<UnifiedIncomingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<IssuedCodeState | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<UnifiedIncomingItem | null>(null);

  const load = () => {
    setLoading(true);
    Promise.all([
      apiJson<{ requests: IncomingRequest[] }>('/api/sharing/incoming').catch(() => ({
        requests: [] as IncomingRequest[],
      })),
      apiJson<{ requests: IncomingSupplementRequest[] }>('/api/sharing/supplements/incoming').catch(
        () => ({ requests: [] as IncomingSupplementRequest[] })
      ),
    ])
      .then(([repRes, supRes]) => {
        const mappedReports: UnifiedIncomingItem[] = (repRes.requests || []).map((r) => ({
          kind: 'report',
          key: `report-${r.id}`,
          id: r.id,
          ticket_code: r.ticket_code,
          title: r.report_title,
          status: r.status,
          created_at: r.created_at,
          requester_username: r.requester_username,
        }));
        const mappedSups: UnifiedIncomingItem[] = (supRes.requests || []).map((s) => ({
          kind: 'supplement',
          key: `sup-${s.id}`,
          id: s.id,
          ticket_code: s.ticket_code,
          title: s.evidence_title,
          subtitle: `Kasus: ${s.report_title}`,
          status: s.status,
          created_at: s.created_at,
          requester_username: s.requester_username,
          requester_role: s.requester_role,
        }));
        const merged = [...mappedSups, ...mappedReports].sort((a, b) =>
          String(b.created_at).localeCompare(String(a.created_at))
        );
        setItems(merged);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleAction = async (
    item: UnifiedIncomingItem,
    action: 'approve' | 'reissue' | 'reject'
  ) => {
    setBusyKey(item.key);
    const base =
      item.kind === 'supplement'
        ? `/api/sharing/supplements/requests/${item.id}`
        : `/api/sharing/requests/${item.id}`;
    try {
      const res = await apiJson<{ message: string; token_b64?: string }>(`${base}/${action}`, {
        method: 'POST',
      });
      notify(res.message, 'success');
      if (res.token_b64) {
        setIssuedCode({
          key: item.key,
          requesterUsername: item.requester_username,
          ticketCode: item.ticket_code,
          label: item.kind === 'supplement' ? `Dokumen Tambahan "${item.title}"` : 'Laporan',
          accessCode: res.token_b64,
        });
        setCopied(false);
      } else if (action === 'reject' && issuedCode?.key === item.key) {
        setIssuedCode(null);
      }
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses permintaan.', 'error');
    } finally {
      setBusyKey(null);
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
    ? `Kode Akses ${issuedCode.label} SecureReport (${issuedCode.ticketCode}) untuk ${issuedCode.requesterUsername}:\n\n${issuedCode.accessCode}`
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
            className="border-b-2 border-brand px-5 sm:px-7 py-5 bg-brand-soft/70 space-y-3.5 overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-editorial font-bold text-base text-ink">
                <KeyRound className="w-5 h-5 text-brand" />
                <span>
                  Kode Akses Sementara ({issuedCode.ticketCode}) — {issuedCode.label}
                </span>
              </div>
              <span className="text-xs font-semibold text-brand">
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Kode Tersalin' : 'Salin Kode Akses'}</span>
              </motion.button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7]"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Kirim via WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(
                  `Kode Akses ${issuedCode.ticketCode}`
                )}&body=${encodeURIComponent(shareText)}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-ink hover:bg-slate-50"
              >
                <Mail className="w-3.5 h-3.5 text-brand" /> Kirim via Email
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Bleed Flat Hairline List */}
      <div className="w-full flex-1 bg-white">
        {loading ? (
          <SkeletonTable rows={3} />
        ) : items.length === 0 ? (
          <div className="p-14 text-center">
            <Inbox className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-ink">Belum Ada Permintaan Masuk</div>
            <p className="text-xs text-ink-muted mt-1">
              Permintaan akses dari pengguna lain maupun petugas untuk dokumen tambahan akan muncul
              di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item, idx) => (
              <StaggerRow
                key={item.key}
                index={idx}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-sm text-ink">
                    {item.kind === 'supplement' ? (
                      <FilePlus2 className="w-4 h-4 text-brand shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-brand shrink-0" />
                    )}
                    <span className="font-telemetry text-brand">{item.ticket_code}</span>
                    <span className="text-slate-300">|</span>
                    <span className="truncate">{item.title}</span>
                    {item.kind === 'supplement' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-soft text-brand border border-brand-border">
                        Dokumen Tambahan • Petugas
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted mt-1 ml-6">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-brand" /> Peminta:{' '}
                      <strong className="text-ink">{item.requester_username}</strong>
                    </span>
                    {item.subtitle && (
                      <>
                        <span>•</span>
                        <span>{item.subtitle}</span>
                      </>
                    )}
                    <span>•</span>
                    <span>Diajukan: {item.created_at}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ShareStatusBadge status={item.status} />

                  {item.status === 'pending' && (
                    <>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleAction(item, 'approve')}
                        disabled={busyKey === item.key}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60 cursor-pointer"
                      >
                        {busyKey === item.key ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Setujui & Buat Kode</span>
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setConfirmTarget(item)}
                        disabled={busyKey === item.key}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FEF2F2] border border-[#FCA5A5] text-[#DC2626] hover:bg-[#DC2626] hover:text-white cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Tolak
                      </motion.button>
                    </>
                  )}

                  {item.status === 'approved' && (
                    <>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => handleAction(item, 'reissue')}
                        disabled={busyKey === item.key}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-brand-border text-brand hover:bg-brand-soft cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Buat Kode Baru
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setConfirmTarget(item)}
                        disabled={busyKey === item.key}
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
        title={confirmTarget?.status === 'approved' ? 'Cabut Akses?' : 'Tolak Permintaan Akses?'}
        description={
          confirmTarget?.status === 'approved'
            ? `Akses milik ${confirmTarget.requester_username} untuk ${confirmTarget.ticket_code} akan langsung dihentikan dan kode akses lama tidak dapat digunakan lagi.`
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
