import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { UploadCloud, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface FileDropzoneProps {
  id: string;
  label: string;
  hint: string;
  accept: string;
  icon: LucideIcon;
  file: File | null;
  onChange: (file: File | null) => void;
  maxSizeMb?: number;
}

function inferDefaultMaxSizeMb(accept: string): number {
  const lower = accept.toLowerCase();
  if (lower.includes('.mp4') || lower.includes('video')) return 50;
  if (lower.includes('.pdf')) return 15;
  return 5;
}

function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const nameLower = file.name.toLowerCase();
  const typeLower = (file.type || '').toLowerCase();
  return tokens.some((tok) => {
    if (tok.startsWith('.')) return nameLower.endsWith(tok);
    if (tok.endsWith('/*')) return typeLower.startsWith(tok.slice(0, -1));
    return typeLower === tok;
  });
}

export function FileDropzone({
  id,
  label,
  hint,
  accept,
  icon: Icon,
  file,
  onChange,
  maxSizeMb,
}: FileDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const effectiveMaxMb = maxSizeMb ?? inferDefaultMaxSizeMb(accept);

  useEffect(() => {
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setThumbUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setThumbUrl(null);
  }, [file]);

  const validateAndSelect = (candidate: File | null) => {
    if (!candidate) {
      setValidationError(null);
      onChange(null);
      return;
    }
    if (!matchesAccept(candidate, accept)) {
      setValidationError(`Format berkas tidak sesuai. Hanya menerima ${accept.toUpperCase()}.`);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (candidate.size === 0) {
      setValidationError('Berkas tidak boleh kosong (0 byte).');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    if (candidate.size > effectiveMaxMb * 1024 * 1024) {
      setValidationError(`Ukuran berkas melebihi batas maksimum ${effectiveMaxMb} MB.`);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setValidationError(null);
    onChange(candidate);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) validateAndSelect(dropped);
  };

  const formatSize = (bytes: number) => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <motion.div
      animate={{ scale: dragging ? 1.02 : 1 }}
      transition={SPRING_SNAPPY}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`relative rounded-xl border-2 border-dashed p-4 transition-colors flex flex-col items-center justify-center text-center min-h-[154px] ${
        dragging
          ? 'border-[#1D4ED8] bg-[#EFF6FF]'
          : file
            ? 'border-[#059669]/60 bg-[#ECFDF5]/40'
            : 'border-slate-300 bg-slate-50/70 hover:border-[#1D4ED8] hover:bg-[#EFF6FF]/40'
      }`}
    >
      {file && (
        <motion.button
          type="button"
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          whileTap={{ scale: 0.9 }}
          onClick={(e) => {
            e.stopPropagation();
            onChange(null);
            if (inputRef.current) inputRef.current.value = '';
          }}
          title="Hapus berkas"
          className="absolute top-2.5 right-2.5 z-10 p-1 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-[#DC2626] hover:border-[#FCA5A5] cursor-pointer shadow-xs"
        >
          <X className="w-3.5 h-3.5" />
        </motion.button>
      )}

      <label
        htmlFor={id}
        className="w-full h-full flex flex-col items-center justify-center cursor-pointer"
      >
        {thumbUrl ? (
          <motion.img
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            src={thumbUrl}
            alt="Pratinjau"
            className="h-16 w-24 object-cover rounded-lg border border-[#A7F3D0] shadow-xs mb-2 bg-white"
          />
        ) : (
          <motion.div
            key={file ? 'filled' : 'empty'}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={SPRING_SNAPPY}
            className={`w-10 h-10 rounded-xl flex items-center justify-center mb-2.5 ${
              file ? 'bg-[#D1FAE5] text-[#059669]' : 'bg-[#EFF6FF] text-[#1D4ED8]'
            }`}
          >
            {file ? <CheckCircle2 className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
          </motion.div>
        )}

        <div className="text-xs font-bold text-[#0B0F19]">{label}</div>
        <div className="text-[11px] text-[#475569] mt-0.5">{hint}</div>

        {file ? (
          <div className="mt-2.5 px-2.5 py-1 rounded-md bg-white border border-[#A7F3D0] text-[11px] text-[#059669] font-semibold max-w-full truncate">
            {file.name} ({formatSize(file.size)})
          </div>
        ) : (
          <div className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] text-[#1D4ED8] font-semibold">
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Seret berkas atau klik</span>
          </div>
        )}

        {validationError && (
          <div className="mt-2 px-2.5 py-1.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#991B1B] font-medium inline-flex items-center gap-1.5 max-w-full">
            <AlertCircle className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
            <span className="truncate">{validationError}</span>
          </div>
        )}

        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => validateAndSelect(e.target.files?.[0] || null)}
        />
      </label>
    </motion.div>
  );
}
