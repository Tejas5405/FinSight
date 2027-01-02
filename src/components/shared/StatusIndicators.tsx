import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Info,
  RefreshCw,
  ShieldAlert,
  Slash,
} from 'lucide-react';
import { FinSightApiError } from '../../api/client';
import { cn } from '../../lib/utils';
import type {
  ConfidenceLevel,
  FindingStatus,
  RemediationApproval,
  ScanStatus,
  Severity,
} from '../../types';
import { Button } from '../ui/button';

export function SeverityLabel({ severity }: { severity: Severity }) {
  const styles: Record<Severity, { label: string; text: string; icon: React.ReactNode }> = {
    critical: {
      label: 'Critical',
      text: 'text-fs-critical',
      icon: <ShieldAlert className="h-3.5 w-3.5 shrink-0" />,
    },
    high: {
      label: 'High',
      text: 'text-fs-warning',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
    },
    medium: {
      label: 'Medium',
      text: 'text-fs-info',
      icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
    },
    low: {
      label: 'Low',
      text: 'text-fs-ink-muted',
      icon: <Info className="h-3.5 w-3.5 shrink-0" />,
    },
  };

  const cfg = styles[severity];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap', cfg.text)}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
}

export function StatusLabel({ status }: { status: FindingStatus }) {
  const styles: Record<FindingStatus, { label: string; text: string; icon: React.ReactNode }> = {
    open: {
      label: 'Open',
      text: 'text-fs-warning',
      icon: <CircleDot className="h-3.5 w-3.5 shrink-0" />,
    },
    accepted: {
      label: 'Accepted',
      text: 'text-fs-teal-deep dark:text-fs-teal',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    ignored: {
      label: 'Ignored',
      text: 'text-fs-ink-muted',
      icon: <Slash className="h-3.5 w-3.5 shrink-0" />,
    },
    resolved: {
      label: 'Resolved',
      text: 'text-fs-success',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
  };

  const cfg = styles[status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap', cfg.text)}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
}

export function DecisionLabel({ approval }: { approval: RemediationApproval }) {
  const map: Record<RemediationApproval, { label: string; text: string }> = {
    not_reviewed: { label: 'Not Reviewed', text: 'text-fs-warning' },
    approved: { label: 'Approved (Human)', text: 'text-fs-success' },
    rejected: { label: 'Rejected', text: 'text-fs-critical' },
  };
  const item = map[approval];
  return <span className={cn('text-xs font-medium whitespace-nowrap', item.text)}>{item.label}</span>;
}

export function ScanStatusLabel({ status }: { status: ScanStatus }) {
  const map: Record<ScanStatus, { label: string; text: string }> = {
    completed: { label: 'Completed', text: 'text-fs-success' },
    running: { label: 'Running', text: 'text-fs-info' },
    failed: { label: 'Failed', text: 'text-fs-critical' },
  };
  const item = map[status];
  return <span className={cn('text-xs font-medium whitespace-nowrap', item.text)}>{item.label}</span>;
}

export function ConfidenceLabel({ confidence }: { confidence: ConfidenceLevel }) {
  const label =
    confidence === 'high'
      ? 'High confidence'
      : confidence === 'medium'
      ? 'Medium confidence'
      : 'Low confidence';
  const color =
    confidence === 'high'
      ? 'text-fs-teal-deep dark:text-fs-teal'
      : confidence === 'medium'
      ? 'text-fs-warning'
      : 'text-fs-ink-muted';
  return <span className={cn('text-xs font-medium whitespace-nowrap', color)}>{label}</span>;
}

export function AdvisoryBanner({
  tone = 'amber',
  title,
  message,
}: {
  tone?: 'amber' | 'neutral' | 'info';
  title: string;
  message: string;
}) {
  const icon =
    tone === 'amber' ? (
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-fs-warning" />
    ) : (
      <Info
        className={cn(
          'h-4 w-4 shrink-0 mt-0.5',
          tone === 'info' ? 'text-fs-info' : 'text-fs-ink-muted'
        )}
      />
    );

  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-none border px-4 py-3 text-xs leading-relaxed',
        tone === 'amber'
          ? 'border-fs-warning/30 bg-fs-warning-soft text-fs-warning-ink'
          : tone === 'info'
          ? 'border-fs-info/25 bg-fs-info-soft text-fs-ink'
          : 'border-fs-border bg-fs-surface-subtle text-fs-ink'
      )}
    >
      {icon}
      <div className="space-y-0.5">
        <p className="font-semibold">{title}</p>
        <p className="opacity-90">{message}</p>
      </div>
    </div>
  );
}

export function ErrorStateCard({
  title = 'Unable to load FinOps data',
  message,
  where,
  recovery,
  error,
  onRetry,
  retryLabel = 'Retry Request',
}: {
  title?: string;
  message?: string;
  where?: string;
  recovery?: string;
  error?: unknown;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const apiErr = error instanceof FinSightApiError ? error : null;
  const resolvedMessage =
    message ??
    apiErr?.message ??
    (error instanceof Error ? error.message : 'An unexpected error occurred while reading workspace data.');
  const resolvedWhere = where ?? apiErr?.where;
  const resolvedRecovery =
    recovery ?? apiErr?.recovery ?? 'Retry the request or disable Simulated Error Mode in Settings.';

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-none border border-fs-critical/35 bg-fs-critical-soft px-6 py-10 text-center"
    >
      <AlertCircle className="h-7 w-7 text-fs-critical" />
      <div className="space-y-1.5 max-w-md">
        <h3 className="text-sm font-semibold text-fs-ink">{title}</h3>
        {resolvedWhere && (
          <p className="font-mono text-[11px] font-medium text-fs-critical">
            Location: {resolvedWhere}
          </p>
        )}
        <p className="text-xs text-fs-ink-muted">{resolvedMessage}</p>
        <p className="text-xs text-fs-ink">
          <span className="font-semibold">Next step:</span> {resolvedRecovery}
        </p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

export function EmptyStateCard({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-none border border-dashed border-fs-border bg-fs-surface-subtle/40 px-6 py-12 text-center">
      <Info className="h-6 w-6 text-fs-ink-muted" />
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-semibold text-fs-ink">{title}</h3>
        <p className="text-xs text-fs-ink-muted">{description}</p>
      </div>
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
