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
          className="font-mono text-sm font-semibold text-[#245C46] dark:text-[#6EE7B7] tabular-nums"
          title="Estimated monthly savings, not realized"
        >
          {formatCurrency(amount)}/mo{' '}
          {!compact && (
            <span className="font-sans text-[11px] font-normal text-[#525C55] dark:text-[#A2ACA5]">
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
          className="inline-flex h-7 items-center gap-1 rounded border border-[#DDD9CD] bg-[#FAF9F5] px-2 text-[11px] font-medium text-[#171D19] transition-colors hover:bg-[#ECE9DF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245C46] dark:border-[#27322D] dark:bg-[#1D2723] dark:text-[#ECEAE2] dark:hover:bg-[#24302B] cursor-pointer whitespace-nowrap"
        >
          <Calculator className="h-3 w-3 text-[#245C46] dark:text-[#C9E879]" />
          <span>{open ? 'Hide math' : 'Formula'}</span>
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-md border border-[#DDD9CD] bg-[#FAF9F5] p-3 text-left text-xs space-y-2.5 dark:border-[#27322D] dark:bg-[#121815]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE6DA] pb-2 dark:border-[#27322D]">
            <span className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">
              Deterministic Savings Breakdown · Estimated, Not Realized
            </span>
            <ConfidenceLabel confidence={audit.confidence} />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-medium text-[#525C55] dark:text-[#A2ACA5]">Formula</p>
              <p className="mt-0.5 font-mono text-[11px] text-[#171D19] dark:text-[#ECEAE2] break-words">
                {audit.formula}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#525C55] dark:text-[#A2ACA5]">Price Source & Retrieval</p>
              <p className="mt-0.5 text-[11px] text-[#171D19] dark:text-[#ECEAE2]">
                {audit.pricingSource}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums">
                Retrieved {formatDateTime(audit.retrievedAt)}
              </p>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-[#525C55] dark:text-[#A2ACA5]">Inputs Used</p>
            <ul className="mt-1 space-y-0.5 text-[11px] font-mono text-[#171D19] dark:text-[#ECEAE2]">
              {audit.inputsSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-1.5 rounded border border-[#854D0E]/30 bg-[#FDF7EC] px-2.5 py-2 text-[11px] text-[#5C3D0E] dark:border-[#D89B45]/30 dark:bg-[#2A2112] dark:text-[#F5DBA7]">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#854D0E] dark:text-[#D89B45]" />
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
