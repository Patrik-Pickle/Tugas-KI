import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { PelaporLayout } from './pages/pelapor/PelaporLayout';
import { CreateReportTab } from './pages/pelapor/CreateReportTab';
import { MyReportsTab } from './pages/pelapor/MyReportsTab';
import { RequestAccessTab } from './pages/pelapor/RequestAccessTab';
import { IncomingRequestsTab } from './pages/pelapor/IncomingRequestsTab';
import { OutgoingClaimTab } from './pages/pelapor/OutgoingClaimTab';
import { InvestigatorLayout } from './pages/investigator/InvestigatorLayout';
import { InvestigatorDashboard } from './pages/investigator/InvestigatorDashboard';
import { CaseDetailPage } from './pages/investigator/CaseDetailPage';
import { PdfSignatureWorkspace } from './pages/shared/PdfSignatureWorkspace';

function PublicLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar />
      <main className="flex-1 w-full">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function AuthLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar />
      <main className="flex-1 w-full flex">
        <Outlet />
      </main>
    </div>
  );
}

function ProtectedRoute({
  role,
  children,
}: {
  role: 'pelapor' | 'investigator';
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-sm text-[#475569] bg-[#F8FAFC]">
        <Loader2 className="w-5 h-5 text-[#1D4ED8] animate-spin" />
        <span>Memuat ruang kerja Anda...</span>
      </div>
    );
  }
  if (!user) {
    return <Navigate to={`/auth?portal=${role}`} replace />;
  }
  if (user.role !== role) {
    return (
      <Navigate
        to={user.role === 'investigator' ? '/investigator' : '/pelapor/buat-laporan'}
        replace
      />
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      {/* Public Landing Page */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
      </Route>

      {/* Full-Viewport Split Auth Portal (No Footer Gap) */}
      <Route element={<AuthLayout />}>
        <Route path="/auth" element={<AuthPage />} />
      </Route>

      {/* Portal Pelapor (Full-Width Sidebar AppShell) */}
      <Route
        path="/pelapor"
        element={
          <ProtectedRoute role="pelapor">
            <PelaporLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="buat-laporan" replace />} />
        <Route path="buat-laporan" element={<CreateReportTab />} />
        <Route path="riwayat" element={<MyReportsTab />} />
        <Route path="berbagi/minta-akses" element={<RequestAccessTab />} />
        <Route path="berbagi/permintaan-masuk" element={<IncomingRequestsTab />} />
        <Route path="berbagi/klaim-akses" element={<OutgoingClaimTab />} />
        <Route path="tanda-tangan-pdf" element={<PdfSignatureWorkspace />} />
      </Route>

      {/* Portal Investigator (Full-Width Sidebar AppShell) */}
      <Route
        path="/investigator"
        element={
          <ProtectedRoute role="investigator">
            <InvestigatorLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<InvestigatorDashboard />} />
        <Route path="kasus/:id" element={<CaseDetailPage />} />
        <Route path="verifikasi-pdf" element={<PdfSignatureWorkspace />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
