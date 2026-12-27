import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileText, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';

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
  return (
    <div className="min-h-screen bg-[#F3F1E9] text-[#171D19]">
      <header className="sticky top-0 z-40 border-b border-[#DDD9CD] bg-[#F3F1E9]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between px-5 sm:px-8">
          <Link to="/" className="font-display text-lg font-bold tracking-tight text-[#171D19]">
            FinSight
          </Link>
          <div className="flex items-center gap-4">
            <Link to="/login" className="text-sm font-medium text-[#525C55] hover:text-[#171D19]">
              Sign in
            </Link>
            <Button asChild size="sm">
              <Link to="/signup">Get started</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1100px] px-5 py-12 sm:px-8 space-y-8">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#245C46] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to public website
          </Link>
          <p className="mt-4 font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-[#171D19]">{title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#525C55] leading-relaxed">{subtitle}</p>
        </div>

        {children}
      </main>
    </div>
  );
}

export function DocsPage() {
  const { enterDemoMode } = useAuth();
  const navigate = useNavigate();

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
          <CardContent className="space-y-3 text-xs text-[#525C55] leading-relaxed">
            <p>
              All estimated monthly savings derive exclusively from documented AWS regional unit rates multiplied by a standardized 730-hour month (or observed volume GiB capacity).
            </p>
            <div className="rounded border border-[#EAE6DA] bg-[#FAF9F5] p-3 font-mono text-[11px] text-[#171D19] space-y-1">
              <p>EC2 Idle = hourly_rate × 730</p>
              <p>EC2 Rightsizing = max(0, current_hr - target_hr) × 730</p>
              <p>EBS Unattached = (size_gb × rate_gb) + extra_iops_cost</p>
              <p>RDS Idle = (current_hr - target_hr) × 730 × az_multiplier</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. AI Explanation Boundary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-[#525C55] leading-relaxed">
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
            <CardTitle>3. Repository Structure & Backend Integration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs text-[#525C55] leading-relaxed">
            <p>
              This workspace ships with both the React/TypeScript FinOps workstation (`src/`) and the FastAPI + SQLAlchemy + Alembic backend (`backend/`) ready to attach via `VITE_FINSIGHT_API_URL`.
            </p>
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
        <CardContent className="space-y-4 text-sm text-[#525C55] leading-relaxed">
          <div className="flex items-start gap-3 rounded-md border border-[#D89B45]/45 bg-[#FDF7EC] p-4 text-xs text-[#5C3D0E]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#854D0E]" />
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
        <CardContent className="space-y-4 text-sm text-[#525C55] leading-relaxed">
          <div className="flex items-start gap-3 rounded-md border border-[#D89B45]/45 bg-[#FDF7EC] p-4 text-xs text-[#5C3D0E]">
            <FileText className="h-4 w-4 shrink-0 mt-0.5 text-[#854D0E]" />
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
