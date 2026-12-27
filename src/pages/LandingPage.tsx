import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileCode2,
  Lock,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import overviewScreenshot from '../assets/images/overview_screenshot.png';
import findingsScreenshot from '../assets/images/findings_screenshot.png';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { formatCurrency } from '../lib/utils';
import {
  calculateEc2IdleSavings,
  calculateRdsSavings,
  calculateUnattachedEbsSavings,
} from '../lib/savings';

interface SavingsScenario {
  id: string;
  label: string;
  resourceType: string;
  quantity: string;
  unitPrice: string;
  pricingSource: string;
  formula: string;
  monthlyEstimate: number;
  confidence: 'High' | 'Medium';
  caveats: string;
}

const SAVINGS_SCENARIOS: SavingsScenario[] = [
  {
    id: 'ec2',
    label: 'Idle EC2 Instance',
    resourceType: 'm6i.2xlarge (Linux On-Demand, us-east-1)',
    quantity: '730 hours / month (1.4% avg CPU over 14d)',
    unitPrice: '$0.384 / hour',
    pricingSource: 'AWS EC2 On-Demand Pricing Catalog (us-east-1)',
    formula: '$0.384/hr × 730 hrs/mo = $280.32/mo',
    monthlyEstimate: calculateEc2IdleSavings(0.384),
    confidence: 'High',
    caveats:
      'Assumes On-Demand billing without active Savings Plans or Reserved Instance coverage. Verify no scheduled monthly batch job relies on the host before termination.',
  },
  {
    id: 'ebs',
    label: 'Unattached EBS io2 Volume',
    resourceType: 'io2 Storage + Provisioned IOPS (us-east-1)',
    quantity: '2,048 GiB storage + 1,000 extra IOPS above baseline',
    unitPrice: '$0.125 / GB-month + $0.065 / provisioned IOPS-month',
    pricingSource: 'AWS EBS Storage & IOPS Pricing Schedule (us-east-1)',
    formula: '(2,048 × $0.125) + (1,000 × $0.065) = $321.00/mo',
    monthlyEstimate: calculateUnattachedEbsSavings(2048, 0.125, 1000 * 0.065),
    confidence: 'High',
    caveats:
      'Potential savings realize only after volume deletion or archival to cold snapshot storage. Confirm retention policies and take a verified final snapshot first.',
  },
  {
    id: 'rds',
    label: 'Idle Multi-AZ RDS Cluster',
    resourceType: 'db.r6g.2xlarge -> db.r6g.large Multi-AZ PostgreSQL',
    quantity: '730 hours / month (Multi-AZ deployment rate)',
    unitPrice: '$1.920/hr current − $0.480/hr target (Multi-AZ)',
    pricingSource: 'AWS RDS PostgreSQL Multi-AZ On-Demand Pricing (us-east-1)',
    formula: '($1.920 − $0.480) × 730 hrs = $1,051.20/mo',
    monthlyEstimate: calculateRdsSavings(1.92, 0.48),
    confidence: 'Medium',
    caveats:
      'Storage and backup retention costs remain unchanged when rightsizing compute class. Confirm read-replica failover behavior and memory headroom before maintenance window.',
  },
];

