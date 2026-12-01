import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Search,
  FolderSearch,
  Eye,
  X,
  User,
  Clock,
  CheckCircle2,
  Loader2,
  ArrowRight,
  AlertCircle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { apiJson } from '../../lib/api';
import type { CaseDetail, InvestigatorReportSummary, InvestigatorStats } from '../../lib/types';
import { useToast } from '../../context/ToastContext';
import { StatusBadge } from '../../components/ui/Badges';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { SPRING_SNAPPY } from '../../components/ui/MotionPrimitives';
import { CustomSelect, statusDotClass } from '../../components/ui/CustomSelect';
import { useOverlayControls } from '../../hooks/useOverlayControls';

type SortKey = 'ticket_code' | 'title' | 'status' | 'created_at';

export function InvestigatorDashboard() {
  const { notify } = useToast();
  const [reports, setReports] = useState<InvestigatorReportSummary[]>([]);
  const [stats, setStats] = useState<InvestigatorStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const searchRef = useRef<HTMLInputElement>(null);

  // Quick-Peek Slide-Over Drawer state
  const [peekReport, setPeekReport] = useState<InvestigatorReportSummary | null>(null);
  const [peekDetail, setPeekDetail] = useState<CaseDetail | null>(null);
  const [peekChrono, setPeekChrono] = useState<string | null>(null);
  const [peekLoading, setPeekLoading] = useState(false);
  const [peekError, setPeekError] = useState<string | null>(null);
  const [statusChoices, setStatusChoices] = useState<string[]>([]);
  const [quickStatus, setQuickStatus] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const peekAbortRef = useRef<AbortController | null>(null);
  const peekReqSeqRef = useRef(0);

  const closeQuickPeek = () => {
    peekAbortRef.current?.abort();
    peekAbortRef.current = null;
    setPeekReport(null);
  };

  useOverlayControls(Boolean(peekReport), closeQuickPeek);

  useEffect(() => {
    return () => {
      peekAbortRef.current?.abort();
    };
  }, []);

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

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'created_at' ? 'desc' : 'asc');
    }
  };

  const loadReports = () => {
    apiJson<{ reports: InvestigatorReportSummary[]; stats: InvestigatorStats }>(
      '/api/investigator/reports'
    )
      .then((res) => {
        setReports(res.reports || []);
        setStats(res.stats || null);
      })
      .catch((err) => {
        notify(
          err instanceof Error ? err.message : 'Gagal memuat daftar laporan investigasi.',
          'error'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadReports();
    apiJson<{ status_choices: string[] }>('/api/investigator/meta')
      .then((m) => setStatusChoices(m.status_choices || []))
      .catch(() => {});
  }, []);

  const openQuickPeek = (rep: InvestigatorReportSummary) => {
    peekAbortRef.current?.abort();
    const controller = new AbortController();
    peekAbortRef.current = controller;
    const reqSeq = ++peekReqSeqRef.current;

    setPeekReport(rep);
    setPeekDetail(null);
    setPeekChrono(null);
    setPeekError(null);
    setQuickStatus(rep.status);
    setPeekLoading(true);

    Promise.all([
      apiJson<CaseDetail>(`/api/investigator/reports/${rep.id}`, {
        signal: controller.signal,
      }),
      apiJson<{ chronology: string }>(`/api/investigator/reports/${rep.id}/decrypt-chronology`, {
        method: 'POST',
        signal: controller.signal,
      }).catch((e) => {
        if (controller.signal.aborted) throw e;
        return { error: e instanceof Error ? e.message : 'Kronologi tidak dapat dibuka.' };
      }),
    ])
      .then(([d, chronoRes]) => {
        if (controller.signal.aborted || reqSeq !== peekReqSeqRef.current) return;
        setPeekDetail(d);
        setQuickStatus(d.disposition.status);
        if ('chronology' in chronoRes) {
          setPeekChrono(chronoRes.chronology);
        } else {
          setPeekError(chronoRes.error);
        }
      })
      .catch(() => {
        if (controller.signal.aborted || reqSeq !== peekReqSeqRef.current) return;
        setPeekError('Gagal memuat ringkasan laporan.');
      })
      .finally(() => {
        if (!controller.signal.aborted && reqSeq === peekReqSeqRef.current) {
          setPeekLoading(false);
        }
      });
  };

  const handleQuickStatusSave = async () => {
    if (!peekReport || !peekDetail) return;
    setQuickSaving(true);
    try {
      await apiJson(`/api/investigator/reports/${peekReport.id}/disposition`, {
        method: 'PUT',
        body: JSON.stringify({
          status: quickStatus,
          notes: peekDetail.disposition.notes || '',
          decision_number: peekDetail.disposition.decision_number || '',
          verdict_category: peekDetail.disposition.verdict_category || '',
        }),
      });
      notify(`Status ${peekReport.ticket_code} diperbarui menjadi "${quickStatus}".`, 'success');
      setPeekReport((prev) => (prev ? { ...prev, status: quickStatus } : prev));
      loadReports();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui status.', 'error');
    } finally {
      setQuickSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = reports.filter((r) => {
      const matchStatus = statusFilter === 'ALL' || r.status === statusFilter;
      const matchQuery =
        !q ||
        r.ticket_code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.reporter.toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
    return [...list].sort((a, b) => {
      const cmp = String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [reports, query, statusFilter, sortKey, sortDir]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-40" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#1D4ED8]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#1D4ED8]" />
    );
  };

  const metrics = stats
    ? [
        { label: 'Semua Laporan', val: stats.total_reports, filter: 'ALL', dot: 'bg-[#1D4ED8]' },
        {
          label: 'Menunggu Telaah',
          val: stats.pending,
          filter: 'Menunggu Penelaahan',
          dot: 'bg-[#D97706]',
        },
        {
          label: 'Dalam Investigasi',
          val: stats.investigating,
          filter: 'Dalam Proses Investigasi',
          dot: 'bg-[#2563EB]',
        },
        {
          label: 'Perlu Bukti',
          val: stats.need_evidence,
          filter: 'Perlu Bukti Tambahan',
          dot: 'bg-[#EA580C]',
        },
        {
          label: 'Selesai',
          val: stats.completed,
          filter: 'Laporan Selesai & Ditindaklanjuti',
          dot: 'bg-[#059669]',
        },
      ]
    : [];

  return (
    <>
      {/* Full-Bleed Edge-to-Edge Surface: Metric Ribbon + Search Toolbar + Table */}
      <div className="w-full flex-1 flex flex-col bg-white">
        {/* 1. Unified Interactive Metric Ribbon */}
        {metrics.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 border-b border-slate-200/80 bg-white">
            {metrics.map((m) => {
              const active = statusFilter === m.filter;
              return (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => setStatusFilter(m.filter)}
                  className={`relative px-5 py-4 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[#EFF6FF]/50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[#475569]">
                    <span className={`w-2 h-2 rounded-full ${m.dot}`} />
                    <span>{m.label}</span>
                  </div>
                  <div className="font-telemetry font-bold text-2xl text-[#0B0F19] mt-1">
                    {m.val}
                  </div>
                  {active && (
                    <motion.div
                      layoutId="kpi-underline"
                      transition={SPRING_SNAPPY}
                      className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#1D4ED8]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* 2. Integrated Search Bar */}
        <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-xl">
            <Search className="w-4 h-4 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nomor tiket, judul laporan, atau username pelapor..."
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
          <div className="text-xs text-[#475569]">
            Klik baris untuk <strong>Pratinjau Cepat</strong> •{' '}
            <strong className="text-[#0B0F19]">{filtered.length}</strong> laporan tampil
          </div>
        </div>

        {/* 3. Full-Width Clean Table */}
        {loading ? (
          <SkeletonTable rows={5} />
        ) : filtered.length === 0 ? (
          <div className="p-14 text-center text-sm text-[#475569]">
            Tidak ada laporan yang cocok dengan pencarian atau filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-white border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={() => toggleSort('ticket_code')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0B0F19] cursor-pointer"
                    >
                      <span>Nomor Tiket</span>
                      {renderSortIcon('ticket_code')}
                    </button>
                  </th>
                  <th className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={() => toggleSort('title')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0B0F19] cursor-pointer"
                    >
                      <span>Judul Laporan</span>
                      {renderSortIcon('title')}
                    </button>
                  </th>
                  <th className="py-3.5 px-5">Pelapor</th>
                  <th className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0B0F19] cursor-pointer"
                    >
                      <span>Status Penanganan</span>
                      {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={() => toggleSort('created_at')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0B0F19] cursor-pointer"
                    >
                      <span>Waktu Masuk</span>
                      {renderSortIcon('created_at')}
                    </button>
                  </th>
                  <th className="py-3.5 px-5 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((r) => {
                  const isSelected = peekReport?.id === r.id;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => openQuickPeek(r)}
                      className={`transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#EFF6FF]/70' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-4 px-5 font-telemetry font-semibold text-[#1D4ED8] whitespace-nowrap">
                        {r.ticket_code}
                      </td>
                      <td className="py-4 px-5 font-semibold text-[#0B0F19] max-w-md truncate">
                        {r.title}
                      </td>
                      <td className="py-4 px-5 text-[#475569] whitespace-nowrap">{r.reporter}</td>
                      <td className="py-4 px-5">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="py-4 px-5 font-telemetry text-[#475569] whitespace-nowrap">
                        {r.created_at}
                      </td>
                      <td
                        className="py-4 px-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            type="button"
                            onClick={() => openQuickPeek(r)}
                            title="Pratinjau Cepat"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-[#475569] hover:text-[#1D4ED8] hover:border-[#BFDBFE] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Intip</span>
                          </motion.button>
                          <Link
                            to={`/investigator/kasus/${r.id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors"
                          >
                            <FolderSearch className="w-3.5 h-3.5" />
                            <span>Periksa</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick-Peek Slide-Over Drawer (Rendered via Portal at Root) */}
      {createPortal(
        <AnimatePresence>
          {peekReport && (
            <div className="fixed inset-0 z-50 flex justify-end">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={closeQuickPeek}
                className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
              />
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={SPRING_SNAPPY}
                className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
              >
                {/* Drawer Header */}
                <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-telemetry text-xs font-bold text-[#1D4ED8]">
                      {peekReport.ticket_code}
                    </div>
                    <h3 className="font-editorial text-base font-bold text-[#0B0F19] truncate mt-0.5">
                      {peekReport.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeQuickPeek}
                    className="p-1.5 rounded-lg text-[#475569] hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Drawer Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 text-xs text-[#475569]">
                    <div className="flex items-center gap-4">
                      <span className="inline-flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        <strong className="text-[#0B0F19]">{peekReport.reporter}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        <span>{peekReport.created_at}</span>
                      </span>
                    </div>
                    <StatusBadge status={peekReport.status} />
                  </div>

                  {/* Chronology preview */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                      Ringkasan Kronologi
                    </div>
                    {peekLoading ? (
                      <div className="space-y-2 animate-pulse">
                        <div className="h-3.5 bg-slate-200 rounded w-full" />
                        <div className="h-3.5 bg-slate-100 rounded w-5/6" />
                        <div className="h-3.5 bg-slate-100 rounded w-2/3" />
                      </div>
                    ) : peekError ? (
                      <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3 text-xs text-[#991B1B] flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                        <span>{peekError}</span>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 text-xs sm:text-sm text-[#0B0F19] whitespace-pre-wrap leading-relaxed">
                        {peekChrono}
                      </div>
                    )}
                  </div>

                  {/* Quick Status Triage */}
                  {!peekLoading && peekDetail && (
                    <div className="pt-4 border-t border-slate-200 space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                        Ubah Status Cepat
                      </div>
                      <div className="flex gap-2 items-center">
                        <div className="flex-1 min-w-0">
                          <CustomSelect
                            value={quickStatus}
                            onChange={setQuickStatus}
                            ariaLabel="Ubah Status Cepat"
                            options={statusChoices.map((s) => ({
                              value: s,
                              label: s,
                              dotClass: statusDotClass(s),
                            }))}
                          />
                        </div>
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={handleQuickStatusSave}
                          disabled={quickSaving}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#059669] text-white hover:bg-[#047857] disabled:opacity-60 cursor-pointer"
                        >
                          {quickSaving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>Simpan</span>
                        </motion.button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Drawer Footer */}
                <div className="p-5 border-t border-slate-200 bg-slate-50/70">
                  <Link
                    to={`/investigator/kasus/${peekReport.id}`}
                    onClick={() => setPeekReport(null)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors"
                  >
                    <span>Buka Pemeriksaan Penuh (Berkas Bukti & Putusan)</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
