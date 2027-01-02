import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Maximize2,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import overviewScreenshot from '../assets/images/overview_screenshot.png';
import findingsScreenshot from '../assets/images/findings_screenshot.png';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { FinSightMark } from '../components/shared/FinSightMark';
import {
  AnimatedCurrency,
  BlueprintMazeGraphic,
  BlueprintMosaic,
  BlueprintRouteStrip,
  getHeroCategoryBreakdown,
  IsometricStackVisual,
  ParametricWaveSides,
  PixelArrow,
  Reveal,
  RollingText,
  SavingsBreakdownIso,
  StripedWordmark,
  summarizeHeroTopology,
  TetrisGridCanvas,
  TypingCodeWindow,
  WorkflowWireframeIcon,
  WorkstationSpecimenStage,
  type HeroFilterCategory,
  type HeroTopologyBlock,
} from '../components/ui/interactive';
import { cn, formatCurrency } from '../lib/utils';
import {
  calculateEc2IdleSavings,
  calculateRdsSavings,
  calculateUnattachedEbsSavings,
} from '../lib/savings';
import { READ_ONLY_IAM_POLICY } from '../lib/iamPolicy';

/* ------------------------------------------------------------------
   Data — 100% FinSight Domain (Zero Generic Filler)
   ------------------------------------------------------------------ */

interface CapabilityItem {
  id: string;
  index: string;
  title: string;
  tag: string;
  summary: string;
  deliverable: string;
}

const CAPABILITIES: CapabilityItem[] = [
  {
    id: 'cost-intel',
    index: '01',
    title: 'Cost Intelligence',
    tag: 'Cost Explorer · Period Variance',
    summary:
      'Break down AWS spend by service, region, and rolling 7d / 30d / 90d window with explicit period-over-period delta tracking and missing-day gap honesty.',
    deliverable: 'Daily spend trend, service waterfall, null-safe chart gaps.',
  },
  {
    id: 'waste-rules',
    index: '02',
    title: 'Waste Detection Rules',
    tag: '6 Deterministic Scanners',
    summary:
      'Inspect EC2 idle compute, unattached EBS volumes, idle Multi-AZ RDS instances, stopped instances holding paid disks, aging snapshots, and orphaned Elastic IPs.',
    deliverable: 'Structured findings with severity, status lifecycle, and region tags.',
  },
  {
    id: 'telemetry',
    index: '03',
    title: 'CloudWatch Telemetry Proof',
    tag: '14-Day Evidence Window',
    summary:
      'Every idle recommendation links directly to observed CPU, network, or connection metrics. Missing telemetry renders explicitly as N/A — never plotted as 0%.',
    deliverable: 'Per-finding evidence drawer with raw observation timestamps.',
  },
  {
    id: 'savings-math',
    index: '04',
    title: 'Deterministic Savings Math',
    tag: '730-Hour Catalog Basis',
    summary:
      'Estimated monthly savings are calculated exclusively in pure TypeScript / Python functions from documented AWS regional unit rates — never guessed by an LLM.',
    deliverable: 'Auditable formula string, unit price, source catalog, and caveats.',
  },
  {
    id: 'ai-boundary',
    index: '05',
    title: 'Bounded AI Explanations',
    tag: 'Read-Only Commentary',
    summary:
      'Contextual summaries translate telemetry spikes and Cost Explorer variances into engineering language while strictly forbidden from altering dollar math or running commands.',
    deliverable: 'Redacted evidence briefs grounded in verified finding payloads.',
  },
  {
    id: 'remediation',
    index: '06',
    title: 'Human-Gated Remediation',
    tag: 'Zero Automatic Mutations',
    summary:
      'Generate reviewable AWS CLI and Terraform snippets alongside explicit pre-flight checks. Every action requires manual human approval and execution outside FinSight.',
    deliverable: 'Approval ledger (Not Reviewed / Approved / Rejected) + diff artifacts.',
  },
];

interface WorkflowStep {
  step: 1 | 2 | 3 | 4;
  code: string;
  title: string;
  description: string;
  artifact: string;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    step: 1,
    code: '01',
    title: 'Connect',
    description:
      'Attach a scoped read-only IAM role via STS AssumeRole with ExternalId — or launch immediately against the deterministic demo account.',
    artifact: 'STS Read-Only Role',
  },
  {
    step: 2,
    code: '02',
    title: 'Scan',
    description:
      'Execute all six detection rules across configured AWS regions and persist historical snapshots with new-versus-resolved drift tracking.',
    artifact: '6 Rule Modules',
  },
  {
    step: 3,
    code: '03',
    title: 'Investigate',
    description:
      'Verify CloudWatch utilization evidence, missing-data guardrails, exact pricing formulas, confidence tiers, and billing caveats per finding.',
    artifact: 'Formula & Evidence',
  },
  {
    step: 4,
    code: '04',
    title: 'Optimize',
    description:
      'Approve or reject reviewable AWS CLI and Terraform remediation plans manually. FinSight never modifies live cloud infrastructure.',
    artifact: 'CLI & Terraform Plan',
  },
];

interface SavingsScenario {
  id: string;
  code: string;
  label: string;
  ruleId: string;
  resourceType: string;
  quantity: string;
  unitPrice: string;
  pricingSource: string;
  formula: string;
  currentMonthly: number;
  targetMonthly: number;
  monthlyEstimate: number;
  confidence: 'High' | 'Medium';
  caveats: string;
}

const SAVINGS_SCENARIOS: SavingsScenario[] = [
  {
    id: 'ec2',
    code: 'R-01',
    label: 'Idle EC2 Instance',
    ruleId: 'ec2_idle',
    resourceType: 'm6i.2xlarge (Linux On-Demand, us-east-1)',
    quantity: '730 hours / month (1.4% avg CPU over 14d)',
    unitPrice: '$0.384 / hour',
    pricingSource: 'AWS EC2 On-Demand Pricing Catalog (us-east-1)',
    formula: '$0.384/hr × 730 hrs/mo = $280.32/mo',
    currentMonthly: calculateEc2IdleSavings(0.384),
    targetMonthly: 0,
    monthlyEstimate: calculateEc2IdleSavings(0.384),
    confidence: 'High',
    caveats:
      'Assumes On-Demand billing without active Savings Plans or Reserved Instance coverage. Confirm no scheduled batch job relies on this host before termination.',
  },
  {
    id: 'ebs',
    code: 'R-02',
    label: 'Unattached EBS io2 Volume',
    ruleId: 'ebs_unattached',
    resourceType: 'io2 Storage + Provisioned IOPS (us-east-1)',
    quantity: '2,048 GiB storage + 1,000 extra IOPS above baseline',
    unitPrice: '$0.125 / GB-month + $0.065 / provisioned IOPS-month',
    pricingSource: 'AWS EBS Storage & IOPS Pricing Schedule (us-east-1)',
    formula: '(2,048 × $0.125) + (1,000 × $0.065) = $321.00/mo',
    currentMonthly: calculateUnattachedEbsSavings(2048, 0.125, 1000 * 0.065),
    targetMonthly: 0,
    monthlyEstimate: calculateUnattachedEbsSavings(2048, 0.125, 1000 * 0.065),
    confidence: 'High',
    caveats:
      'Savings realize only after volume deletion or snapshot archival. Confirm retention requirements and take a verified final snapshot first.',
  },
  {
    id: 'rds',
    code: 'R-03',
    label: 'Idle Multi-AZ RDS Cluster',
    ruleId: 'rds_idle',
    resourceType: 'db.r6g.2xlarge → db.r6g.large Multi-AZ PostgreSQL',
    quantity: '730 hours / month (Multi-AZ deployment rate)',
    unitPrice: '$1.920/hr current − $0.480/hr target (Multi-AZ)',
    pricingSource: 'AWS RDS PostgreSQL Multi-AZ On-Demand Pricing (us-east-1)',
    formula: '($1.920 − $0.480) × 730 hrs = $1,051.20/mo',
    currentMonthly: 1.92 * 730,
    targetMonthly: 0.48 * 730,
    monthlyEstimate: calculateRdsSavings(1.92, 0.48),
    confidence: 'Medium',
    caveats:
      'Storage and backup retention costs remain unchanged when rightsizing compute class. Verify read-replica failover behavior and memory headroom first.',
  },
];

