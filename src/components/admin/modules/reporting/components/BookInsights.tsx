/**
 * BookInsights — the practice's book in one view.
 *
 * Totals first (assets under management, cover, premiums), then the same
 * figures broken down by a demographic, then how the whole book has moved day
 * by day. Ask Vasco answers book questions from this same calculation, so a
 * number here and a number in a conversation are the same number.
 *
 * Forms: headline totals are stat tiles, not a chart. A breakdown is a table
 * with one bar per row in a single hue, because the job is comparing
 * magnitude; the table is also the accessible view of it. The trend is one
 * series on one axis.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info, RefreshCw } from 'lucide-react';
import { Tabs } from '../../../../ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import {
  ErrorState,
  SegmentedList,
  SegmentedTrigger,
  StatCard,
  useUrlState,
} from '../../../layout/page';
import { reportingKeys } from '../../../../../utils/queryKeys';
import { bookInsightsApi } from '../api';
import { formatDay, formatRand, formatRandCompact, shareOf } from '../bookInsightsFormat';
import type { BookDimension, BookMeasure, BookScope } from '../types';

const SCOPES: readonly BookScope[] = ['all', 'clients', 'applicants'];

const MEASURES: readonly BookMeasure[] = [
  'assetsUnderManagement',
  'retirementAssets',
  'investmentAssets',
  'lifeCover',
  'disabilityCover',
  'severeIllnessCover',
  'incomeProtection',
  'monthlyPremiums',
  'monthlyContributions',
];

const DIMENSIONS: readonly BookDimension[] = [
  'ageBand',
  'gender',
  'maritalStatus',
  'province',
  'employmentStatus',
  'incomeBand',
  'relationship',
  'adviser',
];

/** Groups a person falls in when their record does not say. Shown, but muted. */
const UNKNOWN_GROUPS = new Set(['Not recorded', 'Unassigned']);

const STALE_TIME = 5 * 60 * 1000;

