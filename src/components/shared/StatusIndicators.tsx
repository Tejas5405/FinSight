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
      text: 'text-[#B91C1C] dark:text-[#F87171]',
      icon: <ShieldAlert className="h-3.5 w-3.5 shrink-0" />,
    },
    high: {
      label: 'High',
      text: 'text-[#854D0E] dark:text-[#FBBF24]',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
    },
    medium: {
      label: 'Medium',
      text: 'text-[#1D4ED8] dark:text-[#60A5FA]',
      icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
    },
    low: {
      label: 'Low',
      text: 'text-[#525C55] dark:text-[#A2ACA5]',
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
      text: 'text-[#854D0E] dark:text-[#FBBF24]',
      icon: <CircleDot className="h-3.5 w-3.5 shrink-0" />,
    },
    accepted: {
      label: 'Accepted',
      text: 'text-[#245C46] dark:text-[#6EE7B7]',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    ignored: {
      label: 'Ignored',
      text: 'text-[#525C55] dark:text-[#A2ACA5]',
      icon: <Slash className="h-3.5 w-3.5 shrink-0" />,
    },
    resolved: {
      label: 'Resolved',
      text: 'text-[#1E6B4B] dark:text-[#C9E879]',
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
    not_reviewed: { label: 'Not Reviewed', text: 'text-[#854D0E] dark:text-[#FBBF24]' },
    approved: { label: 'Approved (Human)', text: 'text-[#245C46] dark:text-[#6EE7B7]' },
    rejected: { label: 'Rejected', text: 'text-[#B91C1C] dark:text-[#F87171]' },
  };
  const item = map[approval];
  return <span className={cn('text-xs font-medium whitespace-nowrap', item.text)}>{item.label}</span>;
}

export function ScanStatusLabel({ status }: { status: ScanStatus }) {
  const map: Record<ScanStatus, { label: string; text: string }> = {
    completed: { label: 'Completed', text: 'text-[#245C46] dark:text-[#6EE7B7]' },
    running: { label: 'Running', text: 'text-[#1D4ED8] dark:text-[#60A5FA]' },
    failed: { label: 'Failed', text: 'text-[#B91C1C] dark:text-[#F87171]' },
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
      ? 'text-[#245C46] dark:text-[#6EE7B7]'
      : confidence === 'medium'
      ? 'text-[#854D0E] dark:text-[#FBBF24]'
      : 'text-[#525C55] dark:text-[#A2ACA5]';
  return <span className={cn('text-xs font-medium whitespace-nowrap', color)}>{label}</span>;
}

export function AdvisoryBanner({
  tone = 'amber',
  title,
  message,
}: {
  tone?: 'amber' | 'neutral';
  title: string;
  message: string;
}) {
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-lg border px-4 py-3 text-xs leading-relaxed',
        tone === 'amber'
          ? 'border-[#854D0E]/30 bg-[#FDF7EC] text-[#5C3D0E] dark:border-[#D89B45]/35 dark:bg-[#2A2112] dark:text-[#F5DBA7]'
          : 'border-[#DDD9CD] bg-[#ECE9DF]/70 text-[#171D19] dark:border-[#27322D] dark:bg-[#161D1A] dark:text-[#ECEAE2]'
      )}
    >
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#854D0E] dark:text-[#D89B45]" />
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
}: {
  title?: string;
  message?: string;
  where?: string;
  recovery?: string;
  error?: unknown;
  onRetry?: () => void;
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
      className="flex flex-col items-center justify-center gap-3 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-6 py-10 text-center dark:border-[#7F1D1D] dark:bg-[#2B1517]"
    >
      <AlertCircle className="h-7 w-7 text-[#B91C1C] dark:text-[#F87171]" />
      <div className="space-y-1.5 max-w-md">
        <h3 className="text-sm font-semibold text-[#171D19] dark:text-[#ECEAE2]">{title}</h3>
        {resolvedWhere && (
          <p className="font-mono text-[11px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
            Location: {resolvedWhere}
          </p>
        )}
        <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">{resolvedMessage}</p>
        <p className="text-xs text-[#171D19] dark:text-[#ECEAE2]">
          <span className="font-semibold">Next step:</span> {resolvedRecovery}
        </p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Request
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
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#CCC7B8] bg-[#FAF9F5] px-6 py-12 text-center dark:border-[#27322D] dark:bg-[#131916]">
      <Info className="h-6 w-6 text-[#525C55] dark:text-[#A2ACA5]" />
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-semibold text-[#171D19] dark:text-[#ECEAE2]">{title}</h3>
        <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">{description}</p>
      </div>
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
