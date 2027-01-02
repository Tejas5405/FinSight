import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, Copy, ShieldAlert, XCircle } from 'lucide-react';
import {
  useAccount,
  useFindingsQuery,
  useRemediationPlanQuery,
  useRemediationPlansQuery,
  useReviewPlanMutation,
} from '../hooks/useFinSightQueries';
import type { RemediationApproval } from '../types';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/controls';
import {
  AdvisoryBanner,
  DecisionLabel,
  EmptyStateCard,
  ErrorStateCard,
  SeverityLabel,
} from '../components/shared/StatusIndicators';
import { SavingsAuditDisclosure } from '../components/shared/SavingsAuditDisclosure';
import { formatCurrency, formatDateTime } from '../lib/utils';
import { isAccountScopePending } from '../lib/accountReady';

export function RemediationPage() {
  const { accountId, region, setRegion } = useAccount();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedFindingId = searchParams.get('findingId') ?? undefined;

  const {
    data: items = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useRemediationPlansQuery(accountId);
  const { data: findingsPage } = useFindingsQuery({ accountId, page: 1, pageSize: 100 });
  const reviewPlan = useReviewPlanMutation(accountId);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = React.useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = React.useState<string | undefined>(
    requestedFindingId
  );

  const filteredItems = React.useMemo(
    () => (region === 'all' ? items : items.filter((item) => item.region === region)),
    [items, region]
  );

  React.useEffect(() => {
    if (requestedFindingId) {
      setSelectedFindingId(requestedFindingId);
    } else if (
      filteredItems.length > 0 &&
      (!selectedFindingId || !filteredItems.some((i) => i.findingId === selectedFindingId))
    ) {
      setSelectedFindingId(filteredItems[0].findingId);
    }
  }, [requestedFindingId, filteredItems, selectedFindingId]);

  const {
    data: selectedPlan,
    isLoading: isPlanLoading,
    isError: isPlanError,
    error: planError,
    refetch: refetchPlan,
  } = useRemediationPlanQuery(selectedFindingId);

  const findingById = React.useMemo(
    () => new Map((findingsPage?.items ?? []).map((f) => [f.id, f])),
    [findingsPage]
  );

  const handleSelectPlan = (findingId: string) => {
    setSelectedFindingId(findingId);
    setSearchParams({ findingId });
  };

  const handleCopy = async (key: string, text: string) => {
    setCopyErrorId(null);
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      setCopiedId(null);
      setCopyErrorId(key);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setCopiedId(null);
      setCopyErrorId(key);
    }
  };

  const setApproval = (findingId: string, decision: RemediationApproval) => {
    reviewPlan.mutate({ findingId, decision });
  };

  const cliSteps = selectedPlan?.steps.filter((s) => s.kind === 'aws-cli') ?? [];
  const tfSteps = selectedPlan?.steps.filter((s) => s.kind === 'terraform') ?? [];
  const cliBlock = cliSteps.map((s) => `# ${s.description}\n${s.command}`).join('\n\n');
  const tfBlock = tfSteps.map((s) => `# ${s.description}\n${s.command}`).join('\n\n');
  const linkedFinding = selectedPlan ? findingById.get(selectedPlan.findingId) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
            Remediation
          </h1>
          <p className="mt-1 text-xs text-fs-ink-muted">
            Human-reviewed optimization plans · Ordered CLI & Terraform commands · Region scope:{' '}
            {region === 'all' ? 'All regions' : region}
          </p>
        </div>
      </div>

      <AdvisoryBanner
        tone="amber"
        title="Manual Review Required"
        message="FinSight never executes changes. Review and run commands yourself."
      />

      {isLoading || isAccountScopePending(accountId) ? (
        <div className="space-y-4" aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-none" />
          ))}
        </div>
      ) : isError ? (
        <ErrorStateCard
          error={error}
          title="Unable to load remediation plans"
          onRetry={() => refetch()}
        />
      ) : filteredItems.length === 0 && !selectedFindingId ? (
        <EmptyStateCard
          title="No remediation plans match this filter"
          description="Switch the top-bar region selector to All Regions or choose another AWS account."
          actionLabel={region !== 'all' ? 'Show All Regions' : undefined}
          onAction={region !== 'all' ? () => setRegion('all') : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
          {/* Queue List */}
          <Card className="xl:col-span-4 overflow-hidden">
            <CardHeader>
              <CardTitle>Remediation Queue ({filteredItems.length})</CardTitle>
              <CardDescription>Select a plan to inspect ordered CLI & Terraform steps</CardDescription>
            </CardHeader>
            <div className="divide-y divide-fs-border-subtle">
              {filteredItems.map((item) => {
                const isSelected = selectedFindingId === item.findingId;
                return (
                  <button
                    key={item.findingId}
                    type="button"
                    onClick={() => handleSelectPlan(item.findingId)}
                    className={`w-full text-left px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fs-cobalt cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-fs-teal-soft'
                        : 'hover:bg-fs-surface-subtle/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <SeverityLabel severity={item.severity} />
                      <DecisionLabel approval={item.approval} />
                    </div>
                    <p className="text-xs font-semibold text-fs-ink line-clamp-2">
                      {item.title}
                    </p>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-fs-ink-muted">
                      <span className="truncate">
                        {item.awsService} · {item.resourceId}
                      </span>
                      <span className="font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums shrink-0">
                        {formatCurrency(item.monthlySavingsUsd)}/mo
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Selected Plan Detail loaded via getRemediationPlan(findingId) */}
          <div className="xl:col-span-8">
            {isPlanLoading ? (
              <Card className="p-5 space-y-4" aria-busy="true">
                <Skeleton className="h-7 w-2/3" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-44 w-full" />
              </Card>
            ) : isPlanError ? (
              <ErrorStateCard
                error={planError}
                title="Unable to load remediation plan"
                onRetry={() => refetchPlan()}
              />
            ) : !selectedPlan ? (
              <EmptyStateCard
                title="Remediation plan not found"
                description="Select another finding from the remediation queue."
              />
            ) : (
              <Card className="overflow-hidden">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <SeverityLabel severity={selectedPlan.severity} />
                      <span aria-hidden="true" className="text-fs-ink-muted/60">·</span>
                      <span className="font-medium text-fs-ink">
                        {selectedPlan.awsService}
                      </span>
                      <span aria-hidden="true" className="text-fs-ink-muted/60">·</span>
                      <span className="font-mono text-fs-ink-muted">
                        {selectedPlan.resourceId}
                      </span>
                      <span aria-hidden="true" className="text-fs-ink-muted/60">·</span>
                      <span className="font-mono text-fs-ink-muted">
                        {selectedPlan.region}
                      </span>
                      <span aria-hidden="true" className="text-fs-ink-muted/60">·</span>
                      <DecisionLabel approval={selectedPlan.approval} />
                    </div>
                    <CardTitle className="text-base">{selectedPlan.title}</CardTitle>
                    <CardDescription>
                      Linked Finding:{' '}
                      <Link
                        to={`/app/findings/${selectedPlan.findingId}`}
                        className="font-mono text-fs-teal-deep hover:underline dark:text-fs-teal"
                      >
                        {selectedPlan.findingId}
                      </Link>
                      {selectedPlan.reviewedAt && (
                        <>
                          {' · '}Reviewed {formatDateTime(selectedPlan.reviewedAt)} by{' '}
                          {selectedPlan.reviewedBy ?? 'Engineer'}
                        </>
                      )}
                    </CardDescription>
                  </div>

                  <div className="flex flex-col items-start sm:items-end shrink-0 min-w-[210px]">
                    <span className="text-[11px] text-fs-ink-muted mb-1">
                      Estimated Monthly Savings (Not Realized)
                    </span>
                    {linkedFinding ? (
                      <SavingsAuditDisclosure
                        finding={linkedFinding}
                        amountOverride={selectedPlan.monthlySavingsUsd}
                        compact
                      />
                    ) : (
                      <span className="font-mono text-lg font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
                        {formatCurrency(selectedPlan.monthlySavingsUsd)}/mo
                      </span>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 text-xs">
                  {/* Finding Problem + Proposed Action */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1">
                      <h4 className="font-semibold text-fs-ink">
                        Finding & Affected Resource
                      </h4>
                      <p className="text-fs-ink-muted leading-relaxed">
                        {selectedPlan.problemDescription}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <h4 className="font-semibold text-fs-ink">
                        Proposed Action
                      </h4>
                      <p className="text-fs-ink-muted leading-relaxed">
                        {selectedPlan.proposedAction}
                      </p>
                    </div>
                  </div>

                  {/* Ordered Steps + Risks + Rollback Notes */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 border-t border-fs-border-subtle pt-4">
                    <div className="space-y-2">
                      <h4 className="font-semibold text-fs-ink">
                        Ordered Remediation Steps
                      </h4>
                      <ol className="list-decimal list-inside space-y-1.5 text-fs-ink-muted leading-relaxed">
                        {selectedPlan.steps.map((step, idx) => (
                          <li key={idx}>
                            <span className="text-fs-ink">{step.description}</span>
                            <span className="ml-1.5 text-[11px] text-fs-ink-muted">
                              · {step.kind === 'aws-cli' ? 'AWS CLI' : step.kind === 'terraform' ? 'Terraform' : step.kind}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <h4 className="flex items-center gap-1.5 font-semibold text-fs-ink">
                          <ShieldAlert className="h-3.5 w-3.5 text-fs-warning" />
                          <span>Risks</span>
                        </h4>
                        <ul className="list-disc list-inside space-y-1 text-fs-ink-muted">
                          {selectedPlan.risks.map((risk, idx) => (
                            <li key={idx}>{risk}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-1">
                        <h4 className="font-semibold text-fs-ink">
                          Rollback Notes
                        </h4>
                        <p className="text-fs-ink-muted leading-relaxed">
                          {selectedPlan.rollbackNotes}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* AWS CLI & Terraform Code Blocks */}
                  <div className="border-t border-fs-border-subtle pt-4">
                    <Tabs defaultValue={cliSteps.length > 0 ? 'cli' : 'terraform'} key={selectedPlan.findingId}>
                      <div className="flex items-center justify-between gap-2">
                        <TabsList>
                          {cliSteps.length > 0 && <TabsTrigger value="cli">AWS CLI Commands</TabsTrigger>}
                          {tfSteps.length > 0 && <TabsTrigger value="terraform">Terraform Snippets</TabsTrigger>}
                        </TabsList>
                      </div>

                      {cliSteps.length > 0 && (
                        <TabsContent value="cli" className="relative mt-2.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="absolute right-2.5 top-2.5 h-8 px-2.5 text-[11px]"
                            onClick={() => handleCopy(`${selectedPlan.findingId}-cli`, cliBlock)}
                          >
                            {copiedId === `${selectedPlan.findingId}-cli` ? (
                              <>
                                <Check className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy command</span>
                              </>
                            )}
                          </Button>
                          <pre className="overflow-x-auto rounded-none border border-fs-border bg-fs-surface-subtle/75 p-3.5 pr-36 font-mono text-[11px] leading-relaxed text-fs-ink">
                            {cliBlock}
                          </pre>
                          {copyErrorId === `${selectedPlan.findingId}-cli` && (
                            <p role="alert" className="mt-1.5 text-[11px] text-fs-critical">
                              Unable to copy automatically. Select and copy the CLI snippet manually.
                            </p>
                          )}
                        </TabsContent>
                      )}

                      {tfSteps.length > 0 && (
                        <TabsContent value="terraform" className="relative mt-2.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="absolute right-2.5 top-2.5 h-8 px-2.5 text-[11px]"
                            onClick={() => handleCopy(`${selectedPlan.findingId}-tf`, tfBlock)}
                          >
                            {copiedId === `${selectedPlan.findingId}-tf` ? (
                              <>
                                <Check className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy command</span>
                              </>
                            )}
                          </Button>
                          <pre className="overflow-x-auto rounded-none border border-fs-border bg-fs-surface-subtle/75 p-3.5 pr-36 font-mono text-[11px] leading-relaxed text-fs-ink">
                            {tfBlock}
                          </pre>
                          {copyErrorId === `${selectedPlan.findingId}-tf` && (
                            <p role="alert" className="mt-1.5 text-[11px] text-fs-critical">
                              Unable to copy automatically. Select and copy the Terraform snippet manually.
                            </p>
                          )}
                        </TabsContent>
                      )}
                    </Tabs>
                  </div>

                  {/* Human Approval Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-fs-border-subtle pt-4">
                    <span className="text-[11px] text-fs-ink-muted">
                      FinSight never executes changes. Review and run commands yourself.
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={selectedPlan.approval === 'approved' ? 'default' : 'outline'}
                        size="sm"
                        disabled={reviewPlan.isPending}
                        onClick={() => setApproval(selectedPlan.findingId, 'approved')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve plan
                      </Button>
                      <Button
                        variant={selectedPlan.approval === 'rejected' ? 'destructive' : 'outline'}
                        size="sm"
                        disabled={reviewPlan.isPending}
                        onClick={() => setApproval(selectedPlan.findingId, 'rejected')}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject plan
                      </Button>
                      {selectedPlan.approval !== 'not_reviewed' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={reviewPlan.isPending}
                          onClick={() => setApproval(selectedPlan.findingId, 'not_reviewed')}
                        >
                          Reset review
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
