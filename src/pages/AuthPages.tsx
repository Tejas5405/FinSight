import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Calculator, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { FinSightMark } from '../components/shared/FinSightMark';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';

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
      <a href="#main-content" className="fs-skip-link">
        Skip to main content
      </a>
      <header className="border-b border-fs-border bg-fs-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt"
          >
            <FinSightMark className="h-6 w-6" />
            <span className="font-display text-[16px] font-bold tracking-[-0.03em] text-fs-cobalt dark:text-fs-ink">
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

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6 sm:py-14 focus:outline-none"
      >
        <div className="fs-page-appear grid w-full max-w-[960px] grid-cols-1 overflow-hidden rounded-none border border-fs-guide-strong bg-fs-surface lg:grid-cols-12">
          {/* Authority Left Panel (Architectural Cobalt Blueprint) */}
          <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[#0755B5] dark:bg-[#0A3E82] fs-grid-pattern p-8 text-[#F4F2E8] border-r border-fs-guide-strong">
            <div className="space-y-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F4F2E8]/75">
                AWS FinOps Control Room
              </p>
              <h2 className="font-display text-2xl font-medium tracking-[-0.025em] leading-snug text-[#F4F2E8]">
                Financial precision with read-only infrastructure trust.
              </h2>
              <p className="text-xs leading-relaxed text-[#F4F2E8]/85">
                Inspect deterministic savings calculations, CloudWatch utilization evidence, and human-reviewed remediation plans without granting AWS write access.
              </p>
            </div>

            <div className="space-y-3 border-t border-dashed border-[#F4F2E8]/35 pt-5 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#F4F2E8] mt-0.5" />
                <div>
                  <p className="font-medium text-[#F4F2E8]">Read-Only IAM Posture</p>
                  <p className="text-[11px] text-[#F4F2E8]/75">Zero automatic AWS infrastructure modifications.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Calculator className="h-4 w-4 shrink-0 text-[#F4F2E8] mt-0.5" />
                <div>
                  <p className="font-medium text-[#F4F2E8]">Deterministic Pricing Math</p>
                  <p className="text-[11px] text-[#F4F2E8]/75">AI explains evidence; it never invents dollar figures.</p>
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
  const { signIn, signInWithGoogle, completeMfaLogin, enterDemoMode, isMockMode } = useAuth();
  const [email, setEmail] = React.useState(isMockMode ? 'elena.vance@acme-cloud.io' : '');
  const [password, setPassword] = React.useState(isMockMode ? 'FinSightDemo!2026' : '');
  const [totpCode, setTotpCode] = React.useState('');
  const [mfaToken, setMfaToken] = React.useState<string | null>(null);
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
      if (mfaToken) {
        await completeMfaLogin(mfaToken, totpCode);
        navigate(redirectTarget, { replace: true });
        return;
      }
      const result = await signIn(email, password, totpCode || undefined);
      if (result?.mfaRequired) {
        if (!result.mfaToken) {
          throw new Error('MFA is required, but the server did not return a challenge token.');
        }
        setMfaToken(result.mfaToken);
        return;
      }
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

  const handleGoogleCredential = React.useCallback(
    async (credential: string) => {
      setError(null);
      setSubmitting(true);
      try {
        const result = await signInWithGoogle(credential);
        if (result?.mfaRequired && result.mfaToken) {
          setMfaToken(result.mfaToken);
          return;
        }
        navigate(redirectTarget, { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      } finally {
        setSubmitting(false);
      }
    },
    [navigate, redirectTarget, signInWithGoogle]
  );

  let submitLabel = 'Sign In';
  if (submitting) {
    submitLabel = 'Signing in...';
  } else if (mfaToken) {
    submitLabel = 'Verify code';
  }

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
            className="rounded-none border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical"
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

        {mfaToken ? (
          <div className="space-y-1.5">
            <label htmlFor="login-totp" className="text-xs font-medium text-fs-ink">
              Authenticator code
            </label>
            <Input
              id="login-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="6-digit code"
              className="h-10"
              required
            />
          </div>
        ) : null}

        <div className={`space-y-1.5 ${mfaToken ? 'hidden' : ''}`}>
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
              required={!mfaToken}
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

        <Button type="submit" disabled={submitting} className="mx-auto flex h-10 w-full max-w-[400px] justify-center">
          <Lock className="h-3.5 w-3.5" />
          <span>{submitLabel}</span>
        </Button>

        {!isMockMode && !mfaToken ? (
          <GoogleSignInButton
            mode="signin"
            disabled={submitting}
            isMockMode={isMockMode}
            onCredential={handleGoogleCredential}
          />
        ) : null}

        {!isMockMode && (
          <p className="text-[11px] text-fs-ink-muted">
            <Link to="/forgot-password" className="font-medium text-fs-teal-deep hover:underline dark:text-fs-teal">
              Forgot password?
            </Link>
          </p>
        )}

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

function signupSubmitLabel(submitting: boolean, mfaPending: boolean): string {
  if (submitting) return 'Creating workspace...';
  if (mfaPending) return 'Verify code';
  return 'Get Started';
}

export function SignupPage() {
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState('Cloud FinOps Engineer');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState('');
  const [mfaToken, setMfaToken] = React.useState<string | null>(null);

  const { signUp, signInWithGoogle, completeMfaLogin, enterDemoMode, isMockMode } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mfaToken) {
        await completeMfaLogin(mfaToken, totpCode);
        navigate('/app/overview', { replace: true });
        return;
      }
      await signUp({ fullName, email, password, role });
      navigate('/app/overview', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleCredential = React.useCallback(
    async (credential: string) => {
      setError(null);
      setSubmitting(true);
      try {
        const result = await signInWithGoogle(credential);
        if (result?.mfaRequired && result.mfaToken) {
          setMfaToken(result.mfaToken);
          return;
        }
        navigate('/app/overview', { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      } finally {
        setSubmitting(false);
      }
    },
    [navigate, signInWithGoogle]
  );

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
            className="rounded-none border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical"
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

        {mfaToken ? (
          <div className="space-y-1.5">
            <label htmlFor="signup-totp" className="text-xs font-medium text-fs-ink">
              Authenticator code
            </label>
            <Input
              id="signup-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="6-digit code"
              className="h-10"
              required
            />
          </div>
        ) : (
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
        )}

        <Button type="submit" disabled={submitting} className="mx-auto flex h-10 w-full max-w-[400px] justify-center">
          <span>{signupSubmitLabel(submitting, Boolean(mfaToken))}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>

        {!isMockMode && !mfaToken ? (
          <GoogleSignInButton
            mode="signup"
            disabled={submitting}
            isMockMode={isMockMode}
            onCredential={handleGoogleCredential}
          />
        ) : null}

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
            Creates a FinSight workspace account on the connected API and signs you in with an HTTP-only session cookie.
          </p>
        )}
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [devToken, setDevToken] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const { finSightApi } = await import('../api');
      if (!finSightApi.requestPasswordReset) {
        throw new Error('Password reset is not available in demo mode.');
      }
      const res = await finSightApi.requestPasswordReset(email.trim().toLowerCase());
      setMessage(res.detail);
      setDevToken(res.devResetToken ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request a password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email for your FinSight account. In development, the API logs the reset token."
      footerPrompt="Remembered your password?"
      footerLinkText="Sign in"
      footerLinkTo="/login"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-md border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-md border border-fs-border bg-fs-surface-subtle px-3 py-2 text-xs text-fs-ink">
            {message}
            {devToken ? (
              <p className="mt-2 font-mono break-all">
                Development token:{' '}
                <Link to={`/reset-password?token=${encodeURIComponent(devToken)}`} className="text-fs-teal-deep underline dark:text-fs-teal">
                  continue to reset
                </Link>
              </p>
            ) : null}
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="reset-email" className="text-xs font-medium text-fs-ink">
            Work email
          </label>
          <Input
            id="reset-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10"
            required
          />
        </div>
        <Button type="submit" disabled={submitting} className="w-full justify-center h-10">
          {submitting ? 'Sending...' : 'Send reset link'}
        </Button>
      </form>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = React.useState(searchParams.get('token') ?? '');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { finSightApi } = await import('../api');
      if (!finSightApi.confirmPasswordReset) {
        throw new Error('Password reset is not available in demo mode.');
      }
      const res = await finSightApi.confirmPasswordReset(token.trim(), password);
      setMessage(res.detail);
      window.setTimeout(() => navigate('/login', { replace: true }), 800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Paste the reset token from the development email log, then set a new password."
      footerPrompt="Need a new token?"
      footerLinkText="Request reset"
      footerLinkTo="/forgot-password"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-md border border-fs-critical/35 bg-fs-critical-soft px-3 py-2 text-xs text-fs-critical">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-md border border-fs-border bg-fs-surface-subtle px-3 py-2 text-xs text-fs-ink">
            {message}
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="reset-token" className="text-xs font-medium text-fs-ink">
            Reset token
          </label>
          <Input
            id="reset-token"
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="h-10"
            required
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="reset-password" className="text-xs font-medium text-fs-ink">
            New password
          </label>
          <Input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10"
            required
          />
        </div>
        <Button type="submit" disabled={submitting} className="w-full justify-center h-10">
          {submitting ? 'Updating...' : 'Update password'}
        </Button>
      </form>
    </AuthShell>
  );
}
