/**
 * Turns an issue's insights into what the activity card draws: the bars for
 * the chosen range and the rows of each breakdown. Pure, so the card only
 * renders.
 */
import type {
  IssueBreakdownDimension,
  IssueBreakdownItem,
  IssueInsights,
} from '../../../../shared/quality/issueInsights';

/** The sparkline in words: "5 events in the last 14 days, 3 in the last 24 hours". */
export function describeRecentActivity(daily: number[], events24h: number): string {
  const total = daily.reduce((sum, n) => sum + n, 0);
  return `${total} event${total === 1 ? '' : 's'} in the last ${daily.length} days, ${events24h} in the last 24 hours`;
}

export const ACTIVITY_RANGES = ['24h', '14d', '90d'] as const;
export type ActivityRange = (typeof ACTIVITY_RANGES)[number];

export const activityRangeLabels: Record<ActivityRange, string> = {
  '24h': '24 hours',
  '14d': '14 days',
  '90d': '90 days',
};

export interface ActivityBar {
  /** Stable key: the bucket's start as the server sent it. */
  key: string;
  /** Under the axis: "14:00" or "06 Dec". */
  label: string;
  /** In the tooltip and the table: "06 Dec 2026, 14:00" or "06 Dec 2026". */
  title: string;
  n: number;
}

const hourLabel = new Intl.DateTimeFormat('en-ZA', { hour: '2-digit', minute: '2-digit' });
const hourTitle = new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short' });
// A day arrives as yyyy-mm-dd, already a day in Africa/Johannesburg. Formatting
// it in UTC keeps it that day wherever the reader's clock is.
const dayLabel = new Intl.DateTimeFormat('en-ZA', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});
const dayTitle = new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeZone: 'UTC' });

function validDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function activityBars(insights: IssueInsights, range: ActivityRange): ActivityBar[] {
  if (range === '24h') {
    return insights.hourly.flatMap((point) => {
      const date = validDate(point.t);
      return date
        ? [
            {
              key: point.t,
              label: hourLabel.format(date),
              title: hourTitle.format(date),
              n: point.n,
            },
          ]
        : [];
    });
  }
  const days = range === '14d' ? insights.daily.slice(-14) : insights.daily;
  return days.flatMap((point) => {
    const date = validDate(`${point.t}T00:00:00Z`);
    return date
      ? [{ key: point.t, label: dayLabel.format(date), title: dayTitle.format(date), n: point.n }]
      : [];
  });
}

export const breakdownLabels: Record<IssueBreakdownDimension, string> = {
  browser: 'Browser',
  os: 'System',
  device: 'Device',
  release: 'Release',
  route: 'Page',
};

/** A commit id is forty characters; seven name it. Anything else is shown whole. */
export function shortRelease(release: string): string {
  return /^[0-9a-f]{12,64}$/i.test(release) ? release.slice(0, 7) : release;
}

export interface BreakdownRow {
  /** What to show; "Not recorded" when the event did not say. */
  label: string;
  /** The full value, for a tooltip, when the label shortens it. */
  full?: string;
  unknown: boolean;
  n: number;
  /** Width of the bar, 0–100, against the largest row in the group. */
  width: number;
}

export interface BreakdownGroup {
  dimension: IssueBreakdownDimension;
  label: string;
  rows: BreakdownRow[];
}

function toRow(dimension: IssueBreakdownDimension, item: IssueBreakdownItem, max: number) {
  const unknown = item.value === '';
  const label = unknown
    ? 'Not recorded'
    : dimension === 'release'
      ? shortRelease(item.value)
      : item.value;
  return {
    label,
    full: label === item.value || unknown ? undefined : item.value,
    unknown,
    n: item.n,
    width: max > 0 ? Math.max(2, Math.round((item.n / max) * 100)) : 0,
  };
}

/**
 * The breakdowns worth showing, in a fixed order. A group whose only row is
 * "Not recorded" says nothing and is left out.
 */
export function breakdownGroups(
  insights: IssueInsights,
  dimensions: readonly IssueBreakdownDimension[],
): BreakdownGroup[] {
  return dimensions.flatMap((dimension) => {
    const items = insights.breakdowns[dimension] ?? [];
    if (items.length === 0 || items.every((item) => item.value === '')) return [];
    const max = Math.max(...items.map((item) => item.n));
    return [
      {
        dimension,
        label: breakdownLabels[dimension],
        rows: items.map((item) => toRow(dimension, item, max)),
      },
    ];
  });
}
