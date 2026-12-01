import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import {
  FilePlus2,
  History,
  Search,
  Inbox,
  KeyRound,
  FileCheck2,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import type { SidebarNavItem } from '../../components/layout/AppShell';
import { apiJson } from '../../lib/api';
import type { IncomingRequest, IncomingSupplementRequest } from '../../lib/types';

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  '/pelapor/buat-laporan': {
    title: 'Buat Laporan Baru',
    subtitle: 'Portal Pelapor Pengaduan',
  },
  '/pelapor/riwayat': {
    title: 'Riwayat Laporan Saya',
    subtitle: 'Portal Pelapor Pengaduan',
  },
  '/pelapor/berbagi/minta-akses': {
    title: 'Jelajah & Minta Akses',
    subtitle: 'Berbagi Akses Laporan',
  },
  '/pelapor/berbagi/permintaan-masuk': {
    title: 'Permintaan Akses Masuk',
    subtitle: 'Berbagi Akses Laporan',
  },
  '/pelapor/berbagi/klaim-akses': {
    title: 'Status & Buka Laporan Terbagi',
    subtitle: 'Berbagi Akses Laporan',
  },
  '/pelapor/tanda-tangan-pdf': {
    title: 'Pengesahan & Cek Keaslian PDF',
    subtitle: 'Keaslian Dokumen Resmi',
  },
};

export function PelaporLayout() {
  const location = useLocation();
  const [pendingIncoming, setPendingIncoming] = useState(0);

  useEffect(() => {
    Promise.all([
      apiJson<{ requests: IncomingRequest[] }>('/api/sharing/incoming').catch(() => ({
        requests: [] as IncomingRequest[],
      })),
      apiJson<{ requests: IncomingSupplementRequest[] }>('/api/sharing/supplements/incoming').catch(
        () => ({ requests: [] as IncomingSupplementRequest[] })
      ),
    ]).then(([r1, r2]) => {
      const c1 = (r1.requests || []).filter((r) => r.status === 'pending').length;
      const c2 = (r2.requests || []).filter((r) => r.status === 'pending').length;
      setPendingIncoming(c1 + c2);
    });
  }, [location.pathname]);

  const navItems: SidebarNavItem[] = [
    { to: '/pelapor/buat-laporan', label: 'Buat Laporan', icon: FilePlus2 },
    { to: '/pelapor/riwayat', label: 'Riwayat Laporan', icon: History },
    { to: '/pelapor/berbagi/minta-akses', label: 'Minta Akses', icon: Search },
    {
      to: '/pelapor/berbagi/permintaan-masuk',
      label: 'Permintaan Masuk',
      icon: Inbox,
      badgeCount: pendingIncoming,
    },
    { to: '/pelapor/berbagi/klaim-akses', label: 'Status & Klaim Akses', icon: KeyRound },
    { to: '/pelapor/tanda-tangan-pdf', label: 'Pengesahan Dokumen PDF', icon: FileCheck2 },
  ];

  const meta = PAGE_META[location.pathname] || {
    title: 'Portal Pelapor',
    subtitle: 'SecureReport',
  };

  return (
    <AppShell portalTitle={meta.title} portalSubtitle={meta.subtitle} navItems={navItems}>
      <Outlet />
    </AppShell>
  );
}
