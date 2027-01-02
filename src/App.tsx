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
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FinSightApiError } from './api/client';
import { Button } from './components/ui/button';
import { ThemeProvider } from './hooks/useTheme';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { AccountProvider } from './hooks/useFinSightQueries';
import { AppLayout } from './layouts/AppLayout';

const LandingPage = React.lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const LoginPage = React.lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.LoginPage }))
);
const SignupPage = React.lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.SignupPage }))
);
const ForgotPasswordPage = React.lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = React.lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage }))
);
const DocsPage = React.lazy(() =>
  import('./pages/PlaceholderPages').then((m) => ({ default: m.DocsPage }))
);
const PrivacyPolicyPage = React.lazy(() =>
  import('./pages/PlaceholderPages').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsOfServicePage = React.lazy(() =>
  import('./pages/PlaceholderPages').then((m) => ({ default: m.TermsOfServicePage }))
);
const OverviewPage = React.lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const FindingsPage = React.lazy(() =>
  import('./pages/FindingsPage').then((m) => ({ default: m.FindingsPage }))
);
const FindingDetailPage = React.lazy(() =>
  import('./pages/FindingDetailPage').then((m) => ({ default: m.FindingDetailPage }))
);
const ScansPage = React.lazy(() =>
  import('./pages/ScansPage').then((m) => ({ default: m.ScansPage }))
);
const ScanDetailPage = React.lazy(() =>
  import('./pages/ScanDetailPage').then((m) => ({ default: m.ScanDetailPage }))
);
const CostsPage = React.lazy(() =>
  import('./pages/CostsPage').then((m) => ({ default: m.CostsPage }))
);
const RemediationPage = React.lazy(() =>
  import('./pages/RemediationPage').then((m) => ({ default: m.RemediationPage }))
);
const SettingsPage = React.lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const NotFoundPage = React.lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

function RouteLoadingFallback({ fullScreen = false }: { fullScreen?: boolean }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={
        fullScreen
          ? 'min-h-screen flex items-center justify-center bg-fs-canvas px-6'
          : 'flex min-h-[320px] items-center justify-center rounded-none border border-fs-border bg-fs-surface px-6'
      }
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <div
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-fs-border border-t-fs-teal-deep dark:border-t-fs-teal"
        />
        <p className="font-mono text-xs text-fs-ink-muted">Loading FinSight view...</p>
      </div>
    </div>
  );
}

function renderLazyRoute(element: React.ReactNode, fullScreen = false) {
  return (
    <React.Suspense fallback={<RouteLoadingFallback fullScreen={fullScreen} />}>
      {element}
    </React.Suspense>
  );
}

const NON_RETRYABLE_CODES = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_ERROR',
  'HTTP_401',
  'HTTP_403',
  'HTTP_404',
  'HTTP_409',
  'HTTP_422',
]);

function handleGlobalApiError(error: unknown) {
  if (
    error instanceof FinSightApiError &&
    (error.code === 'UNAUTHORIZED' || error.code === 'HTTP_401') &&
    typeof window !== 'undefined'
  ) {
    window.dispatchEvent(new CustomEvent('finsight:unauthorized'));
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleGlobalApiError }),
  mutationCache: new MutationCache({ onError: handleGlobalApiError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error instanceof FinSightApiError && NON_RETRYABLE_CODES.has(error.code)) {
          return false;
        }
        return failureCount < 1;
      },
      refetchOnWindowFocus: false,
    },
  },
});

function RequireAuth() {
  const { isAuthenticated, isLoading, authError, retryAuth } = useAuth();
  const location = useLocation();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-fs-canvas text-sm text-fs-ink-muted">
        Verifying session...
      </div>
    );
  }
  if (!isAuthenticated && authError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-fs-canvas p-6">
        <div
          role="alert"
          className="w-full max-w-md rounded-none border border-fs-critical/30 bg-fs-surface p-6 text-center space-y-3"
        >
          <h1 className="font-display text-lg font-semibold text-fs-ink">
            Unable to reach FinSight API
          </h1>
          <p className="text-xs text-fs-ink-muted leading-relaxed">{authError}</p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button size="sm" onClick={retryAuth}>
              Retry Connection
            </Button>
          </div>
        </div>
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
                <Route path="/" element={renderLazyRoute(<LandingPage />, true)} />

                {/* Public Documentation & Placeholder Legal Routes */}
                <Route path="/docs" element={renderLazyRoute(<DocsPage />, true)} />
                <Route
                  path="/legal/privacy"
                  element={renderLazyRoute(<PrivacyPolicyPage />, true)}
                />
                <Route
                  path="/legal/terms"
                  element={renderLazyRoute(<TermsOfServicePage />, true)}
                />

                {/* Authentication Routes */}
                <Route path="/login" element={renderLazyRoute(<LoginPage />, true)} />
                <Route path="/signup" element={renderLazyRoute(<SignupPage />, true)} />
                <Route path="/forgot-password" element={renderLazyRoute(<ForgotPasswordPage />, true)} />
                <Route path="/reset-password" element={renderLazyRoute(<ResetPasswordPage />, true)} />

                {/* Protected Application Routes */}
                <Route element={<RequireAuth />}>
                  <Route path="/app" element={<AppLayout />}>
                    <Route index element={<Navigate to="/app/overview" replace />} />
                    <Route path="overview" element={renderLazyRoute(<OverviewPage />)} />
                    <Route path="findings" element={renderLazyRoute(<FindingsPage />)} />
                    <Route
                      path="findings/:id"
                      element={renderLazyRoute(<FindingDetailPage />)}
                    />
                    <Route path="scans" element={renderLazyRoute(<ScansPage />)} />
                    <Route path="scans/:id" element={renderLazyRoute(<ScanDetailPage />)} />
                    <Route path="costs" element={renderLazyRoute(<CostsPage />)} />
                    <Route path="remediation" element={renderLazyRoute(<RemediationPage />)} />
                    <Route path="settings" element={renderLazyRoute(<SettingsPage />)} />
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

                <Route path="*" element={renderLazyRoute(<NotFoundPage />, true)} />
              </Routes>
            </BrowserRouter>
          </AccountProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
