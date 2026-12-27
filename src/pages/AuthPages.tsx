import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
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
  return (
    <div className="min-h-screen flex flex-col bg-[#F3F1E9] text-[#171D19] dark:bg-[#0F1412] dark:text-[#ECEAE2]">
      <header className="border-b border-[#DDD9CD] dark:border-[#27322D]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-[#171D19] dark:text-[#ECEAE2] whitespace-nowrap shrink-0"
          >
            FinSight
          </Link>
          <Link
            to="/"
            className="text-sm font-medium text-[#525C55] hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:text-[#ECEAE2] whitespace-nowrap shrink-0"
          >
            Back to website
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
              {title}
            </h1>
            <p className="text-sm text-[#525C55] dark:text-[#A2ACA5]">{subtitle}</p>
          </div>

          <div className="rounded-lg border border-[#DDD9CD] bg-[#FFFFFF] p-6 dark:border-[#27322D] dark:bg-[#161D1A]">
            {children}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525C55] dark:text-[#A2ACA5]">
            <span>
              {footerPrompt}{' '}
              <Link
                to={footerLinkTo}
                className="font-medium text-[#245C46] hover:underline dark:text-[#6EE7B7]"
              >
                {footerLinkText}
              </Link>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#245C46] dark:text-[#6EE7B7]" />
              Read-only AWS posture
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const [email, setEmail] = React.useState('elena.vance@acme-cloud.io');
  const [password, setPassword] = React.useState('FinSightDemo!2026');
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const { signIn, enterDemoMode, isMockMode } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get('redirect') || '/app/overview';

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
            className="rounded-md border border-[#B91C1C]/40 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#2B1517] dark:text-[#FCA5A5]"
          >
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="login-email" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
            Work email
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="engineer@company.com"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="login-password" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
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
              className="pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#525C55] hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:text-[#ECEAE2] cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <Button type="submit" disabled={submitting} className="w-full justify-center">
          <Lock className="h-3.5 w-3.5" />
          <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
        </Button>

        {isMockMode ? (
          <>
            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-[#EAE6DA] dark:border-[#27322D]" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="bg-[#FFFFFF] px-2 text-[#525C55] dark:bg-[#161D1A] dark:text-[#A2ACA5]">
                  or inspect with illustrative demo data
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleExploreDemo}
              className="w-full justify-center"
            >
              <span>Explore Demo Workstation</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </>
        ) : (
          <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5] leading-relaxed">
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
            className="rounded-md border border-[#B91C1C]/40 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#2B1517] dark:text-[#FCA5A5]"
          >
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="signup-name" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
            Full name
          </label>
          <Input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Elena Vance"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-email" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
            Work email
          </label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="elena@company.com"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-role" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
            Engineering role
          </label>
          <Input
            id="signup-role"
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Platform / FinOps Engineer"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-password" className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
            Password
          </label>
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            required
          />
        </div>

        <Button type="submit" disabled={submitting} className="w-full justify-center">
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
          <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5] leading-relaxed">
            Self-service signup is disabled in server-connected mode. Sign in with your workspace credentials on the Sign In page.
          </p>
        )}
      </form>
    </AuthShell>
  );
}
