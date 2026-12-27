import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, MessageSquareText, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import {
  useExplainFindingMutation,
  useFindingDetailQuery,
  useRemediationPlanQuery,
  useUpdateFindingStatusMutation,
} from '../hooks/useFinSightQueries';
import type { FindingStatus } from '../types';
import { UtilizationTrendChart } from '../charts/OverviewCharts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  AdvisoryBanner,
  ConfidenceLabel,
  ErrorStateCard,
  SeverityLabel,
  StatusLabel,
} from '../components/shared/StatusIndicators';
import { SavingsAuditDisclosure } from '../components/shared/SavingsAuditDisclosure';
import { AiAssistantPanel } from '../components/assistant/AiAssistantPanel';
import { formatCurrency, formatDateTime } from '../lib/utils';

export function FindingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: finding, isLoading, isError, error, refetch } = useFindingDetailQuery(id);
  const { data: linkedRemediation } = useRemediationPlanQuery(id);
  const updateStatus = useUpdateFindingStatusMutation();
  const explainFinding = useExplainFindingMutation();
  const [assistantOpen, setAssistantOpen] = React.useState(false);

  const activeExplanation = explainFinding.data ?? finding?.explanation;

  if (isLoading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-72 w-full rounded-lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorStateCard
        error={error}
        title="Unable to load finding details"
        onRetry={() => refetch()}
      />
    );
  }

  if (!finding) {
    return (
      <ErrorStateCard
        title="Finding not found"
        where={`GET /findings/${id}`}
        message={`No finding record exists for ID "${id}".`}
        recovery="Return to the Findings table and select an existing finding."
        onRetry={() => navigate('/app/findings')}
      />
    );
  }

  const tagEntries = Object.entries(finding.tags);

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-6">
        {/* Back navigation + Status Action */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link
            to="/app/findings"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525C55] hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:text-[#ECEAE2]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Findings</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant={assistantOpen ? 'default' : 'outline'}
              size="sm"
              aria-expanded={assistantOpen}
              onClick={() => setAssistantOpen((o) => !o)}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>{assistantOpen ? 'Hide Assistant' : 'Evidence Assistant'}</span>
            </Button>
            <div className="w-36">
              <Select
                value={finding.status}
                onValueChange={(val) =>
                  updateStatus.mutate({ id: finding.id, status: val as FindingStatus })
                }
                disabled={updateStatus.isPending}
              >
                <SelectTrigger aria-label="Change finding status" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="accepted">Accepted</SelectItem>
                  <SelectItem value="ignored">Ignored</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/app/remediation?findingId=${encodeURIComponent(finding.id)}`)}
            >
              <Wrench className="h-3.5 w-3.5" />
              Remediation Queue
            </Button>
          </div>
        </div>

        {/* Finding Header Banner */}
        <Card className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2 max-w-3xl">
              <div className="flex flex-wrap items-center gap-3">
                <SeverityLabel severity={finding.severity} />
                <span aria-hidden="true" className="text-[#9CA39E]">·</span>
                <StatusLabel status={finding.status} />
                <span aria-hidden="true" className="text-[#9CA39E]">·</span>
                <ConfidenceLabel confidence={finding.savings.confidence} />
                <span aria-hidden="true" className="text-[#9CA39E]">·</span>
                <span className="font-mono text-xs text-[#525C55] dark:text-[#A2ACA5] tabular-nums">
                  Detected {formatDateTime(finding.detectedAt)}
                </span>
              </div>
              <h1 className="font-display text-xl font-semibold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
                {finding.title}
              </h1>
              <p className="font-mono text-xs text-[#525C55] dark:text-[#A2ACA5]">
                Finding ID: {finding.id} · Scan: {finding.scanId} · Service: {finding.awsService} · Region: {finding.region}
              </p>
            </div>

            <div className="flex flex-col items-start lg:items-end shrink-0 border-t border-[#EAE6DA] pt-3 lg:border-t-0 lg:pt-0 dark:border-[#27322D]">
              <span className="text-xs text-[#525C55] dark:text-[#A2ACA5]">
                Potential Monthly Savings (Estimated)
              </span>
              <span className="font-mono text-2xl font-semibold text-[#245C46] dark:text-[#C9E879] tabular-nums">
                {formatCurrency(finding.savings.monthlyUsd)}/mo
              </span>
              <span className="font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums">
                Current spend: {formatCurrency(finding.currentMonthlyCost)}/mo · Estimated, not realized
              </span>
            </div>
          </div>
        </Card>

        {/* 1. Resource Overview & 2. Detection Rule */}
        <div className={assistantOpen ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 gap-5 lg:grid-cols-2'}>
          <Card>
            <CardHeader>
              <CardTitle>1. Resource Overview</CardTitle>
              <CardDescription>Read-only AWS resource inventory and billing metadata</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4">
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">AWS Service</dt>
                  <dd className="mt-0.5 font-medium text-[#171D19] dark:text-[#ECEAE2]">{finding.awsService}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Resource ID</dt>
                  <dd className="mt-0.5 font-mono text-[#171D19] dark:text-[#ECEAE2] break-all">{finding.resourceId}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Resource Name</dt>
                  <dd className="mt-0.5 font-medium text-[#171D19] dark:text-[#ECEAE2]">
                    {finding.resourceName ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Configuration</dt>
                  <dd className="mt-0.5 font-mono text-[#171D19] dark:text-[#ECEAE2]">{finding.resourceType}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Region</dt>
                  <dd className="mt-0.5 font-mono text-[#171D19] dark:text-[#ECEAE2]">{finding.region}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Pricing Retrieved</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[#171D19] dark:text-[#ECEAE2]">
                    {formatDateTime(finding.savings.priceRetrievedAt)}
                  </dd>
                </div>
              </dl>
              {tagEntries.length > 0 && (
                <div className="border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
                  <p className="mb-1.5 text-[11px] font-medium text-[#525C55] dark:text-[#A2ACA5]">Resource Tags</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#171D19] dark:text-[#ECEAE2]">
                    {tagEntries.map(([k, v]) => (
                      <span key={k}>
                        {k}={v}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Detection Rule</CardTitle>
              <CardDescription>Deterministic FinOps rule criteria that flagged this resource</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <dl className="grid grid-cols-1 gap-y-2.5 sm:grid-cols-2 sm:gap-x-4">
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Rule Name</dt>
                  <dd className="mt-0.5 font-semibold text-[#171D19] dark:text-[#ECEAE2]">{finding.ruleName}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Rule Identifier</dt>
                  <dd className="mt-0.5 font-mono text-[#245C46] dark:text-[#C9E879]">{finding.ruleId}</dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Assigned Severity</dt>
                  <dd className="mt-1"><SeverityLabel severity={finding.severity} /></dd>
                </div>
                <div>
                  <dt className="text-[#525C55] dark:text-[#A2ACA5]">Evidence Confidence</dt>
                  <dd className="mt-1"><ConfidenceLabel confidence={finding.savings.confidence} /></dd>
                </div>
              </dl>
              <div className="rounded border border-[#EAE6DA] bg-[#FAF9F5] p-3 text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5]">
                Detection relies exclusively on AWS API resource metadata and CloudWatch telemetry windows. No AI judgment was used to trigger this rule.
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 3. Evidence & 4. Utilization Metrics */}
        <div className={assistantOpen ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 gap-5 lg:grid-cols-2'}>
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>3. Supporting Evidence</CardTitle>
              <CardDescription>Observed CloudWatch and AWS API telemetry vs. rule thresholds</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DDD9CD] bg-[#FAF9F5] text-[11px] font-semibold text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5]">
                    <th className="px-4 py-2.5">Metric</th>
                    <th className="px-4 py-2.5">Observed Value</th>
                    <th className="px-4 py-2.5">Threshold</th>
                    <th className="px-4 py-2.5">Observed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6DA] dark:divide-[#27322D]">
                  {finding.evidence.map((ev) => (
                    <tr key={ev.metric}>
                      <td className="px-4 py-2.5 font-medium text-[#171D19] dark:text-[#ECEAE2]">
                        {ev.metric}
                        <span className="block text-[10px] font-normal text-[#525C55] dark:text-[#A2ACA5]">
                          {ev.window ?? 'Point-in-time'} · {ev.source ?? 'AWS API'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#171D19] dark:text-[#ECEAE2] tabular-nums">
                        {ev.value}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#525C55] dark:text-[#A2ACA5]">
                        {ev.threshold ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums whitespace-nowrap">
                        {formatDateTime(ev.observedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>4. Utilization Metrics (14-Day Window)</CardTitle>
              <CardDescription>Daily sampled CPU telemetry series (%) used during evaluation</CardDescription>
            </CardHeader>
            <CardContent>
              <UtilizationTrendChart data={finding.utilizationSeries} />
            </CardContent>
          </Card>
        </div>

        {/* 5. Savings Calculation */}
        <Card>
          <CardHeader>
            <CardTitle>5. Savings Calculation</CardTitle>
            <CardDescription>
              Deterministic unit-price arithmetic, input parameters, source, retrieval date, and billing limitations (estimated, not realized)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SavingsAuditDisclosure finding={finding} defaultExpanded />
          </CardContent>
        </Card>

        {/* 6. AI Explanation */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>6. AI Explanation · Generated by AI. Verify before acting.</CardTitle>
                <CardDescription>
                  {activeExplanation
                    ? `Synthesized via ${activeExplanation.model} · ${formatDateTime(activeExplanation.generatedAt)}`
                    : 'Request a plain-language summary of recorded telemetry and operational context'}
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => explainFinding.mutate(finding.id)}
                disabled={explainFinding.isPending}
              >
                {explainFinding.isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{activeExplanation ? 'Refresh Explanation' : 'Generate Explanation'}</span>
                  </>
                )}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <AdvisoryBanner
              tone="amber"
              title="Generated by AI. Verify before acting."
              message="AI explains recorded evidence only. It did not calculate the dollar savings above and cannot modify your AWS environment."
            />

            {explainFinding.isError && (
              <ErrorStateCard
                error={explainFinding.error}
                title="AI explanation generation failed"
                onRetry={() => explainFinding.mutate(finding.id)}
              />
            )}

            {activeExplanation && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs leading-relaxed">
                <div className="space-y-1.5">
                  <h4 className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Plain-Language Summary</h4>
                  <p className="text-[#525C55] dark:text-[#A2ACA5]">{activeExplanation.text}</p>
                </div>
                {activeExplanation.whyDetected && (
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Detection Rationale</h4>
                    <p className="text-[#525C55] dark:text-[#A2ACA5]">{activeExplanation.whyDetected}</p>
                  </div>
                )}
                {activeExplanation.operationalContext && (
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Operational Context</h4>
                    <p className="text-[#525C55] dark:text-[#A2ACA5]">{activeExplanation.operationalContext}</p>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 7. Remediation Recommendation & 8. Risk and Caveats */}
        <div className={assistantOpen ? 'grid grid-cols-1 gap-5' : 'grid grid-cols-1 gap-5 lg:grid-cols-2'}>
          <Card>
            <CardHeader>
              <CardTitle>7. Remediation Recommendation</CardTitle>
              <CardDescription>Human-reviewed steps and command preview (never executed automatically)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs leading-relaxed">
              {linkedRemediation ? (
                <>
                  <div>
                    <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Proposed Action</p>
                    <p className="mt-1 text-[#525C55] dark:text-[#A2ACA5]">
                      {linkedRemediation.proposedAction}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Ordered Verification Steps</p>
                    <ol className="mt-1.5 list-decimal list-inside space-y-1 text-[#525C55] dark:text-[#A2ACA5]">
                      {linkedRemediation.steps.map((s, idx) => (
                        <li key={idx}>{s.description}</li>
                      ))}
                    </ol>
                  </div>
                </>
              ) : (
                <p className="text-[#525C55] dark:text-[#A2ACA5]">
                  Open the Remediation Queue to review copy-ready AWS CLI and Terraform templates for {finding.resourceId}.
                </p>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/app/remediation?findingId=${encodeURIComponent(finding.id)}`)}
              >
                <Wrench className="h-3.5 w-3.5" />
                Open in Remediation Queue
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#854D0E] dark:text-[#D89B45]" />
                <CardTitle>8. Risk and Caveats</CardTitle>
              </div>
              <CardDescription>Operational checks required before approving infrastructure changes</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs leading-relaxed">
              {activeExplanation?.caveats && (
                <div className="rounded border border-[#854D0E]/30 bg-[#FDF7EC] p-3 text-[#5C3D0E] dark:border-[#D89B45]/30 dark:bg-[#2A2112] dark:text-[#F5DBA7]">
                  <p className="font-semibold">Engineering Caveat</p>
                  <p className="mt-1">{activeExplanation.caveats}</p>
                </div>
              )}
              {linkedRemediation && (
                <div className="space-y-2">
                  <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Identified Risks</p>
                  <ul className="list-disc list-inside space-y-1 text-[#525C55] dark:text-[#A2ACA5]">
                    {linkedRemediation.risks.map((risk, idx) => (
                      <li key={idx}>{risk}</li>
                    ))}
                  </ul>
                  <p className="pt-1 font-semibold text-[#171D19] dark:text-[#ECEAE2]">Rollback Guidance</p>
                  <p className="text-[#525C55] dark:text-[#A2ACA5]">
                    {linkedRemediation.rollbackNotes}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <AiAssistantPanel
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        context={{
          findingId: finding.id,
          service: finding.awsService,
        }}
      />
    </div>
  );
}
