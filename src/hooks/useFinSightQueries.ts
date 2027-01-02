import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { finSightApi, isMockApiMode } from '../api';
import type {
  AssistantContext,
  AwsVerifyRequest,
  FindingQuery,
  FindingStatus,
  RemediationApproval,
  RuleId,
  SettingsState,
} from '../types';

export type WorkspaceDateRange = '7d' | '30d' | '90d';

interface AccountContextValue {
  accountId: string;
  setAccountId: (id: string) => void;
  region: string;
  setRegion: (region: string) => void;
  dateRange: WorkspaceDateRange;
  setDateRange: (range: WorkspaceDateRange) => void;
}

const AccountContext = React.createContext<AccountContextValue | undefined>(undefined);

export function AccountProvider({ children }: { children: React.ReactNode }) {
  const [accountId, setAccountId] = React.useState<string>(isMockApiMode ? 'acc-prod-01' : '');
  const [region, setRegion] = React.useState<string>('all');
  const [dateRange, setDateRange] = React.useState<WorkspaceDateRange>('30d');

  return React.createElement(
    AccountContext.Provider,
    { value: { accountId, setAccountId, region, setRegion, dateRange, setDateRange } },
    children
  );
}

export function useAccount() {
  const ctx = React.useContext(AccountContext);
  if (!ctx) throw new Error('useAccount must be used inside AccountProvider');
  return ctx;
}

export function useMeQuery() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => finSightApi.me(),
  });
}

export function useAccountsQuery() {
  return useQuery({
    queryKey: ['accounts'],
    queryFn: () => finSightApi.getAccounts(),
  });
}

export function useOverviewQuery(accountId: string, region?: string) {
  return useQuery({
    queryKey: ['overview', accountId, region ?? 'all'],
    queryFn: () => finSightApi.getOverview(accountId, region),
    enabled: Boolean(accountId),
  });
}

export function useFindingsSummaryQuery(query: Omit<FindingQuery, 'page' | 'pageSize' | 'sort'>) {
  return useQuery({
    queryKey: ['findings-summary', query],
    queryFn: () =>
      finSightApi.getFindingsSummary
        ? finSightApi.getFindingsSummary(query)
        : Promise.resolve({
            total: 0,
            openCount: 0,
            acceptedCount: 0,
            openAcceptedCount: 0,
            potentialMonthlySavings: 0,
            regions: [],
          }),
  });
}

export function useFindingsQuery(query: FindingQuery) {
  return useQuery({
    queryKey: ['findings', query],
    queryFn: () => finSightApi.listFindings(query),
  });
}

export function useFindingDetailQuery(id: string | undefined) {
  return useQuery({
    queryKey: ['finding', id],
    queryFn: () => (id ? finSightApi.getFinding(id) : Promise.resolve(null)),
    enabled: Boolean(id),
  });
}

export function useUpdateFindingStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: FindingStatus }) =>
      finSightApi.updateFindingStatus(id, status),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['finding', updated.id] });
      queryClient.invalidateQueries({ queryKey: ['findings'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
  });
}

export function useScansQuery(accountId: string) {
  return useQuery({
    queryKey: ['scans', accountId],
    queryFn: () => finSightApi.listScans(accountId),
    enabled: Boolean(accountId),
  });
}

export function useScanDetailQuery(id: string | undefined, pollWhileRunning = false) {
  return useQuery({
    queryKey: ['scan', id],
    queryFn: () => (id ? finSightApi.getScan(id) : Promise.resolve(null)),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      if (!pollWhileRunning) return false;
      return query.state.data?.status === 'running' ? 300 : false;
    },
  });
}

export function useCompareScansQuery(a: string | undefined, b: string | undefined) {
  return useQuery({
    queryKey: ['scan-compare', a, b],
    queryFn: () => (a && b ? finSightApi.compareScans(a, b) : Promise.resolve(null)),
    enabled: Boolean(a && b),
  });
}

export function useStartScanMutation(accountId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (regions?: string[]) => finSightApi.startScan(accountId, regions),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scans', accountId] });
      queryClient.invalidateQueries({ queryKey: ['overview', accountId] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useVerifyAwsConnectionMutation() {
  return useMutation({
    mutationFn: (input?: AwsVerifyRequest) => finSightApi.verifyAwsConnection(input),
  });
}

export function useCostsQuery(accountId: string, range: WorkspaceDateRange) {
  return useQuery({
    queryKey: ['costs', accountId, range],
    queryFn: () => finSightApi.getCostSummary(range, accountId),
    enabled: Boolean(accountId),
  });
}

export function useCostChangesQuery(accountId: string, range: WorkspaceDateRange) {
  return useQuery({
    queryKey: ['cost-changes', accountId, range],
    queryFn: () => finSightApi.getCostChanges(range, accountId),
    enabled: Boolean(accountId),
  });
}

/** Explicit Cost Explorer refresh (server enforces a cooldown; page loads never call this). */
export function useRefreshCostsMutation(accountId: string, range: WorkspaceDateRange) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const [summary] = await Promise.all([
        finSightApi.getCostSummary(range, accountId, { refresh: true }),
        finSightApi.getCostChanges(range, accountId, { refresh: true }),
      ]);
      return summary;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['costs', accountId, range] });
      void queryClient.invalidateQueries({ queryKey: ['cost-changes', accountId, range] });
    },
  });
}

export function useRemediationPlansQuery(accountId: string) {
  return useQuery({
    queryKey: ['remediations', accountId],
    queryFn: () => finSightApi.listRemediationPlans(accountId),
    enabled: Boolean(accountId),
  });
}

export function useRemediationPlanQuery(findingId: string | undefined) {
  return useQuery({
    queryKey: ['remediation-plan', findingId],
    queryFn: () => (findingId ? finSightApi.getRemediationPlan(findingId) : Promise.resolve(null)),
    enabled: Boolean(findingId),
  });
}

export function useReviewPlanMutation(accountId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      findingId,
      decision,
    }: {
      findingId: string;
      decision: RemediationApproval;
    }) => finSightApi.reviewPlan(findingId, decision),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['remediations', accountId] });
      queryClient.invalidateQueries({ queryKey: ['remediation-plan', updated.findingId] });
      queryClient.invalidateQueries({ queryKey: ['findings'] });
      queryClient.invalidateQueries({ queryKey: ['overview', accountId] });
    },
  });
}

export function useRulesQuery() {
  return useQuery({
    queryKey: ['rules'],
    queryFn: () => finSightApi.listRules(),
  });
}

export function useToggleRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, enabled }: { ruleId: RuleId; enabled: boolean }) =>
      finSightApi.setRuleEnabled(ruleId, enabled),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rules'] });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
}

export function useNotificationsQuery() {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => finSightApi.getNotifications(),
  });
}

export function useMarkNotificationsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id?: string) =>
      id ? finSightApi.markNotificationRead(id) : finSightApi.markAllNotificationsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useSettingsQuery() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => finSightApi.getSettings(),
  });
}

export function useUpdateSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<SettingsState>) => finSightApi.updateSettings(patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
}

export function useAskAssistantMutation() {
  return useMutation({
    mutationFn: ({
      question,
      context,
    }: {
      question: string;
      context: AssistantContext;
    }) => finSightApi.askAssistant(question, context),
  });
}

export function useExplainFindingMutation() {
  return useMutation({
    mutationFn: (findingId: string) => finSightApi.explainFinding(findingId),
  });
}
