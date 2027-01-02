import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileText, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { FinSightMark } from '../components/shared/FinSightMark';
import {
  isValidDocSlug,
  MarkdownDocViewer,
  TECHNICAL_DOCS,
  type DocSlug,
} from '../components/docs/MarkdownDocViewer';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { cn } from '../lib/utils';

function PublicPageLayout({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-fs-canvas text-fs-ink">
      <a href="#main-content" className="fs-skip-link">
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 border-b border-fs-border bg-fs-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-[1100px] items-center justify-between px-5 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap">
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
              to="/login"
              className="text-xs font-medium text-fs-ink-muted hover:text-fs-ink transition-colors whitespace-nowrap"
            >
              Sign in
            </Link>
            <Button asChild size="sm">
              <Link to="/signup">Get started</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="fs-page-appear mx-auto max-w-[1100px] px-5 py-12 sm:px-8 space-y-8 focus:outline-none">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-fs-teal-deep hover:underline dark:text-fs-teal"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to public website
          </Link>
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.12em] text-fs-teal-deep dark:text-fs-teal">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-fs-ink">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-fs-ink-muted leading-relaxed">{subtitle}</p>
        </div>

        {children}
      </main>
    </div>
  );
}

export function DocsPage() {
  const { enterDemoMode } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramDoc = searchParams.get('doc');
  const activeSlug: DocSlug | null = isValidDocSlug(paramDoc) ? paramDoc : null;
  const activeDoc = activeSlug
    ? TECHNICAL_DOCS.find((entry) => entry.slug === activeSlug) ?? null
    : null;

  const openDoc = (slug: DocSlug) => {
    setSearchParams({ doc: slug }, { replace: false });
  };

  const closeDoc = () => {
    setSearchParams({}, { replace: false });
  };

  return (
    <PublicPageLayout
      eyebrow="FinSight Technical Documentation"
      title="Deterministic FinOps Architecture & Read-Only Guardrails"
      subtitle="Reference documentation for FinSight's deterministic savings formulas, STS AssumeRole read-only architecture, FastAPI backend endpoints, and AI boundary rules."
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>1. Deterministic Savings Engine</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-fs-ink-muted leading-relaxed">
            <p>
              All estimated monthly savings derive exclusively from documented AWS regional unit rates multiplied by a standardized 730-hour month (or observed volume GiB capacity).
            </p>
            <div className="rounded-none border border-dashed border-fs-border bg-fs-surface-subtle/75 p-3 font-mono text-[11px] text-fs-ink space-y-1">
              <p>EC2 Idle = hourly_rate × 730</p>
              <p>EC2 Rightsizing = max(0, current_hr - target_hr) × 730</p>
              <p>EBS Unattached = (size_gb × rate_gb) + extra_iops_cost</p>
              <p>RDS Idle = max(0, current_hr - target_hr) × 730 (Multi-AZ rate already includes standby)</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. AI Explanation Boundary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-fs-ink-muted leading-relaxed">
            <p>
              The Evidence Assistant translates CloudWatch telemetry and Cost Explorer deltas into engineering summaries with explicit caveats.
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>Never calculates or overrides deterministic savings amounts.</li>
              <li>Never executes AWS CLI, Terraform, or SDK write operations.</li>
              <li>Credentials, ARNs, and account IDs are redacted prior to LLM calls in the backend service.</li>
            </ul>
          </CardContent>
        </Card>

        <Card id="github" className="md:col-span-2">
          <CardHeader>
            <CardTitle>3. Technical Documentation &amp; Validation Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs text-fs-ink-muted leading-relaxed">
            <p>
              This repository pairs the React/TypeScript FinOps workstation (<code className="font-mono text-fs-ink">src/</code>) with the FastAPI + SQLAlchemy + Alembic backend (<code className="font-mono text-fs-ink">backend/</code>), attached via <code className="font-mono text-fs-ink">VITE_API_BASE_URL</code>. Select any document below to read it directly in-app.
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {TECHNICAL_DOCS.map((entry) => {
                const isActive = activeSlug === entry.slug;
                return (
                  <button
                    key={entry.slug}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => (isActive ? closeDoc() : openDoc(entry.slug))}
                    className={cn(
                      'group rounded-none border p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt',
                      isActive
                        ? 'border-fs-cobalt bg-[#0755B5] text-[#F4F2E8] dark:border-[#F4F2E8] dark:bg-[#0A3E82]'
                        : 'border-fs-border bg-fs-surface-subtle/60 hover:border-fs-cobalt hover:bg-fs-cobalt-soft/55'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={cn(
                          'font-mono text-[11px] font-semibold',
                          isActive ? 'text-[#F4F2E8]' : 'text-fs-ink'
                        )}
                      >
                        {entry.filename}
                      </p>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em]',
                          isActive
                            ? 'text-[#F4F2E8]'
                            : 'text-fs-cobalt dark:text-fs-teal group-hover:underline'
                        )}
                      >
                        <span>{isActive ? 'Reading' : 'Open'}</span>
                        <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                    <p
                      className={cn(
                        'mt-1 text-[11px] leading-snug',
                        isActive ? 'text-[#F4F2E8]/85' : 'text-fs-ink-muted'
                      )}
                    >
                      {entry.summary}
                    </p>
                  </button>
                );
              })}
            </div>

            {activeDoc && <MarkdownDocViewer doc={activeDoc} onClose={closeDoc} />}

            <div className="rounded-none border border-fs-warning/35 bg-fs-warning-soft px-3.5 py-2.5 text-[11px] text-fs-warning-ink">
              <strong>Current Validation Scope:</strong> Interactive preview runs against a deterministic simulated AWS dataset. Live AWS sandbox execution has not yet been performed because IAM credentials and a hosted PostgreSQL database are not provisioned in this environment.
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                onClick={() => {
                  enterDemoMode();
                  navigate('/app/overview');
                }}
              >
                <span>Open Interactive Demo</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/login">Go to Sign In</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </PublicPageLayout>
  );
}

