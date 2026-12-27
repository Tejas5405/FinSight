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

const SEVERITY_COLORS: Record<Severity, string> = {
  critical: '#B91C1C',
  high: '#D89B45',
  medium: '#245C46',
  low: '#6E7871',
};

function useChartPalette() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  return {
    grid: isDark ? '#27322D' : '#EAE6DA',
    axis: isDark ? '#A2ACA5' : '#525C55',
    tooltipBg: isDark ? '#161D1A' : '#FFFFFF',
    tooltipBorder: isDark ? '#27322D' : '#DDD9CD',
    tooltipText: isDark ? '#ECEAE2' : '#171D19',
    forest: isDark ? '#49A67F' : '#245C46',
    amber: '#D89B45',
    red: isDark ? '#F87171' : '#B91C1C',
    slate: isDark ? '#6EE7B7' : '#356E57',
    blue: isDark ? '#60A5FA' : '#1D4ED8',
  };
}

export function SavingsByRuleChart({
  data,
}: {
  data: { ruleName: string; savings: number; count: number }[];
}) {
  const palette = useChartPalette();

  return (
    <div className="h-[240px] w-full" data-testid="chart-savings-by-rule">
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
            cursor={{ fill: 'rgba(36, 92, 70, 0.08)' }}
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value) => [`${formatCurrency(Number(value ?? 0))}/mo`, 'Est. Monthly Savings (Not Realized)']}
          />
          <Bar dataKey="savings" fill={palette.forest} radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false} />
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

  return (
    <div className="h-[240px] w-full" data-testid="chart-findings-by-severity">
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
            cursor={{ fill: 'rgba(36, 92, 70, 0.08)' }}
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value) => [`${value ?? 0} open/accepted`, 'Findings']}
          />
          <Bar dataKey="count" radius={[4, 4, 0, 0]} barSize={40} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell key={entry.severity} fill={SEVERITY_COLORS[entry.severity]} />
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

  return (
    <div className="h-[240px] w-full" data-testid="chart-spending-by-service">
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
            cursor={{ fill: 'rgba(36, 92, 70, 0.08)' }}
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value) => [`${formatCurrency(Number(value ?? 0))}/period`, 'Service Spend']}
          />
          <Bar
            dataKey="spend"
            fill={palette.forest}
            radius={[4, 4, 0, 0]}
            barSize={34}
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
  height = 240,
}: {
  data: { date: string; spend: number | null }[];
  height?: number;
}) {
  const palette = useChartPalette();

  return (
    <div style={{ height }} className="w-full" data-testid="chart-daily-cost-trend">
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
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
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
            stroke={palette.forest}
            strokeWidth={2}
            dot={{ r: 2.5, fill: palette.forest, strokeWidth: 0 }}
            activeDot={{ r: 4.5, fill: palette.forest }}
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

  return (
    <div style={{ height }} className="w-full" data-testid="chart-service-comparison">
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
            cursor={{ fill: 'rgba(36, 92, 70, 0.08)' }}
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value, name) => [
              formatCurrency(Number(value ?? 0)),
              name === 'currentUsd' ? 'Current Period' : 'Previous Period',
            ]}
          />
          <Legend
            formatter={(value) => (value === 'currentUsd' ? 'Current Period' : 'Previous Period')}
            wrapperStyle={{ fontSize: '11px' }}
          />
          <Bar
            dataKey="currentUsd"
            fill={palette.forest}
            radius={[0, 4, 4, 0]}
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
            fill={palette.axis}
            fillOpacity={0.45}
            radius={[0, 4, 4, 0]}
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

  return (
    <div style={{ height }} className="w-full" data-testid="chart-cost-change-waterfall">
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
          <ReferenceLine y={0} stroke={palette.axis} strokeOpacity={0.5} />
          <Tooltip
            cursor={{ fill: 'rgba(36, 92, 70, 0.08)' }}
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value) => {
              const num = Number(value ?? 0);
              const prefix = num > 0 ? '+' : num < 0 ? '-' : '';
              return [
                `${prefix}${formatCurrency(Math.abs(num))}`,
                num > 0 ? 'Period Spend Increase' : num < 0 ? 'Period Spend Decrease' : 'No Change',
              ];
            }}
          />
          <Bar dataKey="deltaUsd" radius={[4, 4, 4, 4]} barSize={34} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell
                key={entry.service}
                fill={
                  entry.deltaUsd > 0
                    ? palette.amber
                    : entry.deltaUsd < 0
                    ? palette.forest
                    : palette.axis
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
  const maxCpu = Math.max(0, ...data.map((d) => d.cpuPercent ?? 0));
  const yDomainMax = maxCpu < 20 ? 25 : 100;

  return (
    <div className="h-[210px] w-full" data-testid="chart-utilization">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="cpuFillAmber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={palette.amber} stopOpacity={0.25} />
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
            contentStyle={{
              backgroundColor: palette.tooltipBg,
              borderColor: palette.tooltipBorder,
              color: palette.tooltipText,
              borderRadius: '6px',
              fontSize: '12px',
            }}
            formatter={(value) => [`${value ?? 0}%`, 'Avg CPU Utilization']}
          />
          <Area
            type="monotone"
            dataKey="cpuPercent"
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
