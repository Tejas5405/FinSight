import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Calculator, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { FinSightMark } from '../components/shared/FinSightMark';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

function AuthShell({
  title,
  subtitle,
  children,
  footerPrompt,
  footerLinkText,
  footerLinkTo,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footerPrompt: string;
  footerLinkText: string;
  footerLinkTo: string;
}) {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col bg-fs-canvas text-fs-ink">
      <header className="border-b border-fs-border bg-fs-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal rounded"
          >
            <FinSightMark className="h-7 w-7" />
            <span className="font-display text-[15px] font-semibold tracking-tight text-fs-ink">
              FinSight
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="h-8 w-8"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Link
              to="/"
              className="text-xs font-medium text-fs-ink-muted hover:text-fs-ink transition-colors whitespace-nowrap shrink-0"
            >
              Back to website
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6 sm:py-14">
        <div className="grid w-full max-w-[920px] grid-cols-1 overflow-hidden rounded-xl border border-fs-border bg-fs-surface lg:grid-cols-12">
          {/* Authority Left Panel (Midnight Navy) */}
          <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[#111C2E] fs-grid-pattern p-8 text-[#EDF3FA] border-r border-[#293B51]">
            <div className="space-y-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A7E8D5]">
                AWS FinOps Control Room
              </p>
              <h2 className="font-display text-2xl font-semibold tracking-tight leading-snug text-white">
                Financial precision with read-only infrastructure trust.
              </h2>
              <p className="text-xs leading-relaxed text-[#A2B1C3]">
                Inspect deterministic savings calculations, CloudWatch utilization evidence, and human-reviewed remediation plans without granting AWS write access.
              </p>
            </div>

            <div className="space-y-3 border-t border-[#293B51] pt-5 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#3CCBC0] mt-0.5" />
                <div>
                  <p className="font-medium text-[#EDF3FA]">Read-Only IAM Posture</p>
                  <p className="text-[11px] text-[#A2B1C3]">Zero automatic AWS infrastructure modifications.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Calculator className="h-4 w-4 shrink-0 text-[#6B9FF0] mt-0.5" />
                <div>
                  <p className="font-medium text-[#EDF3FA]">Deterministic Pricing Math</p>
                  <p className="text-[11px] text-[#A2B1C3]">AI explains evidence; it never invents dollar figures.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Form Right Panel */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
                {title}
              </h1>
              <p className="text-xs sm:text-sm text-fs-ink-muted">{subtitle}</p>
            </div>

            <div>{children}</div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-fs-border-subtle pt-4 text-xs text-fs-ink-muted">
              <span>
                {footerPrompt}{' '}
                <Link
                  to={footerLinkTo}
                  className="font-medium text-fs-teal-deep hover:underline dark:text-fs-teal"
                >
                  {footerLinkText}
                </Link>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                <ShieldCheck className="h-3.5 w-3.5 text-fs-teal-deep dark:text-fs-teal" />
                Read-only AWS posture
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const { signIn, enterDemoMode, isMockMode } = useAuth();
  const [email, setEmail] = React.useState(isMockMode ? 'elena.vance@acme-cloud.io' : '');
  const [password, setPassword] = React.useState(isMockMode ? 'FinSightDemo!2026' : '');
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect') || '';
  const redirectTarget =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.includes('\\')
      ? rawRedirect
      : '/app/overview';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExploreDemo = () => {
    enterDemoMode();
    navigate(redirectTarget, { replace: true });
  };

  return (
    <AuthShell
      title="Sign in to FinSight"
      subtitle="Access your AWS FinOps findings, scan comparisons, cost trends, and human-reviewed remediation plans."
      footerPrompt="Need a workspace?"
      footerLinkText="Get started"
      footerLinkTo="/signup"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-md border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical"
          >
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="login-email" className="text-xs font-medium text-fs-ink">
            Work email
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="engineer@company.com"
            className="h-10"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="login-password" className="text-xs font-medium text-fs-ink">
            Password
          </label>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="h-10 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fs-ink-muted hover:text-fs-ink cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <Button type="submit" disabled={submitting} className="w-full justify-center h-10">
          <Lock className="h-3.5 w-3.5" />
          <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
        </Button>

        {isMockMode ? (
          <>
            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-fs-border-subtle" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="bg-fs-surface px-2.5 text-fs-ink-muted">
                  or inspect with illustrative demo data
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleExploreDemo}
              className="w-full justify-center h-10"
            >
              <span>Explore Demo Workstation</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>

            <p className="text-[11px] text-fs-ink-muted leading-relaxed">
              Portfolio preview uses deterministic demo data in browser memory. No live AWS account or real credentials are required.
            </p>
          </>
        ) : (
          <p className="text-[11px] text-fs-ink-muted leading-relaxed">
            Connected to FinSight FastAPI backend using HTTP-only session cookies.
          </p>
        )}
      </form>
    </AuthShell>
  );
}

export function SignupPage() {
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState('Cloud FinOps Engineer');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const { signUp, enterDemoMode, isMockMode } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signUp({ fullName, email, password, role });
      navigate('/app/overview', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your FinSight workspace"
      subtitle="Analyze AWS expenditure with read-only IAM blueprints and deterministic savings math."
      footerPrompt="Already have an account?"
      footerLinkText="Sign in"
      footerLinkTo="/login"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-md border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical"
          >
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="signup-name" className="text-xs font-medium text-fs-ink">
            Full name
          </label>
          <Input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Elena Vance"
            className="h-10"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-email" className="text-xs font-medium text-fs-ink">
            Work email
          </label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="elena@company.com"
            className="h-10"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-role" className="text-xs font-medium text-fs-ink">
            Engineering role
          </label>
          <Input
            id="signup-role"
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Platform / FinOps Engineer"
            className="h-10"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-password" className="text-xs font-medium text-fs-ink">
            Password
          </label>
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            className="h-10"
            required
          />
        </div>

        <Button type="submit" disabled={submitting} className="w-full justify-center h-10">
          <span>{submitting ? 'Creating workspace...' : 'Get Started'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>

        {isMockMode ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              enterDemoMode();
              navigate('/app/overview');
            }}
            className="w-full justify-center text-xs"
          >
            Skip registration and open demo workspace
          </Button>
        ) : (
          <p className="text-[11px] text-fs-ink-muted leading-relaxed">
            Self-service signup is disabled in server-connected mode. Sign in with your workspace credentials on the Sign In page.
          </p>
        )}
      </form>
    </AuthShell>
  );
}
