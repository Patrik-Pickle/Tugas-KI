import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  IdCard,
  FileText,
  Video,
  Download,
  ShieldAlert,
  ZoomIn,
  X,
  RefreshCw,
} from 'lucide-react';
import { apiBlob } from '../../lib/api';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { useOverlayControls } from '../../hooks/useOverlayControls';

type TabKey = 'ktp' | 'doc' | 'video';

interface LoadedFile {
  url: string;
  filename: string;
}

interface EvidencePreviewerProps {
  ktpUrl: string;
  docUrl: string;
  videoUrl: string;
}

const DEFAULT_FILENAMES: Record<TabKey, string> = {
  ktp: 'scan_ktp.jpg',
  doc: 'dokumen_bukti.pdf',
  video: 'video_bukti.mp4',
};

export function EvidencePreviewer({ ktpUrl, docUrl, videoUrl }: EvidencePreviewerProps) {
  const uid = useId();
  const [files, setFiles] = useState<Partial<Record<TabKey, LoadedFile>>>({});
  const [loadingTab, setLoadingTab] = useState<Partial<Record<TabKey, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<TabKey, string>>>({});
  const [activeTab, setActiveTab] = useState<TabKey>('ktp');
  const [zoomOpen, setZoomOpen] = useState(false);

  const createdUrlsRef = useRef<string[]>([]);
  const inflightRef = useRef<Partial<Record<TabKey, AbortController>>>({});
  const loadedRef = useRef<Partial<Record<TabKey, LoadedFile>>>({});

  useOverlayControls(zoomOpen, () => setZoomOpen(false));

  const urlForTab = useCallback(
    (tab: TabKey) => (tab === 'ktp' ? ktpUrl : tab === 'doc' ? docUrl : videoUrl),
    [ktpUrl, docUrl, videoUrl]
  );

  // Reset cached files and revoke object URLs when source URLs change or unmount
  useEffect(() => {
    setFiles({});
    setErrors({});
    setLoadingTab({});
    setActiveTab('ktp');
    loadedRef.current = {};

    return () => {
      Object.values(inflightRef.current).forEach((c) => c?.abort());
      inflightRef.current = {};
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      createdUrlsRef.current = [];
    };
  }, [ktpUrl, docUrl, videoUrl]);

  const fetchTab = useCallback(
    async (tab: TabKey, force = false) => {
      if (!force && loadedRef.current[tab]) return;

      inflightRef.current[tab]?.abort();
      const controller = new AbortController();
      inflightRef.current[tab] = controller;

      setLoadingTab((prev) => ({ ...prev, [tab]: true }));
      setErrors((prev) => {
        const next = { ...prev };
        delete next[tab];
        return next;
      });

      try {
        const res = await apiBlob(urlForTab(tab), { signal: controller.signal });
        if (controller.signal.aborted) return;

        const objectUrl = URL.createObjectURL(res.blob);
        createdUrlsRef.current.push(objectUrl);
        const loaded: LoadedFile = {
          url: objectUrl,
          filename: res.headers.get('X-Original-Filename') || DEFAULT_FILENAMES[tab],
        };
        loadedRef.current[tab] = loaded;
        setFiles((prev) => ({ ...prev, [tab]: loaded }));
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrors((prev) => ({
          ...prev,
          [tab]: err instanceof Error ? err.message : 'Gagal memuat berkas lampiran.',
        }));
      } finally {
        if (!controller.signal.aborted) {
          setLoadingTab((prev) => ({ ...prev, [tab]: false }));
        }
      }
    },
    [urlForTab]
  );

  // Lazy-load ONLY the currently active tab
  useEffect(() => {
    fetchTab(activeTab);
  }, [activeTab, fetchTab]);

  const tabs: { id: TabKey; label: string; icon: typeof IdCard }[] = [
    { id: 'ktp', label: 'Scan KTP', icon: IdCard },
    { id: 'doc', label: 'Dokumen PDF', icon: FileText },
    { id: 'video', label: 'Rekaman Video', icon: Video },
  ];

  const currentTabMeta = tabs.find((t) => t.id === activeTab)!;
  const currentFile = files[activeTab];
  const isCurrentLoading = Boolean(loadingTab[activeTab]) && !currentFile;
  const currentError = errors[activeTab];
  const ktp = files.ktp;
  const doc = files.doc;
  const video = files.video;

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white overflow-hidden">
      {/* Sliding Tab Header */}
      <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/60">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === t.id ? 'text-[#0B0F19]' : 'text-[#475569] hover:text-[#0B0F19]'
              }`}
            >
              {activeTab === t.id && (
                <motion.div
                  layoutId={`evidence-tab-${uid}`}
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-md bg-white shadow-xs"
                />
              )}
              <t.icon className="w-3.5 h-3.5 relative z-10 text-[#1D4ED8]" />
              <span className="relative z-10">{t.label}</span>
            </button>
          ))}
        </div>

        {currentFile && (
          <motion.a
            whileTap={{ scale: 0.97 }}
            href={currentFile.url}
            download={currentFile.filename}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-[#0B0F19] hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-[#1D4ED8]" /> Unduh {currentTabMeta.label}
          </motion.a>
        )}
      </div>

      {/* Animated Preview Surface */}
      <div className="p-4 bg-slate-50/40">
        {isCurrentLoading ? (
          <div className="h-80 rounded-xl bg-slate-100 animate-pulse flex items-center justify-center text-xs text-[#475569]">
            Memuat {currentTabMeta.label.toLowerCase()}...
          </div>
        ) : currentError ? (
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 flex items-start justify-between gap-3 text-[#991B1B]">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <div className="font-bold text-sm text-[#DC2626] mb-0.5">
                  Berkas Tidak Dapat Dibuka
                </div>
                {currentError}
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchTab(activeTab, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#FECACA] text-[#991B1B] hover:bg-red-50 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Coba Lagi
            </button>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              {activeTab === 'ktp' && ktp && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="group relative rounded-lg overflow-hidden border border-slate-200 bg-white cursor-zoom-in"
                  >
                    <img
                      src={ktp.url}
                      alt="Scan KTP Pelapor"
                      className="max-h-[430px] object-contain transition-transform duration-200 group-hover:scale-[1.01]"
                    />
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19]/80 text-white text-[11px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity">
                      <ZoomIn className="w-3.5 h-3.5" /> Perbesar Gambar
                    </span>
                  </button>
                </div>
              )}

              {activeTab === 'doc' && doc && (
                <iframe
                  src={doc.url}
                  title="Pratinjau Dokumen PDF"
                  className="w-full h-[540px] rounded-lg border border-slate-200 bg-white"
                />
              )}

              {activeTab === 'video' && video && (
                <div className="rounded-lg overflow-hidden bg-slate-900 flex justify-center">
                  <video src={video.url} controls className="w-full max-h-[470px]" />
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {/* Fullscreen KTP Lightbox Zoom */}
      {createPortal(
        <AnimatePresence>
          {zoomOpen && ktp && (
            <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-8">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setZoomOpen(false)}
                className="fixed inset-0 bg-black/80 backdrop-blur-sm cursor-zoom-out"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={SPRING_SNAPPY}
                className="relative z-10 max-w-5xl max-h-[90vh] flex flex-col items-center gap-3"
              >
                <div className="w-full flex items-center justify-between text-white text-xs">
                  <span className="font-semibold truncate">{ktp.filename}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={ktp.url}
                      download={ktp.filename}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" /> Unduh
                    </a>
                    <button
                      type="button"
                      onClick={() => setZoomOpen(false)}
                      className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <img
                  src={ktp.url}
                  alt="Perbesaran Scan KTP"
                  className="max-h-[82vh] max-w-full object-contain rounded-xl shadow-2xl bg-white"
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}
