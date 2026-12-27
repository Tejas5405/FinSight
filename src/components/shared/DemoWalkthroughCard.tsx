import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  RotateCcw,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { finSightApi } from '../../api';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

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
      className="relative border-fs-border bg-fs-surface px-4 py-3.5"
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex flex-1 items-start gap-2.5 min-w-0 pr-8 sm:pr-0">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-fs-border bg-fs-surface-subtle text-fs-teal-deep dark:text-fs-teal">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-fs-ink">
              Interactive Portfolio Walkthrough (Simulated AWS Dataset)
            </h2>
            <p className="mt-0.5 text-[11px] text-fs-ink-muted leading-relaxed">
              Explore deterministic formulas, evidence guardrails, scan diffs, and human-gated remediation plans. No live AWS credentials required.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pl-9 sm:pl-0">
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
            className="absolute right-3 top-3 sm:static flex h-7 w-7 items-center justify-center rounded-md text-fs-ink-muted hover:bg-fs-surface-subtle hover:text-fs-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {WALKTHROUGH_STEPS.map((step, idx) => (
          <li key={step.id}>
            <Link
              to={step.to}
              className="group flex items-center justify-between gap-2 rounded-md border border-fs-border-subtle bg-fs-surface-subtle/50 px-3 py-2 text-left transition-colors hover:border-fs-teal/45 hover:bg-fs-surface-subtle"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-xs font-medium text-fs-ink">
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
                className="h-3.5 w-3.5 shrink-0 text-fs-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-fs-teal-deep dark:group-hover:text-fs-teal"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