const READ_ONLY_IAM_POLICY = `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "FinSightReadOnlyTelemetry",
      "Effect": "Allow",
      "Action": [
        "ce:GetCostAndUsage",
        "cloudwatch:GetMetricStatistics",
        "cloudwatch:GetMetricData",
        "ec2:DescribeInstances",
        "ec2:DescribeVolumes",
        "ec2:DescribeSnapshots",
        "ec2:DescribeImages",
        "ec2:DescribeAddresses",
        "ec2:DescribeRegions",
        "rds:DescribeDBInstances",
        "pricing:GetProducts"
      ],
      "Resource": "*"
    }
  ]
}`;

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [selectedScenarioId, setSelectedScenarioId] = React.useState<string>('ec2');
  const { enterDemoMode, isMockMode } = useAuth();
  const navigate = useNavigate();

  const activeScenario =
    SAVINGS_SCENARIOS.find((s) => s.id === selectedScenarioId) ?? SAVINGS_SCENARIOS[0];

  const handleExploreFinSight = () => {
    if (isMockMode) {
      enterDemoMode();
      navigate('/app/overview');
      return;
    }
    navigate('/login?redirect=%2Fapp%2Foverview');
  };

  return (
    <div className="min-h-screen bg-[#F3F1E9] text-[#171D19]">
      {/* Sticky Editorial Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#DDD9CD] bg-[#F3F1E9]">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-5 sm:px-8">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-[#171D19] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245C46] rounded-sm"
          >
            FinSight
          </Link>

          <nav
            aria-label="Primary"
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#525C55]"
          >
            <a
              href="#product"
              className="hover:text-[#171D19] transition-colors whitespace-nowrap shrink-0"
            >
              Product
            </a>
            <a
              href="#features"
              className="hover:text-[#171D19] transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#security"
              className="hover:text-[#171D19] transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
            <Link
              to="/docs#github"
              className="hover:text-[#171D19] transition-colors whitespace-nowrap shrink-0"
            >
              GitHub
            </Link>
          </nav>

          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <Link
              to="/login"
              className="px-3 py-2 text-sm font-medium text-[#171D19] hover:text-[#245C46] transition-colors whitespace-nowrap shrink-0"
            >
              Sign in
            </Link>
            <Button size="sm" onClick={handleExploreFinSight} className="h-9 px-4">
              Explore FinSight
            </Button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-[#DDD9CD] bg-[#FFFFFF] text-[#171D19] lg:hidden cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#DDD9CD] bg-[#FFFFFF] px-5 py-4 lg:hidden">
            <nav
              aria-label="Mobile Navigation"
              className="flex flex-col gap-3 text-sm font-medium text-[#171D19]"
            >
              <a href="#product" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Product
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Features
              </a>
              <a href="#security" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Security
              </a>
              <Link to="/docs#github" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                GitHub
              </Link>
              <div className="mt-2 flex flex-col gap-2 border-t border-[#EAE6DA] pt-3">
                <Button asChild variant="outline" className="w-full justify-center">
                  <Link to="/login">Sign in</Link>
                </Button>
                <Button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleExploreFinSight();
                  }}
                  className="w-full justify-center"
                >
                  Explore FinSight
                </Button>
              </div>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* 1. HERO SECTION */}
        <section className="mx-auto max-w-[1440px] px-5 pt-12 pb-16 sm:px-8 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5 space-y-6">
              <p className="font-mono text-xs font-medium tracking-[0.12em] uppercase text-[#245C46]">
                READ-ONLY AWS COST OPTIMIZATION
              </p>

              <h1 className="font-display text-[2.25rem] sm:text-[3rem] lg:text-[3.5rem] font-semibold leading-[1.05] tracking-tight text-[#171D19] text-balance">
                Cloud spending deserves better answers.
              </h1>

              <p className="max-w-lg text-base sm:text-[1.0625rem] leading-relaxed text-[#525C55]">
                Discover AWS waste, investigate cost drivers and make evidence-backed optimization decisions.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  onClick={handleExploreFinSight}
                  className="h-11 px-5 text-sm font-medium"
                >
                  <span>Explore FinSight</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="h-11 px-5 text-sm font-medium"
                >
                  <Link to="/docs#github">View GitHub</Link>
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-[#DDD9CD] pt-6 text-xs">
                <div>
                  <p className="font-mono text-sm font-semibold text-[#171D19]">Read-Only</p>
                  <p className="mt-1 text-[#525C55]">STS role assumption only</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[#171D19]">Deterministic</p>
                  <p className="mt-1 text-[#525C55]">Unit-priced formulas</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[#171D19]">Human-Gated</p>
                  <p className="mt-1 text-[#525C55]">No autonomous edits</p>
                </div>
              </div>
            </div>

            {/* Real Workstation Screenshot */}
            <div className="lg:col-span-7">
              <div className="overflow-hidden rounded-lg border border-[#CCC7B8] bg-[#FFFFFF]">
                <div className="flex items-center justify-between border-b border-[#EAE6DA] bg-[#FAF9F5] px-4 py-2.5 text-xs">
                  <span className="font-mono font-medium text-[#171D19]">
                    /app/overview · FinSight Cost &amp; Waste Overview
                  </span>
                  <span className="rounded border border-[#D89B45]/50 bg-[#FDF7EC] px-2 py-0.5 font-mono text-[11px] font-medium text-[#5C3D0E]">
                    Illustrative Demo Capture
                  </span>
                </div>
                <img
                  src={overviewScreenshot}
                  alt="FinSight overview dashboard showing 30-day AWS spend trend, potential monthly savings estimate, open findings summary, and prioritized optimization queue"
                  className="block w-full h-auto"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2. PRODUCT SHOWCASE (Real Findings Investigation Screenshot) */}
        <section id="product" className="border-y border-[#DDD9CD] bg-[#FFFFFF]">
          <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 lg:py-24 space-y-10">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-7 space-y-3">
                <p className="font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
                  Product Walkthrough
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#171D19] text-balance">
                  Every recommendation traces back to billed usage and CloudWatch telemetry.
                </h2>
              </div>
              <p className="lg:col-span-5 text-sm sm:text-base text-[#525C55] leading-relaxed">
                Inspect findings by AWS service, region, and rule ID. Expand any dollar estimate to audit the exact formula, unit rate, pricing timestamp, and caveats.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-8 overflow-hidden rounded-lg border border-[#CCC7B8] bg-[#FAF9F5]">
                <div className="flex items-center justify-between border-b border-[#EAE6DA] px-4 py-2.5 text-xs">
                  <span className="font-mono font-medium text-[#171D19]">
                    /app/findings · Findings Ledger &amp; Formula Disclosure
                  </span>
                  <span className="font-mono text-[11px] text-[#525C55]">Real Application View</span>
                </div>
                <img
                  src={findingsScreenshot}
                  alt="FinSight findings table displaying AWS resource IDs, severity levels, expandable savings formula controls, and status management"
                  className="block w-full h-auto"
                />
              </div>

              <div className="lg:col-span-4 space-y-4">
                <div className="rounded-md border border-[#EAE6DA] bg-[#FAF9F5] p-4">
                  <p className="text-xs font-medium text-[#525C55]">Observation Window</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[#171D19] tabular-nums">
                    14 days
                  </p>
                  <p className="mt-1 text-xs text-[#525C55]">
                    CloudWatch CPU, network, IOPS, and RDS connection baselines before flagging any resource.
                  </p>
                </div>
                <div className="rounded-md border border-[#EAE6DA] bg-[#FAF9F5] p-4">
                  <p className="text-xs font-medium text-[#525C55]">Pricing Basis</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[#171D19] tabular-nums">
                    730 hrs/mo
                  </p>
                  <p className="mt-1 text-xs text-[#525C55]">
                    Deterministic unit-price multiplication from documented AWS regional pricing schedules.
                  </p>
                </div>
                <div className="rounded-md border border-[#245C46]/25 bg-[#C9E879]/25 p-4">
                  <p className="text-xs font-medium text-[#171D19]">Execution Boundary</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[#245C46] tabular-nums">
                    Zero Auto-Edits
                  </p>
                  <p className="mt-1 text-xs text-[#525C55]">
                    AWS CLI and Terraform remediation steps require explicit human review and approval.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. FEATURES */}
        <section id="features" className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 lg:py-24 space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
              Platform Features
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#171D19] text-balance">
              Six engineering disciplines built for financial accuracy and safe review.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-lg border border-[#DDD9CD] bg-[#FFFFFF] p-6 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <span className="font-mono text-xs font-medium text-[#245C46]">
                  01 · Cost intelligence
                </span>
                <h3 className="text-lg font-semibold text-[#171D19]">
                  Multi-period spend analysis &amp; service drill-downs
                </h3>
                <p className="text-sm text-[#525C55] max-w-xl">
                  Track daily expenditure across 7, 30, and 90-day windows via AWS Cost Explorer, compare period shifts, and preserve missing calendar intervals distinctly from $0.00 spend.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-[#EAE6DA] pt-4 text-xs">
                <div>
                  <span className="text-[#525C55]">Period Deltas</span>
                  <p className="mt-1 font-mono font-semibold text-[#171D19]">Signed $/service</p>
                </div>
                <div>
                  <span className="text-[#525C55]">Missing Dates</span>
                  <p className="mt-1 font-mono font-semibold text-[#171D19]">Rendered as gaps</p>
                </div>
                <div>
                  <span className="text-[#525C55]">Cache TTL</span>
                  <p className="mt-1 font-mono font-semibold text-[#171D19]">6h PostgreSQL</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-[#DDD9CD] bg-[#FAF9F5] p-6 space-y-4">
              <div className="space-y-2">
                <span className="font-mono text-xs font-medium text-[#245C46]">
                  02 · Resource waste detection
                </span>
                <h3 className="text-lg font-semibold text-[#171D19]">
                  Deterministic rules across core AWS services
                </h3>
                <p className="text-sm text-[#525C55]">
                  Evaluate unattached EBS volumes, idle EC2 &amp; RDS instances, stopped instances retaining disks, unassociated Elastic IPs, and stale snapshots.
                </p>
              </div>
              <ul className="divide-y divide-[#EAE6DA] text-xs font-mono">
                <li className="flex justify-between py-2">
                  <span className="text-[#171D19]">ebs_unattached</span>
                  <span className="text-[#525C55]">state = available</span>
                </li>
                <li className="flex justify-between py-2">
                  <span className="text-[#171D19]">ec2_idle</span>
                  <span className="text-[#525C55]">avg CPU &lt; 5% (14d)</span>
                </li>
                <li className="flex justify-between py-2">
                  <span className="text-[#171D19]">rds_idle</span>
                  <span className="text-[#525C55]">connections &lt; 5</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-4 rounded-lg border border-[#DDD9CD] bg-[#FFFFFF] p-6 space-y-4">
              <div className="space-y-2">
                <span className="font-mono text-xs font-medium text-[#245C46]">
                  03 · Utilization analysis
                </span>
                <h3 className="text-lg font-semibold text-[#171D19]">
                  14-day CloudWatch evidence beside every threshold
                </h3>
                <p className="text-sm text-[#525C55]">
                  Missing CloudWatch metrics stay null and never coerce to zero, preventing false idle alerts on freshly launched instances.
                </p>
              </div>
              <div className="rounded border border-[#EAE6DA] bg-[#FAF9F5] p-3 font-mono text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#525C55]">CPUUtilization (p95)</span>
                  <span className="font-semibold text-[#171D19]">8.6%</span>
                </div>
                <div className="h-2 w-full rounded-sm bg-[#EAE6DA] overflow-hidden">
                  <div className="h-full w-[9%] bg-[#D89B45]" />
                </div>
                <p className="text-[11px] text-[#525C55]">Threshold: &lt; 20.0% over 14 days</p>
              </div>
            </div>

            <div className="lg:col-span-4 rounded-lg border border-[#DDD9CD] bg-[#FAF9F5] p-6 space-y-4">
              <div className="space-y-2">
                <span className="font-mono text-xs font-medium text-[#245C46]">
                  04 · AI explanations
                </span>
                <h3 className="text-lg font-semibold text-[#171D19]">
                  Plain-language context grounded in telemetry
                </h3>
                <p className="text-sm text-[#525C55]">
                  AI summarizes why a resource was flagged with account IDs and secrets redacted server-side prior to inference.
                </p>
              </div>
              <div className="rounded border border-[#D89B45]/40 bg-[#FDF7EC] p-3 text-xs text-[#5C3D0E]">
                <p className="font-semibold">Bounded AI Guardrails</p>
                <p className="mt-1">
                  AI never calculates savings, invents missing metrics, or executes infrastructure changes.
                </p>
              </div>
            </div>

            <div className="lg:col-span-4 rounded-lg border border-[#DDD9CD] bg-[#FFFFFF] p-6 space-y-4">
              <div className="space-y-2">
                <span className="font-mono text-xs font-medium text-[#245C46]">
                  05 · Transparent savings math
                </span>
                <h3 className="text-lg font-semibold text-[#171D19]">
                  Inspectable formulas and confidence levels
                </h3>
                <p className="text-sm text-[#525C55]">
                  Every estimate states exact unit prices, retrieval timestamps, and limitations—returning unavailable when pricing data is missing.
                </p>
              </div>
              <div className="rounded border border-[#245C46]/30 bg-[#C9E879]/30 p-3 font-mono text-xs text-[#171D19]">
                Potential savings are estimates, not guaranteed or realized savings.
              </div>
            </div>

            <div className="lg:col-span-12 rounded-lg border border-[#DDD9CD] bg-[#171D19] p-6 text-[#ECEAE2]">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-6 space-y-2">
                  <span className="font-mono text-xs font-medium text-[#C9E879]">
                    06 · Human-reviewed remediation
                  </span>
                  <h3 className="text-lg font-semibold text-white">
                    Ordered AWS CLI &amp; Terraform templates with rollback guidance
                  </h3>
                  <p className="text-sm text-[#B7C0BA]">
                    Every remediation plan documents operational risks, verification steps, and rollback commands for engineering sign-off—never silent mutation.
                  </p>
                </div>
                <div className="lg:col-span-6 rounded-md border border-[#2C3630] bg-[#0F1412] p-4 font-mono text-xs text-[#C9E879] overflow-x-auto">
                  <p className="text-[#A2ACA5]">
                    # Step 1: Create backup snapshot before removing an unattached EBS volume
                  </p>
                  <p className="mt-1">aws ec2 create-snapshot --volume-id vol-0f19a842c0e7712b1 \</p>
                  <p className="pl-4">--description &quot;FinSight pre-removal archive&quot;</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. HOW FINSIGHT WORKS */}
        <section id="how-it-works" className="border-y border-[#DDD9CD] bg-[#FFFFFF]">
          <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 lg:py-24 space-y-12">
            <div className="max-w-2xl space-y-3">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
                Workflow
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#171D19]">
                Connect → Scan → Investigate → Optimize
              </h2>
              <p className="text-sm sm:text-base text-[#525C55]">
                Follow how an idle cloud resource moves from read-only discovery to an engineering-approved change plan.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: '01 · Connect',
                  title: 'Read-only IAM assumption',
                  body: 'Assume a server-configured AWS IAM Role ARN with External ID granting only Describe, CloudWatch, Pricing, and Cost Explorer read access.',
                  artifact: 'sts:AssumeRole (ReadOnly)',
                },
                {
                  step: '02 · Scan',
                  title: 'Deterministic rule evaluation',
                  body: 'Discover resources across configured AWS regions, store scan snapshots, and compare New vs. Resolved findings across runs.',
                  artifact: 'Scan diff: +2 new / 1 resolved',
                },
                {
                  step: '03 · Investigate',
                  title: 'Evidence & cost driver audit',
                  body: 'Examine 14-day CloudWatch utilization charts, Cost Explorer period changes, deterministic pricing equations, and bounded AI explanations.',
                  artifact: '1.4% CPU · $280.32/mo est.',
                },
                {
                  step: '04 · Optimize',
                  title: 'Human approval & PR rollout',
                  body: 'Approve or reject remediation plans in the review queue, copy deterministic AWS CLI/Terraform commands, and execute through your change process.',
                  artifact: 'Status: Approved by Platform Lead',
                },
              ].map((stage, idx) => (
                <div
                  key={stage.step}
                  className="relative flex flex-col justify-between rounded-lg border border-[#DDD9CD] bg-[#FAF9F5] p-5 space-y-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-[#245C46]">
                        {stage.step}
                      </span>
                      {idx < 3 && (
                        <ChevronRight
                          className="hidden lg:block h-4 w-4 text-[#9CA39E]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-[#171D19]">{stage.title}</h3>
                    <p className="text-sm text-[#525C55] leading-relaxed">{stage.body}</p>
                  </div>
                  <div className="rounded border border-[#EAE6DA] bg-[#FFFFFF] px-3 py-2 font-mono text-[11px] text-[#171D19]">
                    {stage.artifact}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. INTERACTIVE FORMULA INSPECTION */}
        <section id="savings-evidence" className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 lg:py-24 space-y-8">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7 space-y-3">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
                Deterministic Pricing Audit
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#171D19] text-balance">
                Inspect the arithmetic behind every estimate.
              </h2>
              <p className="text-sm sm:text-base text-[#525C55]">
                Select a sample resource below to verify unit prices, pricing catalog sources, formulas, confidence levels, and explicit caveats.
              </p>
            </div>
            <div className="lg:col-span-5 flex flex-wrap gap-2 lg:justify-end">
              {SAVINGS_SCENARIOS.map((scenario) => {
                const active = scenario.id === activeScenario.id;
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => setSelectedScenarioId(scenario.id)}
                    className={`h-10 rounded-md px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'border-[#245C46] bg-[#245C46] text-white'
                        : 'border-[#DDD9CD] bg-[#FFFFFF] text-[#171D19] hover:bg-[#ECE9DF]'
                    }`}
                  >
                    {scenario.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Card className="overflow-hidden border-[#CCC7B8] bg-[#FFFFFF]">
            <div className="grid grid-cols-1 divide-y divide-[#DDD9CD] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              <div className="lg:col-span-8 p-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-[#525C55]">Resource Type</p>
                  <p className="mt-1 font-mono text-sm font-medium text-[#171D19]">
                    {activeScenario.resourceType}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#525C55]">Observed Quantity</p>
                  <p className="mt-1 font-mono text-sm font-medium text-[#171D19]">
                    {activeScenario.quantity}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#525C55]">Documented Unit Price</p>
                  <p className="mt-1 font-mono text-sm font-medium text-[#171D19]">
                    {activeScenario.unitPrice}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#525C55]">Pricing Source</p>
                  <p className="mt-1 text-sm text-[#171D19]">{activeScenario.pricingSource}</p>
                </div>
                <div className="sm:col-span-2 rounded-md border border-[#DDD9CD] bg-[#FAF9F5] p-4">
                  <p className="text-xs font-medium text-[#525C55]">Deterministic Formula</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#245C46]">
                    {activeScenario.formula}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-4 bg-[#FAF9F5] p-6 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#525C55]">Monthly Estimate</span>
                    <span className="font-mono text-xs font-medium text-[#245C46]">
                      {activeScenario.confidence} confidence
                    </span>
                  </div>
                  <p className="font-mono text-3xl font-semibold text-[#171D19] tabular-nums">
                    {formatCurrency(activeScenario.monthlyEstimate)}
                    <span className="text-sm font-normal text-[#525C55]">/mo</span>
                  </p>
                  <p className="text-xs font-medium text-[#854D0E]">
                    Potential savings are estimates, not guaranteed or realized savings.
                  </p>
                </div>

                <div className="rounded-md border border-[#D89B45]/45 bg-[#FDF7EC] p-3.5 text-xs text-[#5C3D0E] space-y-1">
                  <p className="font-semibold">Important Caveats</p>
                  <p className="leading-relaxed">{activeScenario.caveats}</p>
                </div>
              </div>
            </div>
          </Card>
        </section>

        {/* 6. SECURITY & READ-ONLY ARCHITECTURE */}
        <section id="security" className="border-t border-[#DDD9CD] bg-[#FFFFFF]">
          <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 lg:py-24">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-6 space-y-6">
                <div className="space-y-3">
                  <p className="font-mono text-xs uppercase tracking-[0.12em] text-[#245C46]">
                    Security &amp; Read-Only Architecture
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#171D19] text-balance">
                    Least-privilege visibility without write access to AWS.
                  </h2>
                  <p className="text-sm sm:text-base text-[#525C55]">
                    FinSight assumes short-lived read-only STS credentials on the backend server. No AWS access keys are stored in PostgreSQL or accepted from browser requests.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {[
                    {
                      icon: ShieldCheck,
                      title: 'Read-only AWS access',
                      copy: 'Requests only Cost Explorer, CloudWatch metrics, Pricing Catalog, and EC2/RDS Describe calls.',
                    },
                    {
                      icon: Lock,
                      title: 'HTTP-only cookie auth',
                      copy: 'Session JWTs remain inside HttpOnly cookies rather than browser localStorage.',
                    },
                    {
                      icon: FileCode2,
                      title: 'No automatic mutations',
                      copy: 'Generates inspectable AWS CLI and Terraform steps instead of modifying live infrastructure.',
                    },
                    {
                      icon: CheckCircle2,
                      title: 'Human approval gate',
                      copy: 'Every remediation plan tracks explicit reviewer identity, timestamp, and rollback instructions.',
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="rounded-lg border border-[#DDD9CD] bg-[#FAF9F5] p-4 space-y-2"
                      >
                        <Icon className="h-4 w-4 text-[#245C46]" />
                        <h3 className="text-sm font-semibold text-[#171D19]">{item.title}</h3>
                        <p className="text-xs leading-relaxed text-[#525C55]">{item.copy}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="overflow-hidden rounded-lg border border-[#DDD9CD] bg-[#171D19] text-[#ECEAE2]">
                  <div className="flex items-center justify-between border-b border-[#2C3630] px-4 py-3 text-xs">
                    <span className="font-mono font-medium text-[#C9E879]">
                      finsight-readonly-policy.json
                    </span>
                    <span className="text-[#A2ACA5]">IAM Policy Blueprint</span>
                  </div>
                  <pre className="p-4 font-mono text-xs leading-relaxed text-[#ECEAE2] overflow-x-auto">
                    {READ_ONLY_IAM_POLICY}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. FINAL CTA */}
        <section className="border-t border-[#DDD9CD] bg-[#245C46] text-white">
          <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white text-balance">
                Inspect AWS spend and waste findings with auditable evidence.
              </h2>
              <p className="text-sm sm:text-base text-white/85">
                Explore findings, Cost Explorer trends, scan diffs, and human-reviewed remediation templates in FinSight.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button variant="signal" size="lg" onClick={handleExploreFinSight}>
                <span>Explore FinSight</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="border-white/40 bg-transparent text-white hover:bg-white/10"
              >
                <Link to="/docs#github">View GitHub</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#DDD9CD] bg-[#F3F1E9] text-[#525C55]">
        <div className="mx-auto max-w-[1440px] px-5 py-12 sm:px-8">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <span className="font-display text-base font-bold text-[#171D19]">FinSight</span>
              <p className="text-xs leading-relaxed">
                Read-only AWS cloud cost intelligence platform built for deterministic FinOps math and engineering review.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-[#171D19]">Product</p>
              <ul className="space-y-2">
                <li>
                  <a href="#product" className="hover:text-[#171D19]">
                    Product walkthrough
                  </a>
                </li>
                <li>
                  <a href="#features" className="hover:text-[#171D19]">
                    Features
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="hover:text-[#171D19]">
                    Connect → Optimize
                  </a>
                </li>
                <li>
                  <a href="#savings-evidence" className="hover:text-[#171D19]">
                    Savings methodology
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-[#171D19]">Architecture</p>
              <ul className="space-y-2">
                <li>
                  <Link to="/docs" className="hover:text-[#171D19]">
                    Technical documentation
                  </Link>
                </li>
                <li>
                  <a href="#security" className="hover:text-[#171D19]">
                    Read-only IAM policy
                  </a>
                </li>
                <li>
                  <Link to="/docs#github" className="hover:text-[#171D19]">
                    GitHub &amp; backend API
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="hover:text-[#171D19]">
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-[#171D19]">Governance &amp; Legal</p>
              <ul className="space-y-2">
                <li>
                  <Link to="/legal/privacy" className="hover:text-[#171D19]">
                    Privacy Notice (Placeholder)
                  </Link>
                </li>
                <li>
                  <Link to="/legal/terms" className="hover:text-[#171D19]">
                    Terms of Use (Placeholder)
                  </Link>
                </li>
                <li className="text-[11px] text-[#525C55]">
                  Potential savings are estimates, not guaranteed or realized savings.
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[#DDD9CD] pt-6 text-xs sm:flex-row sm:items-center sm:justify-between">
            <span>FinSight · Read-Only AWS Cost Intelligence</span>
            <span>All displayed demo figures represent illustrative AWS sample data.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