const SECONDARY_RULES = [
  { code: 'R-04', ruleId: 'ec2_stopped_with_volumes', title: 'Stopped EC2 Holding Paid Volumes', basis: 'Attached GiB × regional gp3/gp2 rate' },
  { code: 'R-05', ruleId: 'snapshot_old', title: 'Aging Orphaned EBS Snapshots', basis: 'Incremental GB-month retention rate' },
  { code: 'R-06', ruleId: 'eip_unassociated', title: 'Unassociated Elastic IPv4 Addresses', basis: '$0.005/hr × 730h idle public IPv4 fee' },
];

interface FaqGroup {
  index: string;
  category: string;
  items: { q: string; a: string }[];
}

const FAQ_GROUPS: FaqGroup[] = [
  {
    index: '01',
    category: 'Read-Only Security',
    items: [
      {
        q: 'Can FinSight stop instances, delete volumes, or change IAM roles?',
        a: 'No. FinSight enforces a strict read-only security boundary. The IAM trust policy grants only Cost Explorer, CloudWatch, and EC2/RDS describe actions — never write, stop, delete, or modify permissions.',
      },
      {
        q: 'How are AWS credentials handled when connected to a real backend?',
        a: 'Cross-account access uses short-lived AWS STS AssumeRole credentials scoped with an ExternalId. Static IAM access keys are never required in browser code or frontend environment variables.',
      },
    ],
  },
  {
    index: '02',
    category: 'Detection & Telemetry',
    items: [
      {
        q: 'What happens when CloudWatch CPU telemetry is missing for a resource?',
        a: 'FinSight refuses to fabricate zeros. Missing CloudWatch points or Cost Explorer sync gaps render explicitly as N/A with dashed empty states and disconnected line-chart segments.',
      },
      {
        q: 'How are VPC and Elastic IP findings classified across pages?',
        a: 'Findings and cost drill-downs share a single canonical service filter mapping so URL parameters, dropdown selections, and overview drill-downs stay consistent without silently merging distinct services.',
      },
    ],
  },
  {
    index: '03',
    category: 'Pricing & Savings Math',
    items: [
      {
        q: 'Are the dollar savings figures guaranteed or realized?',
        a: 'No. Every monthly savings amount is a deterministic estimate computed from documented On-Demand unit rates (730 hours/month) before Savings Plans, Reserved Instances, or Enterprise Discount Programs.',
      },
      {
        q: 'Does the optional AI explanation feature calculate savings numbers?',
        a: 'Never. All numeric calculations run in deterministic unit-tested code. AI commentary is restricted strictly to summarizing verified evidence payloads and noting operational caveats.',
      },
    ],
  },
  {
    index: '04',
    category: 'Architecture & Demo',
    items: [
      {
        q: 'What is running in the live portfolio preview?',
        a: 'The standalone preview runs in explicit demo mode against a deterministic simulated AWS dataset covering all six detection rules, historical scans, and multi-region findings — with zero silent mock fallback in production API mode.',
      },
      {
        q: 'How is FinSight deployed without exposing secrets?',
        a: 'The React/TypeScript SPA builds cleanly as static assets with route-level code splitting, paired with an optional FastAPI + SQLAlchemy + Alembic backend attached via VITE_API_BASE_URL.',
      },
    ],
  },
];

