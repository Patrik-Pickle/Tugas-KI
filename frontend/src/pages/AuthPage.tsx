import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShieldCheck,
  Lock,
  UserPlus,
  LogIn,
  ShieldAlert,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiJson } from '../lib/api';
import type { UserProfile } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SPRING_SNAPPY } from '../components/ui/MotionPrimitives';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const initialPortal = searchParams.get('portal') === 'investigator' ? 'investigator' : 'pelapor';

  const [portal, setPortal] = useState<'pelapor' | 'investigator'>(initialPortal);
  const [pelaporMode, setPelaporMode] = useState<'login' | 'register'>('login');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { setUser } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError('Harap lengkapi username dan kata sandi Anda.');
      return;
    }

    if (portal === 'pelapor' && pelaporMode === 'register') {
      if (password.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    }

    setLoading(true);
    try {
      if (portal === 'pelapor' && pelaporMode === 'register') {
        const res = await apiJson<{ user: UserProfile }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ username: username.trim(), password }),
        });
        setUser(res.user);
        notify('Akun pelapor berhasil didaftarkan. Selamat datang!', 'success');
        navigate('/pelapor/buat-laporan');
      } else {
        const res = await apiJson<{ user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username: username.trim(), password, portal }),
        });
        setUser(res.user);
        notify(`Selamat datang kembali, ${res.user.username}.`, 'success');
        navigate(res.user.role === 'investigator' ? '/investigator' : '/pelapor/buat-laporan');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proses masuk gagal. Periksa kembali data Anda.');
    } finally {
      setLoading(false);
    }
  };

  return (
    /* True Full-Viewport Edge-to-Edge Split Screen (Soft Slate Grid Left + White Grid Right) */
    <div className="w-full min-h-[calc(100vh-4rem)] grid grid-cols-1 lg:grid-cols-12">
      {/* Left 5 Cols: Full-Bleed Soft Slate Gray Column */}
      <div className="lg:col-span-5 bg-[#F1F5F9] border-b lg:border-b-0 lg:border-r border-slate-200 px-8 sm:px-12 lg:px-14 py-12 lg:py-16 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#1D4ED8] mb-4">
            <ShieldCheck className="w-4 h-4" />
            <span>Jaminan Pelindungan Pelapor</span>
          </div>
          <h2 className="font-editorial text-3xl sm:text-4xl font-bold text-[#0F172A] leading-tight">
            Keamanan dan Privasi Anda adalah Prioritas Utama.
          </h2>
          <p className="text-sm text-[#475569] leading-relaxed mt-4 max-w-md">
            Setiap laporan dan berkas bukti yang Anda kirimkan langsung diamankan secara otomatis
            oleh sistem dan hanya dapat ditangani oleh petugas resmi.
          </p>

          <div className="mt-10 space-y-4 max-w-md">
            {[
              'Identitas pelapor dilindungi penuh dan tidak dipublikasikan.',
              'Seluruh berkas bukti tersimpan aman serta terjaga keasliannya.',
              'Pantau perkembangan laporan secara langsung hingga putusan akhir.',
            ].map((line) => (
              <div key={line} className="flex items-start gap-3 text-xs sm:text-sm text-[#334155]">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{line}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 pt-5 border-t border-slate-300/70 text-xs text-[#475569]">
          Payung Hukum:{' '}
          <strong className="text-[#0F172A]">
            UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi
          </strong>
        </div>
      </div>

      {/* Right 7 Cols: Full-Height Clean White Canvas */}
      <div className="lg:col-span-7 bg-white px-6 sm:px-12 lg:px-16 py-12 lg:py-16 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-md"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1D4ED8] uppercase tracking-wider mb-2">
            <Lock className="w-4 h-4" />
            <span>Akses Portal Aman</span>
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#0B0F19]">
            Masuk ke SecureReport
          </h1>
          <p className="text-xs sm:text-sm text-[#475569] mt-1.5 mb-7">
            Pilih portal sesuai peran Anda untuk melanjutkan.
          </p>

          {/* Sliding Portal Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 mb-6">
            {[
              { id: 'pelapor' as const, label: 'Portal Pelapor', activeColor: 'text-[#1D4ED8]' },
              { id: 'investigator' as const, label: 'Portal Petugas', activeColor: 'text-[#059669]' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPortal(p.id);
                  setError(null);
                }}
                className={`relative py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  portal === p.id ? p.activeColor : 'text-[#475569] hover:text-[#0B0F19]'
                }`}
              >
                {portal === p.id && (
                  <motion.div
                    layoutId="auth-portal-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-white shadow-xs"
                  />
                )}
                <span className="relative z-10">{p.label}</span>
              </button>
            ))}
          </div>

          {portal === 'pelapor' && (
            <div className="flex gap-6 border-b border-slate-200 mb-6">
              {[
                { id: 'login' as const, label: 'Masuk Akun' },
                { id: 'register' as const, label: 'Daftar Akun Baru' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setPelaporMode(m.id);
                    setError(null);
                  }}
                  className={`relative pb-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    pelaporMode === m.id ? 'text-[#1D4ED8]' : 'text-[#475569] hover:text-[#0B0F19]'
                  }`}
                >
                  {m.label}
                  {pelaporMode === m.id && (
                    <motion.div
                      layoutId="auth-mode-line"
                      transition={SPRING_SNAPPY}
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1D4ED8] rounded-full"
                    />
                  )}
                </button>
              ))}
            </div>
          )}

          {portal === 'investigator' && (
            <div className="mb-5 border-l-4 border-[#059669] bg-[#ECFDF5]/70 px-4 py-3 rounded-r-lg text-xs text-[#065F46] flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#059669] shrink-0" />
              <span>
                <strong>Akses Terbatas:</strong> Khusus petugas pemeriksa resmi yang berwenang.
              </span>
            </div>
          )}

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mb-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                <span>{error}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">
                {portal === 'investigator' ? 'ID Petugas' : 'Username Pelapor'}
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  portal === 'investigator' ? 'Masukkan ID petugas...' : 'Masukkan username Anda...'
                }
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">Kata Sandi</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    pelaporMode === 'register' && portal === 'pelapor'
                      ? 'Minimal 6 karakter...'
                      : 'Masukkan kata sandi...'
                  }
                  className="w-full pl-4 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-[#0B0F19] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {portal === 'pelapor' && pelaporMode === 'register' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <label className="block text-xs font-semibold text-[#0B0F19] mb-1.5">
                    Konfirmasi Kata Sandi
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi..."
                      className="w-full pl-4 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-[#0B0F19] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#DBEAFE]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((s) => !s)}
                      aria-label={
                        showConfirm
                          ? 'Sembunyikan konfirmasi kata sandi'
                          : 'Tampilkan konfirmasi kata sandi'
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-[#0B0F19] cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              whileTap={{ scale: 0.985 }}
              type="submit"
              disabled={loading}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : portal === 'pelapor' && pelaporMode === 'register' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>
                {portal === 'investigator'
                  ? 'Masuk ke Portal Pemeriksa'
                  : pelaporMode === 'register'
                    ? 'Daftar & Masuk Sekarang'
                    : 'Masuk ke Ruang Pengaduan'}
              </span>
            </motion.button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
