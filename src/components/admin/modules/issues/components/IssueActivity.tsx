/**
 * How often an issue happens and who it happens to, from its recorded events.
 *
 * Forms: the headline figures are stat tiles, not a chart. Events over time
 * is one series of counts, so it is bars from a zero baseline in one colour
 * with no legend (the card's title names it). A breakdown is a short table
 * with one bar per row in the same colour, because the job is comparing
 * magnitude. The tables are also the accessible view of each chart.
 */
import { useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Skeleton } from '../../../../ui/skeleton';
import {
  ISSUE_BREAKDOWN_DIMENSIONS,
  type IssueInsights,
} from '../../../../../shared/quality/issueInsights';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsSegmented,
  DsStat,
  DsStats,
  DsState,
  ErrorState,
} from '../../../layout/page';
import { useIssueInsights } from '../hooks';
import {
  ACTIVITY_RANGES,
  activityBars,
  activityRangeLabels,
  breakdownGroups,
  type ActivityBar,
  type ActivityRange,
  type BreakdownGroup,
} from '../issueActivity';
import { formatDay, pluralize } from '../issuePresentation';
import type { QualityIssue } from '../types';

const RANGE_OPTIONS = ACTIVITY_RANGES.map((value) => ({
  value,
  label: activityRangeLabels[value],
}));

const BAR_COLOUR = '#6d28d9';

function ActivityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ActivityBar }>;
}) {
  const bar = active ? payload?.[0]?.payload : undefined;
  if (!bar) return null;
  return (
    <div className="rounded-lg border border-nw-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-medium text-nw-ink tabular-nums">{pluralize(bar.n, 'event')}</p>
      <p className="text-nw-text-3">{bar.title}</p>
    </div>
  );
}

function EventsChart({ bars, range }: { bars: ActivityBar[]; range: ActivityRange }) {
  return (
    <>
      <div className="h-48" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={bars}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
            barCategoryGap={2}
          >
            <CartesianGrid stroke="#f0f0f0" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 12 }}
              stroke="#9aa3b2"
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              tick={{ fontSize: 12 }}
              stroke="#9aa3b2"
              tickLine={false}
              axisLine={false}
              width={32}
              allowDecimals={false}
            />
            <Tooltip
              content={<ActivityTooltip />}
              cursor={{ fill: 'rgba(109, 40, 217, 0.06)' }}
              isAnimationActive={false}
            />
            <Bar
              dataKey="n"
              fill={BAR_COLOUR}
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Events in the last {activityRangeLabels[range]}</caption>
        <thead>
          <tr>
            <th scope="col">{range === '24h' ? 'Hour' : 'Day'}</th>
            <th scope="col">Events</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.key}>
              <th scope="row">{bar.title}</th>
              <td>{bar.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Breakdown({ group }: { group: BreakdownGroup }) {
  // A page address is long: that group gets the full width of the card.
  const wide = group.dimension === 'route';
  return (
    <table className={`w-full text-sm ${wide ? 'sm:col-span-2' : ''}`}>
      <caption className="pb-2 text-left text-xs font-semibold tracking-wide text-nw-text-3 uppercase">
        {group.label}
      </caption>
      <tbody>
        {group.rows.map((row) => (
          <tr key={row.full ?? row.label}>
            <th
              scope="row"
              title={row.full}
              className={`w-2/5 max-w-0 truncate py-1 pr-3 text-left font-normal ${
                row.unknown ? 'text-nw-text-3' : 'text-nw-ink'
              }`}
            >
              {row.label}
            </th>
            <td className="py-1">
              <div className="h-2" aria-hidden="true">
                <div
                  className={`h-2 rounded-r ${row.unknown ? 'bg-gray-300' : 'bg-nw-violet'}`}
                  style={{ width: `${row.width}%` }}
                />
              </div>
            </td>
            <td className="w-12 py-1 pl-3 text-right text-nw-ink tabular-nums">
              {row.n.toLocaleString('en-ZA')}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ActivityFigures({ insights }: { insights: IssueInsights }) {
  return (
    // Three figures, so three columns from a tablet up (the default is four).
    <DsStats className="md:grid-cols-3">
      <DsStat
        label="Events"
        value={insights.total.toLocaleString('en-ZA')}
        meta={
          insights.firstEventAt
            ? `since ${formatDay(insights.firstEventAt)}`
            : 'in the last 90 days'
        }
      />
      <DsStat
        label="Last 24 hours"
        value={insights.events24h.toLocaleString('en-ZA')}
        meta={`${insights.events14d.toLocaleString('en-ZA')} in the last 14 days`}
      />
      <DsStat
        label="People"
        value={insights.users.toLocaleString('en-ZA')}
        meta={
          insights.signedOutEvents > 0
            ? `signed in, plus ${pluralize(insights.signedOutEvents, 'signed-out event')}`
            : 'signed in'
        }
      />
    </DsStats>
  );
}

/** The activity section of an issue's page. Only runtime issues have events. */
export function IssueActivity({ issue }: { issue: QualityIssue }) {
  const { data: insights, isLoading, error, refetch } = useIssueInsights(issue.fingerprint);
  const [range, setRange] = useState<ActivityRange>('14d');
  const bars = useMemo(() => (insights ? activityBars(insights, range) : []), [insights, range]);
  const groups = useMemo(
    () => (insights ? breakdownGroups(insights, ISSUE_BREAKDOWN_DIMENSIONS) : []),
    [insights],
  );

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading activity">
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  if (error || !insights) {
    return (
      <ErrorState
        title="Couldn't load this issue's activity"
        details={error instanceof Error ? error.message : undefined}
        onRetry={() => void refetch()}
      />
    );
  }

  if (insights.total === 0) {
    return (
      <DsCard>
        <DsState icon={<Activity className="h-5 w-5" />} title="No events recorded">
          Each time this error happens from now on, it is recorded here and kept for 90 days.
        </DsState>
      </DsCard>
    );
  }

  return (
    <div className="space-y-4">
      <ActivityFigures insights={insights} />
      <DsCard>
        <DsCardHead
          title="Events over time"
          actions={
            <DsSegmented label="Period" value={range} onChange={setRange} options={RANGE_OPTIONS} />
          }
        />
        <DsCardBody>
          <EventsChart bars={bars} range={range} />
        </DsCardBody>
      </DsCard>
      {groups.length > 0 ? (
        <DsCard>
          <DsCardHead title="Who and where" />
          <DsCardBody className="grid items-start gap-x-10 gap-y-6 sm:grid-cols-2">
            {groups.map((group) => (
              <Breakdown key={group.dimension} group={group} />
            ))}
          </DsCardBody>
        </DsCard>
      ) : null}
    </div>
  );
}
