import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { LayoutDashboard, FileCheck2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import type { SidebarNavItem } from '../../components/layout/AppShell';
import { apiJson } from '../../lib/api';
import type { InvestigatorStats } from '../../lib/types';

export function InvestigatorLayout() {
  const location = useLocation();
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    apiJson<{ stats: InvestigatorStats }>('/api/investigator/reports')
      .then((res) => setPendingCount(res.stats?.pending || 0))
      .catch(() => {});
  }, [location.pathname]);

  const navItems: SidebarNavItem[] = [
    {
      to: '/investigator',
      label: 'Daftar Laporan Masuk',
      icon: LayoutDashboard,
      badgeCount: pendingCount,
      end: true,
    },
    {
      to: '/investigator/verifikasi-pdf',
      label: 'Cek & Sahkan Dokumen PDF',
      icon: FileCheck2,
    },
  ];

  const isDetail = location.pathname.startsWith('/investigator/kasus/');
  const isVerify = location.pathname.startsWith('/investigator/verifikasi-pdf');

  const title = isDetail
    ? 'Detail Pemeriksaan Laporan'
    : isVerify
      ? 'Pengesahan & Cek Keaslian Dokumen PDF'
      : 'Dashboard Laporan Masuk';

  const subtitle = 'Portal Petugas Pemeriksa';

  return (
    <AppShell portalTitle={title} portalSubtitle={subtitle} navItems={navItems}>
      <Outlet />
    </AppShell>
  );
}
