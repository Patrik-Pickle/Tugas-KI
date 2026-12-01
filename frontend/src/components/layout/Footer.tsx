import { ShieldCheck, Lock } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="w-full px-5 sm:px-8 lg:px-10 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
          <div>
            <div className="font-editorial font-bold text-sm text-[#0B0F19]">
              SecureReport : Sistem Pengaduan & Pelindungan Pelapor
            </div>
            <div className="text-xs text-[#475569]">
              Kepatuhan Penuh UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#475569]">
          <Lock className="w-3.5 h-3.5 text-[#059669]" />
          <span>Kerahasiaan Identitas & Bukti Terjaga Sepenuhnya</span>
        </div>
      </div>
    </footer>
  );
}
