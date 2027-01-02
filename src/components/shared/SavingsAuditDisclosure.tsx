import * as React from 'react';
import { Calculator, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { deriveSavingsAuditDetails } from '../../lib/savings';
import { cn, formatCurrency, formatDateTime } from '../../lib/utils';
import type { Finding } from '../../types';
import { ConfidenceLabel } from './StatusIndicators';

export function SavingsAuditDisclosure({
  finding,
  amountOverride,
  compact = false,
  defaultExpanded = false,
}: {
  finding: Finding;
  amountOverride?: number;
  compact?: boolean;
  defaultExpanded?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultExpanded);
  const amount = amountOverride ?? finding.savings.monthlyUsd;
  const audit = React.useMemo(() => deriveSavingsAuditDetails(finding), [finding]);

  return (
    <div className="space-y-2">
      <div className={cn('flex items-center gap-2', compact ? 'justify-end' : 'justify-between')}>
        <span
          className="font-mono text-sm font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums"
          title="Estimated monthly savings, not realized"
        >
          {formatCurrency(amount)}/mo{' '}
          {!compact && (
            <span className="font-sans text-[11px] font-normal text-fs-ink-muted">
              (est., not realized)
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          aria-expanded={open}
          aria-label={`${open ? 'Hide' : 'Inspect'} savings calculation for ${finding.resourceId}`}
          className="inline-flex h-7 items-center gap-1 rounded-none border border-fs-border bg-fs-surface-subtle px-2 text-[11px] font-medium text-fs-ink transition-colors duration-150 hover:bg-fs-cobalt-soft/60 dark:hover:bg-fs-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt cursor-pointer whitespace-nowrap"
        >
          <Calculator className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
          <span>{open ? 'Hide math' : 'Formula'}</span>
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-none border border-fs-border bg-fs-surface-subtle/60 p-3 text-left text-xs space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-fs-border-subtle pb-2">
            <span className="font-semibold text-fs-ink">
              Deterministic Savings Breakdown · Estimated, Not Realized
            </span>
            <ConfidenceLabel confidence={audit.confidence} />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-medium text-fs-ink-muted">Formula</p>
              <p className="mt-0.5 font-mono text-[11px] text-fs-ink break-words">
                {audit.formula}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-fs-ink-muted">Price Source & Retrieval</p>
              <p className="mt-0.5 text-[11px] text-fs-ink">
                {audit.pricingSource}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-fs-ink-muted tabular-nums">
                Retrieved {formatDateTime(audit.retrievedAt)}
              </p>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-fs-ink-muted">Inputs Used</p>
            <ul className="mt-1 space-y-0.5 text-[11px] font-mono text-fs-ink">
              {audit.inputsSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-1.5 rounded-none border border-fs-warning/30 bg-fs-warning-soft px-2.5 py-2 text-[11px] text-fs-warning-ink">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-fs-warning" />
            <div className="space-y-1">
              <p className="font-semibold">
                Limitations (AI never calculates or alters these figures):
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                {audit.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
