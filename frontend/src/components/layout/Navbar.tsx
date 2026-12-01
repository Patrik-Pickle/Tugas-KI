import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, ShieldAlert, LogOut, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="w-full px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="w-9 h-9 rounded-lg bg-brand text-white flex items-center justify-center group-hover:bg-brand-hover transition-colors">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <div className="font-editorial font-bold text-lg text-ink tracking-tight">
              SecureReport
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-ink-muted">
              Layanan Pengaduan Aman
            </div>
          </div>
        </Link>

        {!user ? (
          <nav className="flex items-center gap-2 sm:gap-3">
            <a
              href="/#keunggulan"
              className="hidden md:inline-block text-xs font-semibold text-ink-muted hover:text-brand px-2.5 py-1.5 transition-colors"
            >
              Perlindungan
            </a>
            <a
              href="/#alur-pelaporan"
              className="hidden md:inline-block text-xs font-semibold text-ink-muted hover:text-brand px-2.5 py-1.5 transition-colors"
            >
              Cara Melapor
            </a>
            <Link
              to="/auth?portal=investigator"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-white border border-[#CBD5E1] text-ink hover:bg-[#F8FAFC] transition-colors"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-brand" />
              <span className="hidden sm:inline">Portal Petugas</span>
            </Link>
            <Link
              to="/auth?portal=pelapor"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold bg-brand text-white hover:bg-brand-hover transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Buat Laporan</span>
            </Link>
          </nav>
        ) : (
          <div className="flex items-center gap-2.5">
            <Link
              to={user.role === 'investigator' ? '/investigator' : '/pelapor/buat-laporan'}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold bg-brand text-white hover:bg-brand-hover transition-colors"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Buka Ruang Kerja ({user.username})</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold bg-white border border-[#E2E8F0] text-ink-muted hover:text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