export function PrivacyPolicyPage() {
  return (
    <PublicPageLayout
      eyebrow="Placeholder Legal Document"
      title="Privacy Notice (Placeholder — Draft Not Yet Published)"
      subtitle="This route is an explicit placeholder for FinSight's upcoming legal privacy policy. No live customer data or production AWS credentials are collected in this demo edition."
    >
      <Card>
        <CardContent className="space-y-4 text-sm text-fs-ink-muted leading-relaxed">
          <div className="flex items-start gap-3 rounded-none border border-fs-warning/30 bg-fs-warning-soft p-4 text-xs text-fs-warning-ink">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-fs-warning" />
            <span>
              <strong>Notice Status:</strong> Placeholder legal route for portfolio evaluation. Replace this document with counsel-approved privacy terms prior to commercial deployment.
            </span>
          </div>
          <p>
            In the standalone frontend demonstration mode, authentication tokens remain strictly in React memory and illustrative AWS datasets operate locally without transmitting telemetry to external cloud accounts.
          </p>
        </CardContent>
      </Card>
    </PublicPageLayout>
  );
}

export function TermsOfServicePage() {
  return (
    <PublicPageLayout
      eyebrow="Placeholder Legal Document"
      title="Terms of Use (Placeholder — Draft Not Yet Published)"
      subtitle="This route is an explicit placeholder for FinSight's terms of service prior to production release."
    >
      <Card>
        <CardContent className="space-y-4 text-sm text-fs-ink-muted leading-relaxed">
          <div className="flex items-start gap-3 rounded-none border border-fs-warning/30 bg-fs-warning-soft p-4 text-xs text-fs-warning-ink">
            <FileText className="h-4 w-4 shrink-0 mt-0.5 text-fs-warning" />
            <span>
              <strong>Notice Status:</strong> Placeholder legal route. Final terms governing AWS read-only IAM delegation and advisory cost estimates must be published before production onboarding.
            </span>
          </div>
          <p>
            All estimated monthly savings displayed inside FinSight are analytical projections based on documented pricing schedules and must be verified by an authorized engineer prior to modifying cloud infrastructure.
          </p>
        </CardContent>
      </Card>
    </PublicPageLayout>
  );
}
