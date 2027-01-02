import * as React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../hooks/useTheme';
import { formatCompactCurrency, formatCurrency } from '../lib/utils';
import type { CostChange, Severity, UtilizationPoint } from '../types';

function useChartPalette() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  return {
    grid: isDark ? 'rgba(143, 186, 237, 0.16)' : 'rgba(7, 85, 181, 0.14)',
    axis: isDark ? '#9BB5D6' : '#2C4A75',
    tooltipBg: isDark ? '#0B213E' : '#FAF8F1',
    tooltipBorder: isDark ? 'rgba(143, 186, 237, 0.38)' : 'rgba(7, 85, 181, 0.38)',
    tooltipText: isDark ? '#F2F0E6' : '#0B2548',
    cursor: isDark ? 'rgba(91, 163, 245, 0.12)' : 'rgba(7, 85, 181, 0.07)',
    teal: isDark ? '#5BA3F5' : '#0755B5',
    blue: isDark ? '#8ABFF7' : '#2E6EC2',
    violet: isDark ? '#9CA4F0' : '#4355A8',
    cyan: isDark ? '#59B9EC' : '#1A72B8',
    slate: isDark ? '#5E7C9E' : '#8BA3C2',
    success: isDark ? '#52D4AE' : '#0E6B53',
    amber: isDark ? '#F0B654' : '#B06C0A',
    critical: isDark ? '#F47C86' : '#B02333',
    info: isDark ? '#78B4F7' : '#0755B5',
    low: isDark ? '#7590B0' : '#5E789C',
  };
}

function getTooltipStyle(palette: ReturnType<typeof useChartPalette>): React.CSSProperties {
  return {
    backgroundColor: palette.tooltipBg,
    borderColor: palette.tooltipBorder,
    color: palette.tooltipText,
    borderRadius: '0px',
    fontSize: '12px',
    boxShadow: '0 10px 26px -10px rgba(7, 45, 94, 0.22)',
  };
}

