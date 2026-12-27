import * as React from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './hooks/useTheme';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { AccountProvider } from './hooks/useFinSightQueries';
import { AppLayout } from './layouts/AppLayout';
import { LandingPage } from './pages/LandingPage';
import { LoginPage, SignupPage } from './pages/AuthPages';
import { DocsPage, PrivacyPolicyPage, TermsOfServicePage } from './pages/PlaceholderPages';
import { OverviewPage } from './pages/OverviewPage';
import { FindingsPage } from './pages/FindingsPage';
import { FindingDetailPage } from './pages/FindingDetailPage';
import { ScansPage } from './pages/ScansPage';
import { ScanDetailPage } from './pages/ScanDetailPage';
import { CostsPage } from './pages/CostsPage';
import { RemediationPage } from './pages/RemediationPage';
import { SettingsPage } from './pages/SettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F1E9] text-sm text-[#525C55] dark:bg-[#0F1412] dark:text-[#A2ACA5]">
        Verifying session...
      </div>
    );
  }
  if (!isAuthenticated) {
    const target = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(target)}`} replace />;
  }
  return <Outlet />;
}

function LegacyFindingRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `/app/findings/${id}` : '/app/findings'} replace />;
}

function LegacyScanRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `/app/scans/${id}` : '/app/scans'} replace />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <AccountProvider>
            <BrowserRouter>
              <Routes>
                {/* Public Marketing Landing Page */}
                <Route path="/" element={<LandingPage />} />

                {/* Public Documentation & Placeholder Legal Routes */}
                <Route path="/docs" element={<DocsPage />} />
                <Route path="/legal/privacy" element={<PrivacyPolicyPage />} />
                <Route path="/legal/terms" element={<TermsOfServicePage />} />

                {/* Authentication Routes */}
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />

                {/* Protected Application Routes */}
                <Route element={<RequireAuth />}>
                  <Route path="/app" element={<AppLayout />}>
                    <Route index element={<Navigate to="/app/overview" replace />} />
                    <Route path="overview" element={<OverviewPage />} />
                    <Route path="findings" element={<FindingsPage />} />
                    <Route path="findings/:id" element={<FindingDetailPage />} />
                    <Route path="scans" element={<ScansPage />} />
                    <Route path="scans/:id" element={<ScanDetailPage />} />
                    <Route path="costs" element={<CostsPage />} />
                    <Route path="remediation" element={<RemediationPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                  </Route>
                </Route>

                {/* Backward-compatible route redirects */}
                <Route path="/overview" element={<Navigate to="/app/overview" replace />} />
                <Route path="/findings" element={<Navigate to="/app/findings" replace />} />
                <Route path="/findings/:id" element={<LegacyFindingRedirect />} />
                <Route path="/scans" element={<Navigate to="/app/scans" replace />} />
                <Route path="/scans/:id" element={<LegacyScanRedirect />} />
                <Route path="/costs" element={<Navigate to="/app/costs" replace />} />
                <Route path="/remediation" element={<Navigate to="/app/remediation" replace />} />
                <Route path="/settings" element={<Navigate to="/app/settings" replace />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </AccountProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