const NAV_LINKS = [
  { href: '#capabilities', label: 'Capabilities' },
  { href: '#workflow', label: 'Workflow' },
  { href: '#proof', label: 'Proof' },
  { href: '#briefs', label: 'Briefs' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
];

interface EngineeringBrief {
  code: string;
  tag: string;
  variant: 1 | 2 | 3;
  title: string;
  summary: string;
  file: string;
}

function docSlugForBrief(file: string): 'database' | 'api' | 'architecture' {
  if (file === 'DATABASE.md') return 'database';
  if (file === 'API.md') return 'api';
  return 'architecture';
}

const ENGINEERING_BRIEFS: EngineeringBrief[] = [
  {
    code: 'DOC. 01',
    tag: 'Security & Topology',
    variant: 1,
    title: 'Read-Only STS AssumeRole & AI Guardrails',
    summary:
      'How cross-account discovery isolates Cost Explorer and CloudWatch read calls while blocking every infrastructure mutation.',
    file: 'ARCHITECTURE.md',
  },
  {
    code: 'DOC. 02',
    tag: 'Persistence',
    variant: 2,
    title: 'Historical Scan Snapshots & Cost Schema',
    summary:
      'PostgreSQL, SQLAlchemy, and Alembic table design supporting multi-region drift tracking and missing-day null integrity.',
    file: 'DATABASE.md',
  },
  {
    code: 'DOC. 03',
    tag: 'API Contract',
    variant: 3,
    title: 'FastAPI Endpoints & Fail-Closed Mode Rules',
    summary:
      'Typed cookie auth, canonical VPC / EIP filter contracts, and explicit separation between demo mode and live API mode.',
    file: 'API.md',
  },
];

const TS_POLICY_SNIPPET = `// Read-only STS AssumeRole — FinSight contract
export const contract = {
  mode: "READ_ONLY",
  mutatesAws: false,
  pricingBasisHours: 730,
  telemetryWindowDays: 14,
  rules: [
    "ec2_idle",
    "ebs_unattached",
    "rds_idle",
    "ec2_stopped_with_volumes",
    "snapshot_old",
    "eip_unassociated",
  ],
  remediation: "HUMAN_APPROVED_ONLY",
} as const;`;

/* ------------------------------------------------------------------
   Landing Page Component
   ------------------------------------------------------------------ */

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [headerInverted, setHeaderInverted] = React.useState(false);
  const [activeCapabilityIdx, setActiveCapabilityIdx] = React.useState(0);
  const [activeScreenshot, setActiveScreenshot] = React.useState<'overview' | 'findings'>('overview');
  const [lightboxOpen, setLightboxOpen] = React.useState(false);
  const [selectedScenarioId, setSelectedScenarioId] = React.useState('ec2');
  const [openFaqKey, setOpenFaqKey] = React.useState<string>('01-0');
  const [codeTab, setCodeTab] = React.useState<'ts' | 'json'>('ts');
  const [heroCategory, setHeroCategory] = React.useState<HeroFilterCategory>('ALL');
  const [heroActiveBlock, setHeroActiveBlock] = React.useState<HeroTopologyBlock | null>(null);
  const [heroReplayKey, setHeroReplayKey] = React.useState(0);
  const [heroCanvasReady, setHeroCanvasReady] = React.useState(false);

  React.useEffect(() => {
    const start = () => setHeroCanvasReady(true);
    if (document.readyState === 'complete') {
      const timer = window.setTimeout(start, 0);
      return () => window.clearTimeout(timer);
    }
    window.addEventListener('load', start, { once: true });
    return () => window.removeEventListener('load', start);
  }, []);

  const heroSummary = React.useMemo(
    () => summarizeHeroTopology(heroCategory),
    [heroCategory]
  );
  const heroBreakdown = React.useMemo(() => getHeroCategoryBreakdown(), []);

  const { enterDemoMode, isMockMode } = useAuth();
  const { theme, toggleTheme } = useTheme();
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

  // Scroll-aware adaptive header inversion (mirrors nualt ivory <-> cobalt flip)
  React.useEffect(() => {
    const checkHeaderSurface = () => {
      const headerMidY = 28;
      const cobaltSections = document.querySelectorAll<HTMLElement>('[data-surface="cobalt"]');
      let overCobalt = false;
      cobaltSections.forEach((sec) => {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= headerMidY && rect.bottom >= headerMidY) {
          overCobalt = true;
        }
      });
      setHeaderInverted(overCobalt);
    };

    checkHeaderSurface();
    window.addEventListener('scroll', checkHeaderSurface, { passive: true });
    window.addEventListener('resize', checkHeaderSurface);
    return () => {
      window.removeEventListener('scroll', checkHeaderSurface);
      window.removeEventListener('resize', checkHeaderSurface);
    };
  }, []);

  React.useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxOpen]);

  const iamJsonSnippet = React.useMemo(
    () => JSON.stringify(READ_ONLY_IAM_POLICY, null, 2).split('\n').slice(0, 18).join('\n'),
    []
  );

  return (
    <div className="fs-blueprint-cursor min-h-screen bg-[#F4F2E8] text-[#0B2548] dark:bg-[#061529] dark:text-[#F2F0E6]">
      <a href="#main-content" className="fs-skip-link">
        Skip to main content
      </a>

      {/* =================================================================
          ADAPTIVE HAIRLINE-GRID STICKY HEADER
          ================================================================= */}
      <header
        data-inverted={headerInverted ? 'true' : 'false'}
        className={cn(
          'fs-nav-surface sticky top-0 z-40 h-[54px] w-full border-b',
          headerInverted
            ? 'bg-[#0755B5] text-[#F4F2E8] border-[#F4F2E8]/30 dark:bg-[#0A3E82] dark:border-[#F4F2E8]/25'
            : 'bg-[#F4F2E8]/95 text-[#0755B5] border-[#0755B5]/28 backdrop-blur-xs dark:bg-[#061529]/95 dark:text-[#F2F0E6] dark:border-[#8FBAED]/25'
        )}
      >
        <div className="mx-auto flex h-full max-w-[1600px] items-stretch">
          {/* Cell 1: Brand Mark */}
          <Link
            to="/"
            className={cn(
              'flex items-center gap-2.5 px-4 sm:px-6 border-r whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current',
              headerInverted
                ? 'border-[#F4F2E8]/30'
                : 'border-[#0755B5]/28 dark:border-[#8FBAED]/25'
            )}
          >
            <FinSightMark className="h-6 w-6" inverted={headerInverted} />
            <span className="font-display text-[16px] font-bold tracking-[-0.03em]">
              FinSight
            </span>
          </Link>

          {/* Cell 2: Center Nav Rail */}
          <nav
            aria-label="Primary sections"
            className="hidden lg:flex flex-1 items-center gap-1 px-4 overflow-hidden"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className={cn(
                  'px-3 py-1.5 text-[13px] font-medium whitespace-nowrap shrink-0 transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current',
                  headerInverted
                    ? 'text-[#F4F2E8]'
                    : 'text-[#0755B5] dark:text-[#D9E7F9]'
                )}
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Spacer on smaller screens */}
          <div className="flex-1 lg:hidden" />

          {/* Cell 3: Right Controls */}
          <div className="flex items-stretch shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className={cn(
                'flex w-[50px] items-center justify-center border-l transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current',
                headerInverted
                  ? 'border-[#F4F2E8]/30 hover:bg-[#F4F2E8]/12'
                  : 'border-[#0755B5]/28 hover:bg-[#0755B5]/8 dark:border-[#8FBAED]/25 dark:hover:bg-[#F4F2E8]/10'
              )}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Link
              to="/login"
              className={cn(
                'hidden sm:flex items-center px-5 border-l text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current',
                headerInverted
                  ? 'border-[#F4F2E8]/30 text-[#F4F2E8] hover:bg-[#F4F2E8]/12'
                  : 'border-[#0755B5]/28 text-[#0755B5] hover:bg-[#0755B5]/8 dark:border-[#8FBAED]/25 dark:text-[#F2F0E6] dark:hover:bg-[#F4F2E8]/10'
              )}
            >
              Sign in
            </Link>

            <button
              type="button"
              onClick={handleExploreFinSight}
              className={cn(
                'hidden sm:flex items-center gap-2 px-6 border-l text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current',
                headerInverted
                  ? 'border-[#F4F2E8] bg-[#F4F2E8] text-[#0755B5] hover:bg-[#EAE6D7]'
                  : 'border-[#0755B5] bg-[#0755B5] text-[#F4F2E8] hover:bg-[#054494] dark:border-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529] dark:hover:bg-[#EAE6D7]'
              )}
            >
              <span>Explore FinSight</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className={cn(
                'flex lg:hidden w-[50px] items-center justify-center border-l cursor-pointer shrink-0',
                headerInverted
                  ? 'border-[#F4F2E8]/30 hover:bg-[#F4F2E8]/12'
                  : 'border-[#0755B5]/28 hover:bg-[#0755B5]/8 dark:border-[#8FBAED]/25'
              )}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            className={cn(
              'lg:hidden border-b px-5 py-4 space-y-2',
              headerInverted
                ? 'bg-[#0755B5] text-[#F4F2E8] border-[#F4F2E8]/30'
                : 'bg-[#F4F2E8] text-[#0755B5] border-[#0755B5]/28 dark:bg-[#061529] dark:text-[#F2F0E6] dark:border-[#8FBAED]/25'
            )}
          >
            <div className="flex flex-col divide-y divide-dashed divide-current/25">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-sm font-medium"
                >
                  {link.label}
                </a>
              ))}
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 text-sm font-medium"
              >
                Sign in
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleExploreFinSight();
              }}
              className={cn(
                'mt-2 flex w-full items-center justify-center gap-2 py-2.5 text-sm font-semibold cursor-pointer',
                headerInverted
                  ? 'bg-[#F4F2E8] text-[#0755B5]'
                  : 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
              )}
            >
              <span>Explore FinSight</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="focus:outline-none">
        {/* =================================================================
            SECTION 1 — SPLIT HERO (IVORY TOP + COBALT FALLING TETRIS BOTTOM)
            ================================================================= */}
        <section
          data-surface="ivory"
          className="bg-[#F4F2E8] text-[#0755B5] dark:bg-[#061529] dark:text-[#F2F0E6] fs-grid-pattern-ivory"
        >
          <div className="mx-auto max-w-[1600px] border-x border-[#0755B5]/20 dark:border-[#8FBAED]/20">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-6 px-5 sm:px-10 pt-8 pb-7 lg:pt-10 lg:pb-8">
              <div className="lg:col-span-8">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0755B5]/80 dark:text-[#7FB2F2] mb-4">
                  AWS Cloud Cost Intelligence · Read-Only FinOps
                </p>
                <h1 className="font-display text-[42px] sm:text-[58px] lg:text-[68px] font-normal leading-[1.03] tracking-[-0.03em] text-[#0755B5] dark:text-[#F4F2E8]">
                  <RollingText
                    immediate
                    lines={['What you run,', 'you verify and own.']}
                    staggerMs={110}
                  />
                </h1>
              </div>

              <div className="lg:col-span-4 lg:border-l lg:border-[#0755B5]/25 dark:lg:border-[#8FBAED]/25 lg:pl-8 fs-page-appear">
                <p className="text-[15px] leading-[1.58] text-[#0B2548] dark:text-[#CBD9EC] max-w-md">
                  FinSight audits AWS spend across EC2, EBS, RDS, Snapshots, and Elastic IPs using
                  CloudWatch evidence and deterministic 730-hour catalog math — with zero automatic
                  cloud changes.
                </p>
                <p className="mt-3 font-mono text-[11px] text-[#0755B5]/80 dark:text-[#8FBAED]">
                  STS AssumeRole · Deterministic Math · Human-Gated
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Hero Lower Full-Bleed Cobalt Blueprint Band with Interactive Topology Scanner */}
        <section
          data-surface="cobalt"
          className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] border-y border-[#F4F2E8]/28"
        >
          <div className="mx-auto max-w-[1600px] grid grid-cols-1 lg:grid-cols-12 border-x border-[#F4F2E8]/28">
            {/* Left 65% — Interactive AWS Blueprint Topology Scanner */}
            <div className="lg:col-span-8 min-h-[340px] sm:min-h-[410px] lg:min-h-[480px] border-b lg:border-b-0 lg:border-r border-[#F4F2E8]/28 relative">
              {heroCanvasReady ? (
                <TetrisGridCanvas
                  activeCategory={heroCategory}
                  onCategoryChange={setHeroCategory}
                  onActiveBlockChange={setHeroActiveBlock}
                  replayKey={heroReplayKey}
                />
              ) : (
                <div className="min-h-[340px] sm:min-h-[410px] lg:min-h-[480px]" aria-hidden="true" />
              )}
            </div>

            {/* Right 35% — Live-Synced Blueprint Control Rail */}
            <div className="lg:col-span-4 flex flex-col justify-between bg-[#0755B5] dark:bg-[#0A3E82]">
              {/* Interactive Telemetry Readout Header */}
              <div className="border-b border-[#F4F2E8]/28 px-6 py-4 bg-[#053B82]/55 dark:bg-[#061529]/45">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/75">
                    {heroActiveBlock
                      ? `${heroActiveBlock.rule} · ${heroActiveBlock.region}`
                      : heroCategory === 'ALL'
                      ? 'Simulated Topology Est.'
                      : `${heroCategory} Scope (${heroSummary.count} nodes)`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHeroReplayKey((k) => k + 1)}
                    aria-label="Replay topology scan animation"
                    className="inline-flex items-center gap-1 border border-[#F4F2E8]/35 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#F4F2E8]/85 hover:bg-[#F4F2E8] hover:text-[#0755B5] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Replay</span>
                  </button>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-3">
                  <p className="font-pixel text-[28px] leading-none text-[#F4F2E8]">
                    <AnimatedCurrency
                      value={heroActiveBlock ? heroActiveBlock.amount : heroSummary.totalSavings}
                      durationMs={320}
                    />
                  </p>
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#F4F2E8]/72">
                    / mo est.
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-[#F4F2E8]/78 truncate">
                  {heroActiveBlock
                    ? `Formula: ${heroActiveBlock.formula}`
                    : `${heroSummary.count} signals across ${heroSummary.regions} AWS regions`}
                </p>

                {/* Interactive Proportional Waste-Share Bar */}
                <div className="mt-3 pt-2.5 border-t border-[#F4F2E8]/18">
                  <div
                    role="group"
                    aria-label="Filter topology by cost share"
                    className="flex h-2 w-full gap-[2px]"
                  >
                    {heroBreakdown.map((seg, idx) => {
                      const active = heroCategory === seg.category;
                      const dimmed = heroCategory !== 'ALL' && !active;
                      const shades = [
                        'bg-[#F4F2E8]',
                        'bg-[#CBDDF5]',
                        'bg-[#8FB8EE]',
                        'bg-[#5E92D1]',
                        'bg-[#F4F2E8]/45',
                      ];
                      return (
                        <button
                          key={seg.category}
                          type="button"
                          onClick={() =>
                            setHeroCategory((prev) =>
                              prev === seg.category ? 'ALL' : seg.category
                            )
                          }
                          title={`${seg.category}: ${Math.round(seg.share)}% ($${seg.amount.toFixed(2)}/mo)`}
                          aria-label={`Filter ${seg.category} (${Math.round(seg.share)}% share)`}
                          style={{ width: `${Math.max(seg.share, 3.5)}%` }}
                          className={cn(
                            'h-full transition-all duration-200 cursor-pointer hover:brightness-110 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F4F2E8]',
                            shades[idx % shades.length],
                            dimmed ? 'opacity-28' : 'opacity-100'
                          )}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono text-[9px] uppercase tracking-[0.06em] text-[#F4F2E8]/72">
                    {heroBreakdown.slice(0, 3).map((seg) => (
                      <button
                        key={seg.category}
                        type="button"
                        onClick={() =>
                          setHeroCategory((prev) =>
                            prev === seg.category ? 'ALL' : seg.category
                          )
                        }
                        className={cn(
                          'hover:text-[#F4F2E8] transition-colors cursor-pointer tabular-nums',
                          heroCategory === seg.category && 'text-[#F4F2E8] font-semibold underline underline-offset-2'
                        )}
                      >
                        {seg.category} {Math.round(seg.share)}%
                      </button>
                    ))}
                    <span className="text-[#F4F2E8]/55">
                      {Math.max(0, 100 - heroBreakdown.slice(0, 3).reduce((s, x) => s + Math.round(x.share), 0))}% OTHER
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 divide-y divide-[#F4F2E8]/28">
                <button
                  type="button"
                  onClick={() => setHeroCategory('ALL')}
                  className="px-6 py-3 flex items-baseline justify-between gap-4 text-left hover:bg-[#F4F2E8]/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#F4F2E8]"
                >
                  <div>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#F4F2E8]/80">
                      Rule Engine
                    </span>
                    <span className="block font-mono text-[10px] text-[#F4F2E8]/55 mt-0.5">
                      {heroCategory === 'ALL' ? '6 active AWS scanners' : `Filtered: ${heroCategory} · Reset`}
                    </span>
                  </div>
                  <span className="font-pixel text-[22px] leading-none text-[#F4F2E8]">
                    06
                  </span>
                </button>
                <div className="px-6 py-3 flex items-baseline justify-between gap-4">
                  <div>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#F4F2E8]/80">
                      Pricing Basis
                    </span>
                    <span className="block font-mono text-[10px] text-[#F4F2E8]/55 mt-0.5">
                      AWS On-Demand catalog
                    </span>
                  </div>
                  <span className="font-pixel text-[22px] leading-none text-[#F4F2E8]">
                    730H
                  </span>
                </div>
                <div className="px-6 py-3 flex items-baseline justify-between gap-4">
                  <div>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#F4F2E8]/80">
                      Auto AWS Writes
                    </span>
                    <span className="block font-mono text-[10px] text-[#F4F2E8]/55 mt-0.5">
                      Human-gated STS posture
                    </span>
                  </div>
                  <span className="font-pixel text-[22px] leading-none text-[#F4F2E8]">
                    00
                  </span>
                </div>
              </div>

              {/* Bottom Action Cell with Signature Pixel Arrow */}
              <div className="border-t border-[#F4F2E8]/28 px-6 py-4 flex flex-col justify-between gap-4 flex-1">
                <div className="flex items-start justify-between gap-4">
                  <p className="text-[13.5px] leading-relaxed text-[#F4F2E8]/90 max-w-[270px]">
                    Inspect the deterministic demo dataset covering all six rule categories,
                    evidence traces, and remediation drafts.
                  </p>
                  <PixelArrow className="h-7 w-7 mt-1" color="#F4F2E8" />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleExploreFinSight}
                    className="group inline-flex h-11 items-center gap-2.5 bg-[#F4F2E8] px-5 text-[13px] font-semibold text-[#0755B5] hover:bg-[#EAE6D7] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Explore FinSight</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                  <Link
                    to="/docs"
                    className="inline-flex h-11 items-center gap-2 border border-[#F4F2E8]/60 px-5 text-[13px] font-medium text-[#F4F2E8] hover:bg-[#F4F2E8]/12 transition-colors whitespace-nowrap"
                  >
                    Documentation
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 2 — COBALT CAPABILITIES + INTERACTIVE ISOMETRIC STACK
            ================================================================= */}
        <section
          id="capabilities"
          data-surface="cobalt"
          className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] border-b border-[#F4F2E8]/28 py-12 lg:py-16"
        >
          <div className="mx-auto max-w-[1600px] px-5 sm:px-10">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-dashed border-[#F4F2E8]/35">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F4F2E8]/75 mb-2">
                  Platform Architecture · 06 Layers
                </p>
                <h2 className="font-display text-[32px] sm:text-[40px] font-medium leading-[1.06] tracking-[-0.03em]">
                  <RollingText lines={['Built to inspect every', 'layer of AWS waste.']} />
                </h2>
              </div>
              <p className="text-[13.5px] text-[#F4F2E8]/85 max-w-sm leading-relaxed">
                Select any architectural layer to highlight its position in FinSight&apos;s
                read-only analysis pipeline.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 mt-7 border border-[#F4F2E8]/32">
              {/* Left Interactive Discipline Stack */}
              <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#F4F2E8]/32 divide-y divide-[#F4F2E8]/24 flex flex-col justify-between">
                {CAPABILITIES.map((cap, idx) => {
                  const isActive = idx === activeCapabilityIdx;
                  return (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => setActiveCapabilityIdx(idx)}
                      onMouseEnter={() => setActiveCapabilityIdx(idx)}
                      aria-expanded={isActive}
                      className={cn(
                        'w-full flex-1 text-left px-5 sm:px-6 py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4F2E8] relative',
                        isActive
                          ? 'bg-[#F4F2E8] text-[#0755B5]'
                          : 'bg-[#0755B5]/40 dark:bg-[#061529]/30 text-[#F4F2E8] hover:bg-[#F4F2E8]/10'
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-baseline gap-3.5 min-w-0">
                          <span
                            className={cn(
                              'font-mono text-[11px] shrink-0 tabular-nums font-medium',
                              isActive ? 'text-[#0755B5]/80' : 'text-[#F4F2E8]/60'
                            )}
                          >
                            {cap.index}
                          </span>
                          <span className="font-display text-[17px] sm:text-[18px] font-medium tracking-[-0.02em] truncate">
                            {cap.title}
                          </span>
                        </div>
                        <span
                          className={cn(
                            'font-mono text-[10px] shrink-0 transition-transform duration-200',
                            isActive ? 'text-[#0755B5] translate-x-0.5' : 'text-[#F4F2E8]/45'
                          )}
                          aria-hidden="true"
                        >
                          {isActive ? '→' : '+'}
                        </span>
                      </div>

                      <div className="fs-accordion-panel" data-open={isActive ? 'true' : 'false'}>
                        <div className="fs-accordion-inner">
                          <p
                            className={cn(
                              'mt-2 pl-7 text-[13px] leading-relaxed',
                              isActive ? 'text-[#0B2548]' : 'text-[#F4F2E8]/85'
                            )}
                          >
                            {cap.summary}
                          </p>
                          <p
                            className={cn(
                              'mt-1.5 pl-7 font-mono text-[10px] uppercase tracking-[0.06em]',
                              isActive ? 'text-[#0755B5]/90' : 'text-[#F4F2E8]/70'
                            )}
                          >
                            {cap.tag}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Interactive 2.5D Isometric Pipeline Stage */}
              <div className="lg:col-span-7 fs-stack-stage fs-grid-pattern flex flex-col justify-between">
                {/* Top Stage Chrome: Figure label + Layer Stepper */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F4F2E8]/24 bg-[#042E66]/78 dark:bg-[#061529]/78 px-4 py-2.5 sm:px-6">
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/90">
                    FIG. 02 — ISOMETRIC PIPELINE · {CAPABILITIES[activeCapabilityIdx].index}/06
                  </span>
                  <div className="flex items-center border border-[#F4F2E8]/32 bg-[#042E66]/85">
                    {CAPABILITIES.map((cap, idx) => {
                      const active = idx === activeCapabilityIdx;
                      return (
                        <button
                          key={cap.id}
                          type="button"
                          onClick={() => setActiveCapabilityIdx(idx)}
                          aria-label={`Select layer ${cap.index}: ${cap.title}`}
                          aria-pressed={active}
                          className={cn(
                            'px-2.5 py-1 font-mono text-[10px] tabular-nums transition-colors cursor-pointer',
                            idx > 0 && 'border-l border-[#F4F2E8]/25',
                            active
                              ? 'bg-[#F4F2E8] text-[#0755B5] font-semibold'
                              : 'text-[#F4F2E8]/75 hover:bg-[#F4F2E8]/14 hover:text-[#F4F2E8]'
                          )}
                        >
                          {cap.index}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Central Interactive 2.5D Stack Diorama */}
                <div className="flex-1 flex items-center justify-center px-3 py-2 sm:px-5 sm:py-3">
                  <IsometricStackVisual
                    activeIndex={activeCapabilityIdx}
                    total={CAPABILITIES.length}
                    onSelectLayer={setActiveCapabilityIdx}
                    className="max-h-[410px]"
                    layersMeta={CAPABILITIES.map((cap) => {
                      const compactMetrics: Record<string, string> = {
                        'cost-intel': '7d / 30d / 90d variance',
                        'waste-rules': '6 deterministic scanners',
                        'telemetry': '14d raw CW observations',
                        'savings-math': 'Pure formula + unit rate',
                        'ai-boundary': 'Redacted read-only brief',
                        'remediation': 'CLI & Terraform diffs',
                      };
                      return {
                        index: cap.index,
                        title: cap.title,
                        tag: cap.tag.split('·')[0].trim().toUpperCase(),
                        metric: compactMetrics[cap.id] ?? cap.tag,
                      };
                    })}
                  />
                </div>

                {/* Bottom Active Deliverable Inspection Strip */}
                <div className="border-t border-[#F4F2E8]/24 bg-[#042E66]/78 dark:bg-[#061529]/78 px-4 py-2.5 sm:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#F4F2E8]/68">
                        Layer {CAPABILITIES[activeCapabilityIdx].index} Output
                      </span>
                      <span className="block font-mono text-[11.5px] text-[#F4F2E8] mt-0.5 truncate">
                        {CAPABILITIES[activeCapabilityIdx].deliverable}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveCapabilityIdx((i) => (i - 1 + CAPABILITIES.length) % CAPABILITIES.length)
                        }
                        aria-label="Previous architecture layer"
                        className="border border-[#F4F2E8]/35 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#F4F2E8]/90 hover:bg-[#F4F2E8] hover:text-[#0755B5] transition-colors cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveCapabilityIdx((i) => (i + 1) % CAPABILITIES.length)}
                        aria-label="Next architecture layer"
                        className="border border-[#F4F2E8]/35 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[#F4F2E8]/90 hover:bg-[#F4F2E8] hover:text-[#0755B5] transition-colors cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                  {/* Pipeline elevation progress hairline */}
                  <div className="mt-2.5 h-[2px] w-full bg-[#F4F2E8]/18 overflow-hidden" aria-hidden="true">
                    <div
                      className="fs-stack-rail-progress h-full w-full bg-[#F4F2E8]"
                      style={{
                        transform: `scaleX(${(activeCapabilityIdx + 1) / CAPABILITIES.length})`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 3 — IVORY 4-STEP WORKFLOW + PARAMETRIC WAVES
            ================================================================= */}
        <section
          id="workflow"
          data-surface="ivory"
          className="relative bg-[#F4F2E8] text-[#0755B5] dark:bg-[#061529] dark:text-[#F2F0E6] py-20 lg:py-28 border-b border-[#0755B5]/25 dark:border-[#8FBAED]/25 overflow-hidden"
        >
          <ParametricWaveSides side="left" />
          <ParametricWaveSides side="right" />

          <div className="relative mx-auto max-w-[1440px] px-5 sm:px-10">
            <Reveal className="max-w-2xl">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0755B5]/80 dark:text-[#7FB2F2] mb-3">
                Operating Method · 04 Stages
              </p>
              <h2 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.08] tracking-[-0.03em] text-[#0755B5] dark:text-[#F4F2E8]">
                <RollingText lines={['From raw AWS bill', 'to verified decision.']} />
              </h2>
            </Reveal>

            {/* Animated Dashed Blueprint Connector Rail (Desktop) */}
            <div className="hidden lg:block relative mt-14 mb-4" aria-hidden="true">
              <svg viewBox="0 0 1200 18" className="w-full h-[18px] block overflow-visible">
                <line
                  x1="20"
                  y1="9"
                  x2="1180"
                  y2="9"
                  stroke="currentColor"
                  strokeOpacity="0.45"
                  strokeWidth="1.5"
                  className="fs-trace-connector"
                />
                {[0, 390, 780, 1170].map((x) => (
                  <rect key={x} x={x} y="4" width="10" height="10" fill="currentColor" />
                ))}
              </svg>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[#0755B5]/30 dark:border-[#8FBAED]/30 bg-[#FAF8F1] dark:bg-[#0B213E] divide-y sm:divide-y-0 sm:divide-x divide-dashed divide-[#0755B5]/35 dark:divide-[#8FBAED]/30 mt-10 lg:mt-0">
              {WORKFLOW_STEPS.map((item, idx) => (
                <Reveal
                  key={item.code}
                  delayMs={idx * 75}
                  className="group p-6 sm:p-7 flex flex-col justify-between gap-7 hover:bg-[#F4F2E8] dark:hover:bg-[#0E294D] transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <WorkflowWireframeIcon step={item.step} />
                      <span className="font-pixel text-[22px] text-[#0755B5] dark:text-[#7FB2F2]">
                        {item.code}
                      </span>
                    </div>
                    <h3 className="mt-6 font-display text-[22px] font-medium tracking-[-0.02em] text-[#0755B5] dark:text-[#F4F2E8]">
                      {item.title}
                    </h3>
                    <p className="mt-2.5 text-[14px] leading-relaxed text-[#0B2548] dark:text-[#CBD9EC]">
                      {item.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-dashed border-[#0755B5]/30 dark:border-[#8FBAED]/28 flex items-center justify-between gap-2 font-mono text-[11px] text-[#0755B5] dark:text-[#8FBAED]">
                    <span>Deliverable</span>
                    <span className="font-semibold">{item.artifact}</span>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <BlueprintRouteStrip inverse />

        {/* =================================================================
            SECTION 4 — IVORY PROOF LEDGER, PIXEL KPIs & SCREENSHOTS
            ================================================================= */}
        <section
          id="proof"
          data-surface="ivory"
          className="bg-[#F4F2E8] text-[#0755B5] dark:bg-[#061529] dark:text-[#F2F0E6] py-20 lg:py-28 border-b border-[#0755B5]/25 dark:border-[#8FBAED]/25"
        >
          <div className="mx-auto max-w-[1600px] px-5 sm:px-10 space-y-12">
            {/* Top Pixel KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#0755B5]/30 dark:border-[#8FBAED]/30 divide-y lg:divide-y-0 divide-x divide-dashed divide-[#0755B5]/35 dark:divide-[#8FBAED]/30 bg-[#FAF8F1] dark:bg-[#0B213E]">
              {[
                { num: '730H', label: 'Standard monthly pricing basis' },
                { num: '14D', label: 'CloudWatch utilization window' },
                { num: '06', label: 'Deterministic detection rules' },
                { num: '00', label: 'Unapproved AWS mutations' },
              ].map((stat) => (
                <div key={stat.label} className="p-6 sm:p-8 flex flex-col justify-between gap-4">
                  <span className="font-pixel text-[34px] sm:text-[44px] leading-none text-[#0755B5] dark:text-[#F4F2E8]">
                    {stat.num}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#0B2548]/80 dark:text-[#9CB7D9]">
                    {stat.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Real Workstation Screenshots + Adjacent Solid Cobalt Callout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-8 flex flex-col border border-[#0755B5]/30 dark:border-[#8FBAED]/30 bg-[#FAF8F1] dark:bg-[#0B213E]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30 px-5 py-3">
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#0755B5] dark:text-[#7FB2F2]">
                    FIG. 03 — LIVE WORKSTATION INTERFACE
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center border border-[#0755B5]/30 dark:border-[#8FBAED]/30">
                      <button
                        type="button"
                        onClick={() => setActiveScreenshot('overview')}
                        className={cn(
                          'px-3 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                          activeScreenshot === 'overview'
                            ? 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
                            : 'text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC]'
                        )}
                      >
                        Overview
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveScreenshot('findings')}
                        className={cn(
                          'px-3 py-1 border-l border-[#0755B5]/30 dark:border-[#8FBAED]/30 font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                          activeScreenshot === 'findings'
                            ? 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
                            : 'text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC]'
                        )}
                      >
                        Findings Ledger
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="Expand workstation screenshot preview"
                      className="inline-flex items-center gap-1.5 border border-[#0755B5]/30 dark:border-[#8FBAED]/30 px-2.5 py-1 font-mono text-[11px] font-medium text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC] dark:hover:bg-[#F4F2E8]/10 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Maximize2 className="h-3 w-3" />
                      <span>Expand</span>
                    </button>
                  </div>
                </div>

                <WorkstationSpecimenStage
                  activeView={activeScreenshot}
                  src={activeScreenshot === 'overview' ? overviewScreenshot : findingsScreenshot}
                  alt={
                    activeScreenshot === 'overview'
                      ? 'FinSight Overview dashboard displaying estimated monthly savings, spend by service, and severity distribution'
                      : 'FinSight Findings ledger table showing AWS resources, detection rules, regions, and deterministic savings'
                  }
                  onExpand={() => setLightboxOpen(true)}
                />

                <div className="border-t border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#0B2548] dark:text-[#CBD9EC]">
                  <span>
                    {activeScreenshot === 'overview'
                      ? 'Simulated AWS portfolio account · Multi-region spend variance & savings summary'
                      : 'Canonical VPC / EIP service mapping · URL-synced filters & evidence links'}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#0755B5] dark:text-[#8FBAED]">
                    DEMO DATASET
                  </span>
                </div>
              </div>

              {/* Right Column: Dashed Quote Card + Solid Cobalt Callout */}
              <div className="lg:col-span-4 flex flex-col gap-6">
                <div className="fs-dashed-box bg-[#FAF8F1] dark:bg-[#0B213E] p-7 flex-1 flex flex-col justify-between gap-6">
                  <p className="font-display text-[20px] leading-[1.4] tracking-[-0.015em] text-[#0755B5] dark:text-[#F4F2E8]">
                    “Every optimization claim must be traceable to observed utilization telemetry
                    and a transparent, deterministic formula.”
                  </p>
                  <div className="pt-4 border-t border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30 font-mono text-[11px] text-[#0B2548]/80 dark:text-[#9CB7D9] space-y-1">
                    <p className="font-semibold text-[#0755B5] dark:text-[#F4F2E8]">
                      FinSight Engineering Principle
                    </p>
                    <p>No fabricated metrics · No silent mock fallback</p>
                  </div>
                </div>

                <div className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] p-7 border border-[#0755B5] dark:border-[#8FBAED]/30 flex flex-col justify-between gap-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/75">
                        Interactive Walkthrough
                      </p>
                      <h3 className="mt-2 font-display text-[24px] font-medium leading-tight">
                        Inspect the demo workstation.
                      </h3>
                    </div>
                    <PixelArrow className="h-6 w-6 mt-1" color="#F4F2E8" />
                  </div>
                  <button
                    type="button"
                    onClick={handleExploreFinSight}
                    className="group inline-flex h-11 w-full items-center justify-between bg-[#F4F2E8] px-5 text-[13px] font-semibold text-[#0755B5] hover:bg-[#EAE6D7] transition-colors cursor-pointer"
                  >
                    <span>Launch Interactive Demo</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 4B — IVORY ENGINEERING BRIEFS (nualt Blog Parity)
            ================================================================= */}
        <section
          id="briefs"
          data-surface="ivory"
          className="bg-[#F4F2E8] text-[#0755B5] dark:bg-[#061529] dark:text-[#F2F0E6] py-20 lg:py-24 border-b border-[#0755B5]/25 dark:border-[#8FBAED]/25"
        >
          <div className="mx-auto max-w-[1600px] px-5 sm:px-10 space-y-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0755B5]/80 dark:text-[#7FB2F2] mb-3">
                  Technical Briefs · Architecture Docs
                </p>
                <h2 className="font-display text-[34px] sm:text-[44px] font-normal leading-[1.08] tracking-[-0.025em] text-[#0755B5] dark:text-[#F4F2E8]">
                  <RollingText lines={['Documented by design.']} />
                </h2>
              </div>
              <Link
                to="/docs"
                className="inline-flex items-center gap-2 font-mono text-[12px] text-[#0755B5] dark:text-[#7FB2F2] underline underline-offset-4 hover:opacity-75 whitespace-nowrap"
              >
                <span>Open documentation</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 border border-[#0755B5]/30 dark:border-[#8FBAED]/30 bg-[#FAF8F1] dark:bg-[#0B213E] divide-y md:divide-y-0 md:divide-x divide-dashed divide-[#0755B5]/35 dark:divide-[#8FBAED]/30">
              {ENGINEERING_BRIEFS.map((brief, idx) => (
                <Reveal key={brief.code} delayMs={idx * 70} className="flex flex-col">
                  <Link
                    to={`/docs?doc=${docSlugForBrief(brief.file)}`}
                    className="group flex h-full flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0755B5]"
                  >
                    <div>
                      <div className="fs-media-shimmer h-[160px] border-b border-dashed border-[#0755B5]/30 dark:border-[#8FBAED]/25 bg-[#EAE6D7]/55 dark:bg-[#061529]/50 text-[#0755B5] dark:text-[#7FB2F2] p-2">
                        <BlueprintMazeGraphic variant={brief.variant} />
                      </div>
                      <div className="p-6 space-y-3">
                        <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-[#0755B5]/80 dark:text-[#8FBAED]">
                          <span>{brief.code}</span>
                          <span>{brief.tag}</span>
                        </div>
                        <h3 className="font-display text-[20px] font-medium leading-snug tracking-[-0.02em] text-[#0755B5] dark:text-[#F4F2E8] group-hover:underline underline-offset-4">
                          {brief.title}
                        </h3>
                        <p className="text-[13px] leading-relaxed text-[#0B2548]/85 dark:text-[#CBD9EC]">
                          {brief.summary}
                        </p>
                      </div>
                    </div>
                    <div className="px-6 py-3.5 border-t border-dashed border-[#0755B5]/28 dark:border-[#8FBAED]/25 flex items-center justify-between font-mono text-[11px] text-[#0755B5] dark:text-[#7FB2F2]">
                      <span>{brief.file}</span>
                      <PixelArrow className="h-3.5 w-3.5" color="currentColor" />
                    </div>
                  </Link>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <BlueprintRouteStrip />

        {/* =================================================================
            SECTION 5 — COBALT DETERMINISTIC PRICING AUDIT & RULES
            ================================================================= */}
        <section
          id="pricing"
          data-surface="cobalt"
          className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] border-b border-[#F4F2E8]/28 py-20 lg:py-28"
        >
          <div className="mx-auto max-w-[1600px] px-5 sm:px-10 space-y-12">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F4F2E8]/75 mb-3">
                  Deterministic Pricing Audit · Live Formulas
                </p>
                <h2 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.08] tracking-[-0.03em]">
                  <RollingText lines={['Transparent math.', 'Zero black-box savings.']} />
                </h2>
              </div>
              <p className="text-[14px] text-[#F4F2E8]/85 max-w-md leading-relaxed">
                Every scenario below runs FinSight&apos;s real deterministic formula functions directly
                in TypeScript against documented AWS On-Demand catalog rates.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Stacked Rule List (echoing nualt open-source card list) */}
              <div className="lg:col-span-5 space-y-3">
                {SAVINGS_SCENARIOS.map((sc) => {
                  const active = sc.id === selectedScenarioId;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setSelectedScenarioId(sc.id)}
                      className={cn(
                        'w-full text-left border px-5 py-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4F2E8]',
                        active
                          ? 'bg-[#F4F2E8] text-[#0755B5] border-[#F4F2E8]'
                          : 'bg-[#F4F2E8]/8 text-[#F4F2E8] border-[#F4F2E8]/32 hover:bg-[#F4F2E8]/16'
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-[11px] opacity-75">
                          {sc.code} · {sc.ruleId}
                        </span>
                        <span className="font-pixel text-[18px] leading-none">
                          {formatCurrency(sc.monthlyEstimate)}
                        </span>
                      </div>
                      <p className="mt-2 font-display text-[19px] font-medium tracking-[-0.02em]">
                        {sc.label}
                      </p>
                    </button>
                  );
                })}

                <div className="pt-2 space-y-2">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/70 px-1">
                    Additional Active Scanner Rules
                  </p>
                  {SECONDARY_RULES.map((rule) => (
                    <div
                      key={rule.code}
                      className="border border-dashed border-[#F4F2E8]/30 px-4 py-3 flex items-center justify-between gap-3 bg-[#F4F2E8]/4"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-[10px] text-[#F4F2E8]/70">
                          {rule.code} · {rule.ruleId}
                        </p>
                        <p className="text-[13px] font-medium text-[#F4F2E8] truncate">
                          {rule.title}
                        </p>
                      </div>
                      <span className="hidden sm:inline font-mono text-[10px] text-[#F4F2E8]/75 shrink-0">
                        {rule.basis}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Formula Ledger Panel */}
              <div className="lg:col-span-7 border border-[#F4F2E8]/40 bg-[#F4F2E8] text-[#0B2548]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[#0755B5]/35 px-6 py-4 bg-[#EAE6D7]">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#0755B5]">
                      {activeScenario.code} · {activeScenario.ruleId}
                    </p>
                    <h3 className="font-display text-[22px] font-medium text-[#0755B5]">
                      {activeScenario.label}
                    </h3>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#0755B5]/80">
                      Est. Monthly Savings (Not Realized)
                    </p>
                    <p className="font-pixel text-[32px] leading-none text-[#0755B5] mt-1">
                      <AnimatedCurrency value={activeScenario.monthlyEstimate} />
                    </p>
                  </div>
                </div>

                {/* Live 2.5D Isometric Current vs Target vs Reclaimed Cost Diagram */}
                <SavingsBreakdownIso
                  currentMonthly={activeScenario.currentMonthly}
                  targetMonthly={activeScenario.targetMonthly}
                  monthlySavings={activeScenario.monthlyEstimate}
                />

                <dl className="divide-y divide-dashed divide-[#0755B5]/28 text-[13px]">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-3.5">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Resource</dt>
                    <dd className="sm:col-span-2 font-medium">{activeScenario.resourceType}</dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-3.5">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Quantity</dt>
                    <dd className="sm:col-span-2 font-mono text-[12px]">{activeScenario.quantity}</dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-3.5">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Unit Price</dt>
                    <dd className="sm:col-span-2 font-mono text-[12px]">{activeScenario.unitPrice}</dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-3.5">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Catalog Source</dt>
                    <dd className="sm:col-span-2">{activeScenario.pricingSource}</dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-4 bg-[#E2ECF8]/55">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5] font-semibold">
                      Formula
                    </dt>
                    <dd className="sm:col-span-2 font-mono text-[13px] font-semibold text-[#0755B5]">
                      {activeScenario.formula}
                    </dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-3.5">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Confidence</dt>
                    <dd className="sm:col-span-2 font-medium">{activeScenario.confidence}</dd>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-6 py-4">
                    <dt className="font-mono text-[11px] uppercase text-[#0755B5]">Caveats</dt>
                    <dd className="sm:col-span-2 text-[#0B2548]/85 leading-relaxed">
                      {activeScenario.caveats}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 6 — IVORY NUMBERED FAQ ACCORDION MATRIX
            ================================================================= */}
        <section
          id="faq"
          data-surface="ivory"
          className="bg-[#F4F2E8] text-[#0755B5] dark:bg-[#061529] dark:text-[#F2F0E6] py-20 lg:py-28"
        >
          <div className="mx-auto max-w-[1440px] px-5 sm:px-10">
            <div className="pb-10 border-b border-[#0755B5]/30 dark:border-[#8FBAED]/30 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0755B5]/80 dark:text-[#7FB2F2] mb-3">
                  Technical FAQ · 04 Categories
                </p>
                <h2 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.08] tracking-[-0.03em] text-[#0755B5] dark:text-[#F4F2E8]">
                  <RollingText lines={['Frequently asked', 'questions.']} />
                </h2>
              </div>
              <Link
                to="/docs"
                className="font-mono text-[12px] text-[#0755B5] dark:text-[#7FB2F2] underline underline-offset-4 hover:opacity-75 whitespace-nowrap"
              >
                Read full architecture docs →
              </Link>
            </div>

            <div className="divide-y divide-[#0755B5]/30 dark:divide-[#8FBAED]/30">
              {FAQ_GROUPS.map((group) => (
                <div
                  key={group.index}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6 py-8 lg:py-10"
                >
                  {/* Left Index Rail */}
                  <div className="lg:col-span-4 flex items-baseline gap-4">
                    <span className="font-pixel text-[20px] text-[#0755B5] dark:text-[#7FB2F2]">
                      {group.index}
                    </span>
                    <h3 className="font-display text-[20px] font-medium tracking-[-0.02em] text-[#0755B5] dark:text-[#F4F2E8]">
                      {group.category}
                    </h3>
                  </div>

                  {/* Right Dashed Accordion Matrix */}
                  <div className="lg:col-span-8 divide-y divide-dashed divide-[#0755B5]/35 dark:divide-[#8FBAED]/30 border-t lg:border-t-0 border-dashed border-[#0755B5]/35 pt-4 lg:pt-0">
                    {group.items.map((faq, idx) => {
                      const key = `${group.index}-${idx}`;
                      const isOpen = openFaqKey === key;
                      return (
                        <div key={key} className="py-4 first:pt-0 last:pb-0">
                          <button
                            type="button"
                            onClick={() => setOpenFaqKey(isOpen ? '' : key)}
                            aria-expanded={isOpen}
                            className="flex w-full items-center justify-between gap-4 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0755B5] py-1"
                          >
                            <span className="font-display text-[17px] font-medium text-[#0B2548] dark:text-[#F4F2E8]">
                              {faq.q}
                            </span>
                            <Plus
                              className={cn(
                                'h-4 w-4 shrink-0 text-[#0755B5] dark:text-[#7FB2F2] transition-transform duration-200',
                                isOpen && 'rotate-45'
                              )}
                            />
                          </button>
                          <div className="fs-accordion-panel" data-open={isOpen ? 'true' : 'false'}>
                            <div className="fs-accordion-inner">
                              <p className="pt-2.5 pr-8 text-[14px] leading-relaxed text-[#0B2548]/85 dark:text-[#CBD9EC]">
                                {faq.a}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =================================================================
            SECTION 7 — COBALT FINAL CTA + IVORY TYPING CODE WINDOW
            ================================================================= */}
        <section
          data-surface="cobalt"
          className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] border-t border-[#F4F2E8]/28 py-20 lg:py-28"
        >
          <div className="mx-auto max-w-[1600px] px-5 sm:px-10 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F4F2E8]/75">
                Start Read-Only · Zero AWS Risk
              </p>
              <h2 className="font-display text-[38px] sm:text-[54px] font-medium leading-[1.04] tracking-[-0.035em]">
                <RollingText lines={['Audit every dollar', 'before you optimize.']} />
              </h2>
              <p className="text-[15px] leading-relaxed text-[#F4F2E8]/85 max-w-lg">
                Launch the interactive demo workstation immediately with deterministic AWS data, or
                review the read-only IAM contract and engineering documentation.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleExploreFinSight}
                  className="group inline-flex h-11 items-center gap-2.5 bg-[#F4F2E8] px-6 text-[13px] font-semibold text-[#0755B5] hover:bg-[#EAE6D7] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Explore FinSight</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>
                <Link
                  to="/docs"
                  className="inline-flex h-11 items-center gap-2 border border-[#F4F2E8]/60 px-6 text-[13px] font-medium text-[#F4F2E8] hover:bg-[#F4F2E8]/12 transition-colors whitespace-nowrap"
                >
                  Architecture Docs
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-center gap-0 border border-[#F4F2E8]/35 w-fit">
                <button
                  type="button"
                  onClick={() => setCodeTab('ts')}
                  className={cn(
                    'px-3.5 py-1.5 font-mono text-[11px] font-medium cursor-pointer transition-colors',
                    codeTab === 'ts'
                      ? 'bg-[#F4F2E8] text-[#0755B5]'
                      : 'text-[#F4F2E8] hover:bg-[#F4F2E8]/12'
                  )}
                >
                  finsight-contract.ts
                </button>
                <button
                  type="button"
                  onClick={() => setCodeTab('json')}
                  className={cn(
                    'px-3.5 py-1.5 border-l border-[#F4F2E8]/35 font-mono text-[11px] font-medium cursor-pointer transition-colors',
                    codeTab === 'json'
                      ? 'bg-[#F4F2E8] text-[#0755B5]'
                      : 'text-[#F4F2E8] hover:bg-[#F4F2E8]/12'
                  )}
                >
                  iam-policy.json
                </button>
              </div>

              <TypingCodeWindow
                key={codeTab}
                filename={codeTab === 'ts' ? 'finsight-contract.ts' : 'iam-readonly-policy.json'}
                code={codeTab === 'ts' ? TS_POLICY_SNIPPET : iamJsonSnippet}
              />
            </div>
          </div>
        </section>
      </main>

      {/* =================================================================
          SECTION 8 — MOSAIC TRANSITION + FOOTER + STRIPED WORDMARK
          ================================================================= */}
      <BlueprintMosaic />

      <footer
        data-surface="cobalt"
        className="bg-[#0755B5] text-[#F4F2E8] dark:bg-[#0A3E82] pt-14"
      >
        <div className="mx-auto max-w-[1600px] px-5 sm:px-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[#F4F2E8]/30 divide-y sm:divide-y-0 sm:divide-x divide-[#F4F2E8]/30">
            <div className="p-6 space-y-3">
              <div className="flex items-center gap-2.5">
                <FinSightMark className="h-6 w-6" inverted />
                <span className="font-display text-[17px] font-bold tracking-[-0.03em]">
                  FinSight
                </span>
              </div>
              <p className="text-[13px] leading-relaxed text-[#F4F2E8]/80">
                AWS Cloud Financial Intelligence Platform built around read-only IAM posture,
                evidence-backed findings, and deterministic savings math.
              </p>
            </div>

            <div className="p-6 space-y-2.5 text-[13px]">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/65 mb-3">
                Platform
              </p>
              <a href="#capabilities" className="block hover:opacity-75">Capabilities</a>
              <a href="#workflow" className="block hover:opacity-75">Workflow</a>
              <a href="#pricing" className="block hover:opacity-75">Pricing Audit</a>
              <a href="#faq" className="block hover:opacity-75">FAQ</a>
            </div>

            <div className="p-6 space-y-2.5 text-[13px]">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/65 mb-3">
                Workspace
              </p>
              <button type="button" onClick={handleExploreFinSight} className="block hover:opacity-75 cursor-pointer text-left">
                Open Demo App
              </button>
              <Link to="/docs" className="block hover:opacity-75">Documentation</Link>
              <Link to="/login" className="block hover:opacity-75">Sign in</Link>
              <Link to="/signup" className="block hover:opacity-75">Create account</Link>
            </div>

            <div className="p-6 space-y-2.5 text-[13px]">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F2E8]/65 mb-3">
                Governance
              </p>
              <Link to="/privacy" className="block hover:opacity-75">Privacy Notice (Draft)</Link>
              <Link to="/terms" className="block hover:opacity-75">Terms of Use (Draft)</Link>
              <p className="pt-2 font-mono text-[10px] text-[#F4F2E8]/70">
                READ-ONLY · NO AUTO-MUTATIONS
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 py-5 font-mono text-[11px] text-[#F4F2E8]/75">
            <span>© {new Date().getFullYear()} FinSight — Portfolio Engineering Edition</span>
            <span>Simulated AWS dataset · Live AWS validation pending</span>
          </div>
        </div>

        {/* Massive Oversized Horizontal-Stripe Footer Wordmark */}
        <StripedWordmark className="pt-2 pb-1 px-2 sm:px-6" />
      </footer>

      {/* Sharp 0px Full-Screen Screenshot Lightbox */}
      {lightboxOpen && (
        <dialog
          open
          aria-label="FinSight workstation screenshot preview"
          onCancel={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-[#061529]/90 p-4 sm:p-8 fs-page-appear"
        >
          <div
            className="flex max-h-[92vh] w-full max-w-[1360px] flex-col border border-[#F4F2E8]/45 bg-[#F4F2E8] text-[#0755B5] dark:bg-[#0B213E] dark:text-[#F4F2E8] dark:border-[#8FBAED]/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30 px-4 sm:px-6 py-3 bg-[#EAE6D7] dark:bg-[#061529]">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em]">
                FIG. 03 — WORKSTATION PREVIEW
              </span>
              <div className="flex items-center gap-2">
                <div className="flex items-center border border-[#0755B5]/30 dark:border-[#8FBAED]/30">
                  <button
                    type="button"
                    onClick={() => setActiveScreenshot('overview')}
                    className={cn(
                      'px-3 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                      activeScreenshot === 'overview'
                        ? 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
                        : 'text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC]'
                    )}
                  >
                    Overview
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveScreenshot('findings')}
                    className={cn(
                      'px-3 py-1 border-l border-[#0755B5]/30 dark:border-[#8FBAED]/30 font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                      activeScreenshot === 'findings'
                        ? 'bg-[#0755B5] text-[#F4F2E8] dark:bg-[#F4F2E8] dark:text-[#061529]'
                        : 'text-[#0755B5] hover:bg-[#0755B5]/10 dark:text-[#CBD9EC]'
                    )}
                  >
                    Findings Ledger
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close screenshot preview"
                  className="inline-flex h-8 items-center gap-1.5 border border-[#0755B5]/40 dark:border-[#8FBAED]/40 px-2.5 font-mono text-[11px] font-medium hover:bg-[#0755B5] hover:text-[#F4F2E8] dark:hover:bg-[#F4F2E8] dark:hover:text-[#061529] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Close · ESC</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#061529]/5 dark:bg-[#061529] p-3 sm:p-5 flex items-center justify-center">
              <img
                src={activeScreenshot === 'overview' ? overviewScreenshot : findingsScreenshot}
                alt={
                  activeScreenshot === 'overview'
                    ? 'Expanded view of FinSight Overview dashboard'
                    : 'Expanded view of FinSight Findings ledger'
                }
                className="max-h-[72vh] w-auto max-w-full border border-[#0755B5]/30 dark:border-[#8FBAED]/30 bg-white block"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#0755B5]/35 dark:border-[#8FBAED]/30 px-4 sm:px-6 py-2.5 font-mono text-[11px] text-[#0B2548] dark:text-[#CBD9EC]">
              <span>
                {activeScreenshot === 'overview'
                  ? 'Simulated AWS portfolio account · Multi-region spend variance & savings summary'
                  : 'Canonical VPC / EIP service mapping · URL-synced filters & evidence links'}
              </span>
              <span className="text-[10px] uppercase tracking-[0.1em] text-[#0755B5] dark:text-[#8FBAED]">
                DEMO DATASET
              </span>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