export function SavingsByRuleChart({
  data,
}: {
  data: { ruleName: string; savings: number; count: number }[];
}) {
  const palette = useChartPalette();
  const totalSavings = data.reduce((sum, d) => sum + d.savings, 0);

  return (
    <div
      role="img"
      aria-label={`Horizontal bar chart of estimated monthly savings by detection rule (${data.length} rules, total ${formatCurrency(totalSavings)} per month, not realized)`}
      className="h-[248px] w-full"
      data-testid="chart-savings-by-rule"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, left: 8, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => `$${v}`}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="ruleName"
            width={185}
            tick={{ fill: palette.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: palette.cursor }}
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => [`${formatCurrency(Number(value ?? 0))}/mo`, 'Est. Monthly Savings (Not Realized)']}
          />
          <Bar dataKey="savings" fill={palette.teal} radius={[0, 0, 0, 0]} barSize={16} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FindingsBySeverityChart({
  data,
}: {
  data: { severity: Severity; label: string; count: number }[];
}) {
  const palette = useChartPalette();
  const severityColors: Record<Severity, string> = {
    critical: palette.critical,
    high: palette.amber,
    medium: palette.info,
    low: palette.low,
  };

  const totalCount = data.reduce((sum, d) => sum + d.count, 0);

  return (
    <div
      role="img"
      aria-label={`Bar chart of open and accepted findings by severity (${totalCount} total across ${data.map((d) => `${d.label}: ${d.count}`).join(', ')})`}
      className="h-[248px] w-full"
      data-testid="chart-findings-by-severity"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: palette.axis, fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: palette.cursor }}
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => [`${value ?? 0} open/accepted`, 'Findings']}
          />
          <Bar dataKey="count" radius={[0, 0, 0, 0]} barSize={36} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell key={entry.severity} fill={severityColors[entry.severity]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpendingByServiceChart({
  data,
  onSelectService,
}: {
  data: { service: string; spend: number }[];
  onSelectService?: (service: string) => void;
}) {
  const palette = useChartPalette();
  const totalSpend = data.reduce((sum, d) => sum + d.spend, 0);

  return (
    <div
      role="img"
      aria-label={`Bar chart of AWS spending by service (${data.length} services, total ${formatCurrency(totalSpend)})`}
      className="h-[248px] w-full"
      data-testid="chart-spending-by-service"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
          <XAxis
            dataKey="service"
            tick={{ fill: palette.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => formatCompactCurrency(Number(v))}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: palette.cursor }}
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => [`${formatCurrency(Number(value ?? 0))}/period`, 'Service Spend']}
          />
          <Bar
            dataKey="spend"
            fill={palette.blue}
            radius={[0, 0, 0, 0]}
            barSize={32}
            isAnimationActive={false}
            className={onSelectService ? 'cursor-pointer' : undefined}
            onClick={(entry) => {
              const payload = entry as { payload?: { service?: string }; service?: string } | undefined;
              const serviceName = payload?.payload?.service ?? payload?.service;
              if (onSelectService && serviceName) {
                onSelectService(String(serviceName));
              }
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyCostTrendChart({
  data,
  height = 248,
}: {
  data: { date: string; spend: number | null }[];
  height?: number;
}) {
  const palette = useChartPalette();
  const missingCount = data.filter((d) => d.spend === null || d.spend === undefined).length;
  const knownTotal = data.reduce((sum, d) => sum + (typeof d.spend === 'number' ? d.spend : 0), 0);

  return (
    <div
      role="img"
      aria-label={`Line chart of daily AWS expenditure in USD (${data.length} days, ${formatCurrency(knownTotal)} known spend${missingCount > 0 ? `, ${missingCount} day missing data shown as gap` : ''})`}
      style={{ height }}
      className="w-full"
      data-testid="chart-daily-cost-trend"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
          <XAxis
            dataKey="date"
            minTickGap={28}
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => `$${v}`}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => {
              if (value === null || value === undefined) {
                return ['No data (Cost Explorer sync pending)', 'Daily AWS Spend'];
              }
              return [`${formatCurrency(Number(value))}/day`, 'Daily AWS Spend'];
            }}
          />
          <Line
            type="monotone"
            dataKey="spend"
            stroke={palette.teal}
            strokeWidth={2}
            dot={{ r: 2.25, fill: palette.teal, strokeWidth: 0 }}
            activeDot={{ r: 4.5, fill: palette.teal }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ServiceComparisonChart({
  data,
  height = 260,
  onSelectService,
}: {
  data: { service: string; currentUsd: number; previousUsd: number }[];
  height?: number;
  onSelectService?: (service: string) => void;
}) {
  const palette = useChartPalette();
  const currentTotal = data.reduce((sum, d) => sum + d.currentUsd, 0);
  const previousTotal = data.reduce((sum, d) => sum + d.previousUsd, 0);

  return (
    <div
      role="img"
      aria-label={`Horizontal grouped bar chart comparing current period (${formatCurrency(currentTotal)}) versus previous period (${formatCurrency(previousTotal)}) AWS spend across ${data.length} services`}
      style={{ height }}
      className="w-full"
      data-testid="chart-service-comparison"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, left: 8, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => formatCompactCurrency(Number(v))}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="service"
            width={118}
            tickFormatter={(v) => String(v).replace(/^Amazon\s+/, '')}
            tick={{ fill: palette.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: palette.cursor }}
            contentStyle={getTooltipStyle(palette)}
            formatter={(value, name) => [
              formatCurrency(Number(value ?? 0)),
              name === 'currentUsd' ? 'Current Period' : 'Previous Period',
            ]}
          />
          <Legend
            formatter={(value) => (value === 'currentUsd' ? 'Current Period' : 'Previous Period')}
            wrapperStyle={{ fontSize: '11px', color: palette.axis }}
          />
          <Bar
            dataKey="currentUsd"
            fill={palette.teal}
            radius={[0, 0, 0, 0]}
            barSize={12}
            isAnimationActive={false}
            className={onSelectService ? 'cursor-pointer' : undefined}
            onClick={(entry) => {
              const payload = entry as { payload?: { service?: string }; service?: string } | undefined;
              const svc = payload?.payload?.service ?? payload?.service;
              if (onSelectService && svc) onSelectService(String(svc));
            }}
          />
          <Bar
            dataKey="previousUsd"
            fill={palette.slate}
            fillOpacity={0.55}
            radius={[0, 0, 0, 0]}
            barSize={10}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CostChangeWaterfallChart({
  data,
  height = 240,
}: {
  data: CostChange[];
  height?: number;
}) {
  const palette = useChartPalette();
  const netDelta = data.reduce((sum, d) => sum + d.deltaUsd, 0);
  const deltaPrefix = netDelta > 0 ? '+' : netDelta < 0 ? '-' : '';

  return (
    <div
      role="img"
      aria-label={`Bar chart of period-over-period AWS cost changes by service (${data.length} services, net variance ${deltaPrefix}${formatCurrency(Math.abs(netDelta))})`}
      style={{ height }}
      className="w-full"
      data-testid="chart-cost-change-waterfall"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
          <XAxis
            dataKey="service"
            interval={0}
            tickFormatter={(v) => String(v).replace(/^Amazon\s+/, '')}
            tick={{ fill: palette.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => {
              const n = Number(v);
              return n > 0 ? `+$${n}` : n < 0 ? `-$${Math.abs(n)}` : '$0';
            }}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine y={0} stroke={palette.axis} strokeOpacity={0.45} />
          <Tooltip
            cursor={{ fill: palette.cursor }}
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => {
              const num = Number(value ?? 0);
              const prefix = num > 0 ? '+' : num < 0 ? '-' : '';
              return [
                `${prefix}${formatCurrency(Math.abs(num))}`,
                num > 0 ? 'Period Spend Increase' : num < 0 ? 'Period Spend Decrease' : 'No Change',
              ];
            }}
          />
          <Bar dataKey="deltaUsd" radius={[0, 0, 0, 0]} barSize={32} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell
                key={entry.service}
                fill={
                  entry.deltaUsd > 0
                    ? palette.amber
                    : entry.deltaUsd < 0
                    ? palette.success
                    : palette.slate
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function UtilizationTrendChart({ data }: { data: UtilizationPoint[] }) {
  const palette = useChartPalette();
  const cpuValues = data
    .map((d) => d.cpuPercent)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (cpuValues.length === 0) {
    return (
      <div
        className="flex h-[210px] w-full flex-col items-center justify-center rounded-none border border-dashed border-fs-border bg-fs-surface-subtle/50 px-4 text-center"
        data-testid="chart-utilization-unavailable"
      >
        <p className="text-xs font-medium text-fs-ink">
          CPU telemetry unavailable / not applicable
        </p>
        <p className="mt-1 max-w-sm text-[11px] text-fs-ink-muted leading-relaxed">
          No CloudWatch CPU utilization series was collected for this resource.
          Missing telemetry is shown as N/A and is never plotted as 0%.
        </p>
      </div>
    );
  }

  const maxCpu = Math.max(...cpuValues);
  const avgCpu = cpuValues.reduce((sum, v) => sum + v, 0) / cpuValues.length;
  const yDomainMax = maxCpu < 20 ? 25 : 100;

  return (
    <div
      role="img"
      aria-label={`Area chart of daily CPU utilization percentage (${cpuValues.length} recorded days, average ${avgCpu.toFixed(1)}%, peak ${maxCpu.toFixed(1)}%)`}
      className="h-[210px] w-full"
      data-testid="chart-utilization"
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 20, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="cpuFillAmber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={palette.amber} stopOpacity={0.28} />
              <stop offset="95%" stopColor={palette.amber} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
          <XAxis
            dataKey="date"
            minTickGap={24}
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, yDomainMax]}
            tick={{ fill: palette.axis, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
            tickFormatter={(v) => `${v}%`}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={getTooltipStyle(palette)}
            formatter={(value) => [
              typeof value === 'number' && Number.isFinite(value)
                ? `${value}%`
                : 'No data (telemetry unavailable)',
              'Avg CPU Utilization',
            ]}
          />
          <Area
            type="monotone"
            dataKey="cpuPercent"
            connectNulls={false}
            stroke={palette.amber}
            strokeWidth={2}
            dot={{ r: 2.5, fill: palette.amber, strokeWidth: 0 }}
            fill="url(#cpuFillAmber)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

