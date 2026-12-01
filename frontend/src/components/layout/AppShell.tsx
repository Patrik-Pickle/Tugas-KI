import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShieldCheck,
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { useOverlayControls } from '../../hooks/useOverlayControls';

export interface SidebarNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
  end?: boolean;
}

interface AppShellProps {
  portalTitle: string;
  portalSubtitle: string;
  navItems: SidebarNavItem[];
  topAction?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  portalTitle,
  portalSubtitle,
  navItems,
  topAction,
  children,
}: AppShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useOverlayControls(mobileOpen, () => setMobileOpen(false));

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const renderNavContent = (isCompact: boolean, idSuffix: string) => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200/80 shrink-0">
        <Link to="/" className="flex items-center gap-2.5 min-w-0 group">
          <motion.div
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.96 }}
            className="w-9 h-9 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-xs"
          >
            <ShieldCheck className="w-5 h-5" />
          </motion.div>
          {!isCompact && (
            <div className="leading-tight truncate">
              <div className="font-editorial font-bold text-base text-[#0B0F19]">SecureReport</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#475569]">
                Layanan Pengaduan
              </div>
            </div>
          )}
        </Link>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Ciutkan Sidebar"
            className="hidden lg:inline-flex p-1.5 rounded-md text-[#475569] hover:bg-slate-100 hover:text-[#0B0F19] transition-colors cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {isCompact && (
        <div className="px-3 pt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Perluas Sidebar"
            className="p-2 rounded-md text-[#475569] hover:bg-slate-100 hover:text-[#0B0F19] transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Links with Shared Sliding Pill */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {!isCompact && (
          <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Menu Utama
          </div>
        )}
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setMobileOpen(false)}
            title={isCompact ? item.label : undefined}
            className={({ isActive }) =>
              `relative flex items-center ${
                isCompact ? 'justify-center px-2' : 'justify-between px-3'
              } py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                isActive ? 'text-white' : 'text-[#475569] hover:text-[#0B0F19] hover:bg-slate-100/80'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.div
                    layoutId={`sidebar-pill-${idSuffix}`}
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#1D4ED8] shadow-xs"
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <item.icon className="w-4 h-4 shrink-0" />
                  {!isCompact && <span className="truncate">{item.label}</span>}
                </div>
                {!isCompact && item.badgeCount !== undefined && item.badgeCount > 0 && (
                  <span
                    className={`relative z-10 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-[#EFF6FF] text-[#1D4ED8]'
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-slate-200/80 space-y-2 shrink-0 bg-slate-50/70">
        {!isCompact && user && (
          <div className="px-2 py-1.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#0B0F19] truncate">{user.username}</div>
              <div className="text-[10px] text-[#059669] font-semibold">
                {user.role === 'investigator' ? 'Petugas Pemeriksa' : 'Akun Pelapor'}
              </div>
            </div>
          </div>
        )}
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={handleLogout}
          title="Keluar"
          className={`w-full flex items-center ${
            isCompact ? 'justify-center' : 'justify-center gap-2'
          } px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-[#475569] hover:text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] transition-colors cursor-pointer`}
        >
          <LogOut className="w-3.5 h-3.5" />
          {!isCompact && <span>Keluar Akun</span>}
        </motion.button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full flex bg-white">
      {/* Desktop Persistent Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 74 : 256 }}
        transition={SPRING_SNAPPY}
        className="hidden lg:flex flex-col shrink-0 bg-slate-50/70 border-r border-slate-200 sticky top-0 h-screen overflow-hidden"
      >
        {renderNavContent(collapsed, 'desktop')}
      </motion.aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={SPRING_SNAPPY}
              className="relative w-72 max-w-[82vw] bg-white h-full shadow-2xl z-10 flex flex-col"
            >
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="absolute top-4 right-3 p-1.5 rounded-md text-[#475569] hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              {renderNavContent(false, 'mobile')}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Fluid Full-Bleed Edge-to-Edge Main Area */}
      <div className="flex-1 min-w-0 flex flex-col bg-white">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-5 sm:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-md border border-slate-200 text-[#0B0F19] hover:bg-slate-50 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0 flex items-baseline gap-2.5">
              <h1 className="font-editorial text-base sm:text-lg font-bold text-[#0B0F19] truncate">
                {portalTitle}
              </h1>
              <span className="hidden sm:inline text-xs font-medium text-slate-400">
                / {portalSubtitle}
              </span>
            </div>
          </div>
          {topAction && <div className="shrink-0">{topAction}</div>}
        </header>

        <motion.main
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          className="flex-1 w-full flex flex-col"
        >
          {children}
        </motion.main>

        <footer className="border-t border-slate-200 bg-slate-50/50 px-5 sm:px-7 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
          <span>SecureReport : Layanan Pengaduan & Pelindungan Pelapor</span>
          <span>Dilindungi UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi</span>
        </footer>
      </div>
    </div>
  );
}