export function BookInsights() {
  const [scope, setScope] = useUrlState<BookScope>('scope', 'all', SCOPES);
  const [dimension, setDimension] = useUrlState<BookDimension>('by', 'ageBand', DIMENSIONS);
  const [measure, setMeasure] = useState<BookMeasure>('assetsUnderManagement');

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: reportingKeys.bookInsights(scope),
    queryFn: () => bookInsightsApi.get(scope),
    staleTime: STALE_TIME,
  });

  const trend = useMemo(
    () =>
      (data?.history ?? [])
        .filter((day) => typeof day.measures[measure] === 'number')
        .map((day) => ({ day: formatDay(day.date), value: day.measures[measure] as number })),
    [data?.history, measure],
  );

  if (isLoading) {
    return (
      <div aria-busy="true" aria-label="Loading the book figures" className="space-y-6">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <ErrorState
        title="Couldn't load the book figures"
        onRetry={() => void refetch()}
        details={error instanceof Error ? error.message : undefined}
      />
    );
  }

  const { totals, counts, labels } = data;
  const groups = data.breakdowns[dimension] ?? [];
  const largest = Math.max(0, ...groups.map((group) => group.measures[measure]));
  const recorded = data.completeness[dimension] ?? 0;
  const measureLabel = labels.measures[measure];
  const dimensionLabel = labels.dimensions[dimension];
  const scopeCount: Record<BookScope, number> = {
    all: counts.people,
    clients: counts.clients,
    applicants: counts.applicants,
  };

  return (
    <div className="space-y-6">
      {/* One row of controls above everything they change */}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={scope} onValueChange={(value) => setScope(value as BookScope)}>
          <SegmentedList aria-label="Who to include">
            <SegmentedTrigger value="all">
              Everyone
              <span className="ml-1 tabular-nums text-gray-400">{scopeCount.all}</span>
            </SegmentedTrigger>
            <SegmentedTrigger value="clients">
              Clients
              <span className="ml-1 tabular-nums text-gray-400">{scopeCount.clients}</span>
            </SegmentedTrigger>
            <SegmentedTrigger value="applicants">
              Applicants
              <span className="ml-1 tabular-nums text-gray-400">{scopeCount.applicants}</span>
            </SegmentedTrigger>
          </SegmentedList>
        </Tabs>
        <span className="ds-meta ml-auto">
          As at{' '}
          {new Date(data.generatedAt).toLocaleString('en-ZA', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="gap-2"
        >
          <RefreshCw className={isFetching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
          Refresh
        </Button>
      </div>

      {/* Headline totals */}
      <section
        aria-label="Totals"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6"
      >
        <StatCard
          label="Assets under management"
          value={
            <span title={formatRand(totals.measures.assetsUnderManagement)}>
              {formatRandCompact(totals.measures.assetsUnderManagement)}
            </span>
          }
          meta={`${formatRandCompact(totals.measures.retirementAssets)} retirement · ${formatRandCompact(totals.measures.investmentAssets)} investments`}
        />
        <StatCard
          label="Life cover"
          value={
            <span title={formatRand(totals.measures.lifeCover)}>
              {formatRandCompact(totals.measures.lifeCover)}
            </span>
          }
          meta="Lump sum on death"
        />
        <StatCard
          label="Disability cover"
          value={
            <span title={formatRand(totals.measures.disabilityCover)}>
              {formatRandCompact(totals.measures.disabilityCover)}
            </span>
          }
          meta="Lump sum"
        />
        <StatCard
          label="Severe illness cover"
          value={
            <span title={formatRand(totals.measures.severeIllnessCover)}>
              {formatRandCompact(totals.measures.severeIllnessCover)}
            </span>
          }
          meta="Lump sum"
        />
        <StatCard
          label="Income protection"
          value={
            <span title={formatRand(totals.measures.incomeProtection)}>
              {formatRandCompact(totals.measures.incomeProtection)}
            </span>
          }
          meta="Benefit a month"
        />
        <StatCard
          label="People"
          value={totals.people}
          meta={`${totals.withPolicies} with a policy · ${totals.policies} ${totals.policies === 1 ? 'policy' : 'policies'}`}
        />
      </section>

      {/* Breakdown by a demographic */}
      <section className="ds-card" aria-labelledby="book-breakdown-heading">
        <div className="ds-card-h flex-wrap gap-3">
          <h2 id="book-breakdown-heading">
            {measureLabel} by {dimensionLabel.toLowerCase()}
          </h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select value={measure} onValueChange={(value) => setMeasure(value as BookMeasure)}>
              <SelectTrigger className="w-[250px]" aria-label="Figure">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MEASURES.map((id) => (
                  <SelectItem key={id} value={id}>
                    {labels.measures[id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={dimension}
              onValueChange={(value) => setDimension(value as BookDimension)}
            >
              <SelectTrigger className="w-[180px]" aria-label="Break down by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DIMENSIONS.map((id) => (
                  <SelectItem key={id} value={id}>
                    By {labels.dimensions[id].toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">Nobody in this group yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">
                    {dimensionLabel}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    People
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    With a policy
                  </th>
                  <th scope="col" className="w-[38%] px-3 py-2.5 font-medium">
                    {measureLabel}
                  </th>
                  <th scope="col" className="px-5 py-2.5 text-right font-medium">
                    Share
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {groups.map((group) => {
                  const value = group.measures[measure];
                  const width =
                    largest > 0 ? Math.max((value / largest) * 100, value > 0 ? 1 : 0) : 0;
                  const unknown = UNKNOWN_GROUPS.has(group.label);
                  return (
                    <tr key={group.label}>
                      <th
                        scope="row"
                        className={`px-5 py-2.5 text-left font-medium ${unknown ? 'text-gray-500' : 'text-gray-900'}`}
                      >
                        {group.label}
                      </th>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">
                        {group.people}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700">
                        {group.withPolicies}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-3">
                          <div className="h-2 flex-1" aria-hidden="true">
                            <div
                              className={`h-2 rounded-r ${unknown ? 'bg-gray-300' : 'bg-nw-violet'}`}
                              style={{ width: `${width}%` }}
                            />
                          </div>
                          <span
                            className="w-24 shrink-0 text-right tabular-nums text-gray-900"
                            title={formatRand(value)}
                          >
                            {formatRandCompact(value)}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-gray-700">
                        {shareOf(value, totals.measures[measure])}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-gray-200 text-gray-900">
                <tr>
                  <th scope="row" className="px-5 py-2.5 text-left font-semibold">
                    Total
                  </th>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {totals.people}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {totals.withPolicies}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {formatRand(totals.measures[measure])}
                  </td>
                  <td className="px-5 py-2.5" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {recorded < totals.people && (
          <p className="flex items-start gap-2 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
            <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {dimensionLabel} is recorded for {recorded} of {totals.people}{' '}
            {totals.people === 1 ? 'person' : 'people'}. The rest are counted in the muted row, so
            the breakdown sharpens as profiles are completed.
          </p>
        )}
      </section>

      {/* The whole book over time */}
      <section className="ds-card" aria-labelledby="book-trend-heading">
        <div className="ds-card-h">
          <h2 id="book-trend-heading">{measureLabel}, whole book, day by day</h2>
        </div>
        <div className="p-5">
          {trend.length < 2 ? (
            <p className="text-sm text-gray-500">
              The trend starts here. The book&apos;s totals are recorded once a day, the first time
              these figures are read, so a line appears from the second day.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 12 }} stroke="#9aa3b2" />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    stroke="#9aa3b2"
                    width={72}
                    // A line shows movement, so the axis fits the data; from zero,
                    // a book that grew three percent reads as a flat line.
                    domain={['auto', 'auto']}
                    tickFormatter={(value: number) => formatRandCompact(value)}
                  />
                  <Tooltip
                    formatter={(value) => [formatRand(Number(value)), measureLabel]}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2ddd3',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    name={measureLabel}
                    stroke="#6d28d9"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      <p className="flex items-start gap-2 text-xs text-gray-500">
        <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Assets under management are retirement assets plus investment assets; cover is not an
          asset and is shown on its own. Income protection is a monthly benefit, not a lump sum.
          Cover and funds held through an employer are included. All figures come from the policies
          captured on the platform, and Ask Vasco answers book questions from this same calculation.
        </span>
      </p>
    </div>
  );
}
