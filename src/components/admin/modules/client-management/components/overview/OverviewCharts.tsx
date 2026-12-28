/**
 * Overview Visualisation Charts — Phase 2
 *
 * Provides three chart components for the Client Overview tab:
 *   1. AssetAllocationChart  — donut pie of asset categories + portfolio values
 *   2. InsuranceCoverageChart — grouped bar: existing vs recommended per risk type
 *   3. CashflowWaterfallChart — waterfall: income → deductions → premiums → disposable
 *
 * All charts use the existing SVG chart library at /components/ui/svg-charts.tsx.
 * No new API calls — all data is derived from existing overview tab state.
 *
 * Guidelines §7.1 — display only; data prep is done in the parent via useMemo.
 * Guidelines §8.3 — status colour vocabulary.
 * Guidelines §8.4 — Design System components for card containers.
 */

import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Badge } from '../../../../../ui/badge';
import { SVGPieChart, SVGBarChart } from '../../../../../ui/svg-charts';
import type { PieSlice, BarChartSeries } from '../../../../../ui/svg-charts';
import {
  type AssetAllocationData,
  type AssetKind,
  type CashflowWaterfallData,
  type InsuranceCoverageItem,
  assetsByKind,
} from '../clientOverview/charts';
import {
  PieChart as PieChartIcon,
  ShieldCheck,
  ArrowDownUp,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';

// ── Shared formatting ──────────────────────────────────────────────────

const ZAR = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

function fmtCurrency(v: number): string {
  return ZAR.format(v);
}

function fmtCompact(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R ${(v / 1_000_000).toFixed(1)}m`;
  if (Math.abs(v) >= 1_000) return `R ${(v / 1_000).toFixed(0)}k`;
  return fmtCurrency(v);
}

// ═══════════════════════════════════════════════════════════════════════
// 1. ASSET ALLOCATION DONUT
// ═══════════════════════════════════════════════════════════════════════

/** Colour palette for asset categories — consistent with Design System */
const ASSET_COLORS: Record<AssetKind, string> = {
  property: '#6d28d9', // brand purple
  retirement: '#16a34a', // green-600
  investment: '#2563eb', // blue-600
  savings: '#0891b2', // cyan-600
  vehicle: '#d97706', // amber-600
  business: '#7c3aed', // violet-600
  personal: '#64748b', // slate-500
  other: '#94a3b8', // slate-400
};

export function AssetAllocationChart({ data }: { data: AssetAllocationData }) {
  const slices = useMemo<PieSlice[]>(
    () =>
      assetsByKind(data).map(({ kind, label, value }) => ({
        name: label,
        value,
        color: ASSET_COLORS[kind],
      })),
    [data],
  );

  const totalValue = useMemo(() => slices.reduce((sum, s) => sum + s.value, 0), [slices]);

  if (slices.length === 0) {
    return (
      <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
        <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center h-7 w-7 rounded-md bg-[#6d28d9]/10 flex-shrink-0">
              <PieChartIcon className="h-3.5 w-3.5 text-[#6d28d9]" />
            </div>
            <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
              Asset Allocation
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="py-8">
          <div className="text-center">
            <p className="text-xs text-gray-400">No asset data available</p>
            <p className="text-[10px] text-gray-300 mt-1">
              Add balance sheet data to view allocation
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
      <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center h-7 w-7 rounded-md bg-[#6d28d9]/10 flex-shrink-0">
            <PieChartIcon className="h-3.5 w-3.5 text-[#6d28d9]" />
          </div>
          <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
            Asset Allocation
          </CardTitle>
          <Badge
            variant="outline"
            className="text-[10px] px-1.5 py-0 h-4 border-gray-200 text-gray-500 ml-auto"
          >
            Total: {fmtCompact(totalValue)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="pt-4 pb-3 px-5">
        <SVGPieChart
          data={slices}
          height={200}
          innerRadius={40}
          tooltipFormatter={(value, name) =>
            `${name}: ${fmtCurrency(value)} (${((value / totalValue) * 100).toFixed(1)}%)`
          }
        />
        {/* Legend */}
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 justify-center">
          {slices.map((s) => (
            <div key={s.name} className="flex items-center gap-1.5">
              <div
                className="h-2.5 w-2.5 rounded-sm flex-shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span className="text-[10px] text-gray-500">{s.name}</span>
              <span className="text-[10px] font-medium text-gray-700">
                {((s.value / totalValue) * 100).toFixed(0)}%
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 2. INSURANCE COVERAGE BAR CHART
// ═══════════════════════════════════════════════════════════════════════

export function InsuranceCoverageChart({ items }: { items: InsuranceCoverageItem[] }) {
  // Build bar chart data
  const barData = useMemo(() => {
    return items
      .filter((item) => item.recommended > 0 || item.existing > 0)
      .map((item) => ({
        category: item.label,
        existing: item.existing,
        recommended: item.recommended,
      }));
  }, [items]);

  const series: BarChartSeries[] = [
    { key: 'existing', label: 'Existing Cover', color: '#16a34a' },
    { key: 'recommended', label: 'Recommended', color: '#d1d5db' },
  ];

  if (barData.length === 0) {
    return (
      <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
        <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center h-7 w-7 rounded-md bg-green-50 flex-shrink-0">
              <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
            </div>
            <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
              Insurance Coverage Analysis
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="py-8">
          <div className="text-center">
            <p className="text-xs text-gray-400">No coverage data available</p>
            <p className="text-[10px] text-gray-300 mt-1">
              Publish a Risk FNA to view coverage analysis
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Count shortfalls
  const shortfalls = barData.filter((d) => d.existing < d.recommended).length;

  return (
    <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
      <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center h-7 w-7 rounded-md bg-green-50 flex-shrink-0">
            <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
          </div>
          <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
            Insurance Coverage Analysis
          </CardTitle>
          {shortfalls > 0 && (
            <Badge
              variant="outline"
              className="text-[10px] px-1.5 py-0 h-4 border-red-200 text-red-600 ml-auto"
            >
              {shortfalls} {shortfalls === 1 ? 'shortfall' : 'shortfalls'}
            </Badge>
          )}
          {shortfalls === 0 && barData.length > 0 && (
            <Badge
              variant="outline"
              className="text-[10px] px-1.5 py-0 h-4 border-green-200 text-green-700 ml-auto"
            >
              Fully covered
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-4 pb-3 px-5">
        <SVGBarChart
          data={barData}
          categoryKey="category"
          series={series}
          height={220}
          yAxisFormatter={(v) => fmtCompact(v)}
          tooltipFormatter={(v) => fmtCurrency(v)}
          showLegend={true}
          showGrid={true}
        />
      </CardContent>
    </Card>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// 3. CASHFLOW WATERFALL CHART
// ═══════════════════════════════════════════════════════════════════════

/**
 * Cashflow waterfall — shows how gross income flows through
 * deductions, premiums, debt, and remaining disposable income.
 *
 * Uses a stacked bar representation rendered as custom SVG
 * (the bar chart library doesn't natively support waterfall,
 * so we use a horizontal stacked bar approach).
 */
export function CashflowWaterfallChart({ data }: { data: CashflowWaterfallData }) {
  const segments = useMemo(() => {
    const taxDeductions = data.grossIncome - data.netIncome;
    const { premiums } = data;

    const items = [
      {
        label: data.netIncomeEstimated ? 'Tax & Deductions (estimated)' : 'Tax & Deductions',
        value: taxDeductions,
        color: '#ef4444',
        type: 'outflow' as const,
      },
      {
        label: 'Risk Premiums',
        value: premiums.risk,
        color: '#6d28d9',
        type: 'outflow' as const,
      },
      {
        label: 'Medical Aid',
        value: premiums.medical,
        color: '#f97316',
        type: 'outflow' as const,
      },
      {
        label: 'Retirement',
        value: premiums.retirement,
        color: '#16a34a',
        type: 'outflow' as const,
      },
      {
        label: 'Investments',
        value: premiums.investment,
        color: '#2563eb',
        type: 'outflow' as const,
      },
      {
        label: 'Employee Benefits',
        value: premiums.employee,
        color: '#7c3aed',
        type: 'outflow' as const,
      },
      {
        label: 'Estate Fee',
        value: premiums.estate,
        color: '#64748b',
        type: 'outflow' as const,
      },
      {
        label: 'Debt Payments',
        value: data.debtPayments,
        color: '#dc2626',
        type: 'outflow' as const,
      },
      {
        label: 'Disposable',
        value: data.disposable,
        color: '#0ea5e9',
        type: 'remainder' as const,
      },
    ].filter((s) => s.value > 0);

    return items;
  }, [data]);

  const hasData = data.grossIncome > 0;

  if (!hasData) {
    return (
      <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
        <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center h-7 w-7 rounded-md bg-blue-50 flex-shrink-0">
              <ArrowDownUp className="h-3.5 w-3.5 text-blue-600" />
            </div>
            <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
              Monthly Cashflow Breakdown
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="py-8">
          <div className="text-center">
            <p className="text-xs text-gray-400">No income data available</p>
            <p className="text-[10px] text-gray-300 mt-1">
              Add income information to view cashflow
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const { disposable } = data;
  const short = disposable < 0;
  const disposableRatio = (disposable / data.grossIncome) * 100;

  // Determine trend indicator
  const TrendIcon = disposableRatio > 30 ? TrendingUp : disposableRatio > 15 ? Minus : TrendingDown;
  const trendColor =
    disposableRatio > 30
      ? 'text-green-600'
      : disposableRatio > 15
        ? 'text-amber-500'
        : 'text-red-500';

  return (
    <Card className="border border-gray-200 rounded-lg bg-white shadow-sm">
      <CardHeader className="px-5 py-3.5 bg-gray-50/40 border-b border-gray-100">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center h-7 w-7 rounded-md bg-blue-50 flex-shrink-0">
            <ArrowDownUp className="h-3.5 w-3.5 text-blue-600" />
          </div>
          <CardTitle className="text-sm font-semibold text-gray-800 !leading-none">
            Monthly Cashflow Breakdown
          </CardTitle>
          <div className="flex items-center gap-1.5 ml-auto">
            <TrendIcon className={`h-3.5 w-3.5 ${trendColor}`} />
            <span className={`text-[11px] font-medium ${trendColor}`}>
              {short ? 'More goes out than comes in' : `${disposableRatio.toFixed(0)}% disposable`}
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-4 pb-4 px-5">
        {/* Gross income header */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-gray-600">Gross Monthly Income</span>
          <span className="text-sm font-bold text-gray-900">{fmtCurrency(data.grossIncome)}</span>
        </div>

        {/* Horizontal stacked bar */}
        <div className="h-8 w-full rounded-lg overflow-hidden flex bg-gray-100">
          {segments.map((seg, i) => {
            const widthPct = (seg.value / data.grossIncome) * 100;
            if (widthPct < 0.5) return null;
            return (
              <div
                key={seg.label}
                className="h-full relative group transition-opacity hover:opacity-90"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: seg.color,
                  borderRight:
                    i < segments.length - 1 ? '1px solid rgba(255,255,255,0.3)' : undefined,
                }}
                title={`${seg.label}: ${fmtCurrency(seg.value)} (${widthPct.toFixed(1)}%)`}
              />
            );
          })}
        </div>

        {/* Legend grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-2 mt-4 [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
          {segments.map((seg) => (
            <div key={seg.label} className="flex items-center gap-2">
              <div
                className="h-2.5 w-2.5 rounded-sm flex-shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              <div className="min-w-0">
                <p className="text-[10px] text-gray-500 truncate">{seg.label}</p>
                <p className="text-xs font-semibold text-gray-800">{fmtCompact(seg.value)}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Bottom summary */}
        <div className="flex items-center justify-between mt-4 pt-3 border-t border-gray-100">
          <span className="text-xs text-gray-500">
            {short ? 'Short each month' : 'Disposable income'}
          </span>
          <span className={`text-sm font-bold ${disposable > 0 ? 'text-sky-600' : 'text-red-600'}`}>
            {fmtCurrency(Math.abs(disposable))}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
