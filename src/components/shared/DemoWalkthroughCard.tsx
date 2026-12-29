import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  RotateCcw,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { finSightApi } from '../../api';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { SpotlightCard } from '../ui/interactive';

export const DEMO_WALKTHROUGH_STORAGE_KEY = 'finsight.demoWalkthrough.dismissed.v1';

interface WalkthroughStep {
  id: string;
  label: string;
  detail: string;
  to: string;
}

const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'findings',
    label: 'Inspect Findings',
    detail: 'All 6 rules, regions & filters',
    to: '/app/findings',
  },
  {
    id: 'evidence',
    label: 'Audit Formula & Evidence',
    detail: 'RDS Multi-AZ + telemetry proof',
    to: '/app/findings/fnd-1002',
  },
  {
    id: 'null-telemetry',
    label: 'See N/A Telemetry Handling',
    detail: 'Unattached EBS omits fake CPU',
    to: '/app/findings/fnd-1004',
  },
  {
    id: 'remediation',
    label: 'Review Remediation Plan',
    detail: 'Human-gated CLI & Terraform',
    to: '/app/remediation',
  },
  {
    id: 'scans',
    label: 'Compare Historical Scans',
    detail: 'New vs resolved drift',
    to: '/app/scans',
  },
  {
    id: 'costs',
    label: 'Explore Cost Drivers',
    detail: '7d/30d/90d + null pending day',
    to: '/app/costs',
  },
];

export function DemoWalkthroughCard({
  onDismiss,
  onOpenAssistant,
}: {
  onDismiss: () => void;
  onOpenAssistant?: () => void;
}) {
  const queryClient = useQueryClient();
  const [resetting, setResetting] = React.useState(false);
  const [resetDone, setResetDone] = React.useState(false);
  const [mobileExpanded, setMobileExpanded] = React.useState(false);

  const handleReset = async () => {
    if (!finSightApi.resetDemoData) return;
    setResetting(true);
    setResetDone(false);
    try {
      await finSightApi.resetDemoData();
      await queryClient.invalidateQueries();
      setResetDone(true);
      window.setTimeout(() => setResetDone(false), 3000);
    } finally {
      setResetting(false);
    }
  };

  return (
    <Card
      aria-label="Guided demo walkthrough"
      data-testid="demo-walkthrough-card"
      className="relative overflow-hidden border-fs-border bg-fs-surface"
    >
      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex flex-1 items-start sm:items-center gap-2.5 min-w-0 pr-8 sm:pr-0">
          <Compass
            className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 text-fs-teal-deep dark:text-fs-teal"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-fs-ink">
              Interactive Walkthrough (Simulated AWS Dataset)
            </h2>
            <p className="mt-0.5 text-[11px] text-fs-ink-muted leading-snug hidden sm:block">
              Audit deterministic formulas, evidence guardrails, scan diffs, and human-gated remediation plans.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
          <button
            type="button"
            onClick={() => setMobileExpanded((prev) => !prev)}
            aria-expanded={mobileExpanded}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-fs-border bg-fs-surface-subtle/60 px-2.5 text-[11px] font-medium text-fs-ink hover:bg-fs-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal sm:hidden cursor-pointer"
          >
            <span>{mobileExpanded ? 'Hide 6 steps' : 'Show 6 steps'}</span>
            {mobileExpanded ? (
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          {onOpenAssistant && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              onClick={onOpenAssistant}
            >
              Try Assistant
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            onClick={handleReset}
            disabled={resetting}
            data-testid="walkthrough-reset-button"
          >
            <RotateCcw className={`h-3 w-3 ${resetting ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{resetDone ? 'Reset Complete' : 'Reset Demo'}</span>
          </Button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss demo walkthrough"
            className="absolute right-2.5 top-2.5 sm:static flex h-7 w-7 items-center justify-center rounded-md text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Hairline-divided step grid (no nested bordered sub-cards) */}
      <ol
        className={`${
          mobileExpanded ? 'grid' : 'hidden'
        } sm:grid grid-cols-1 border-t border-fs-border-subtle bg-fs-border-subtle gap-px sm:grid-cols-2 lg:grid-cols-3`}
      >
        {WALKTHROUGH_STEPS.map((step, idx) => (
          <li key={step.id} className="bg-fs-surface">
            <SpotlightCard className="h-full">
              <Link
                to={step.to}
                className="group flex h-full items-center justify-between gap-2 px-4 py-2 text-left transition-colors hover:bg-fs-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fs-teal"
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-xs font-medium text-fs-ink">
                    <span className="font-mono text-[10px] text-fs-ink-muted tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate">{step.label}</span>
                  </span>
                  <span className="mt-0.5 block pl-5 text-[11px] text-fs-ink-muted truncate">
                    {step.detail}
                  </span>
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-fs-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-fs-teal-deep dark:group-hover:text-fs-teal motion-reduce:transform-none"
                  aria-hidden="true"
                />
              </Link>
            </SpotlightCard>
          </li>
        ))}
      </ol>
    </Card>
  );
}
