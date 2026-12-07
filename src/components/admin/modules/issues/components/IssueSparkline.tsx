/**
 * Fourteen days of an issue at a glance: one thin bar a day, oldest on the
 * left, today on the right. One series, so one colour and no legend; the
 * sentence in its label says the same thing in words.
 */
import { describeRecentActivity } from '../issueActivity';

const BAR_WIDTH = 4;
const GAP = 2;
const HEIGHT = 24;

export function IssueSparkline({ daily, events24h }: { daily: number[]; events24h: number }) {
  const max = Math.max(1, ...daily);
  const width = daily.length * (BAR_WIDTH + GAP) - GAP;
  const label = describeRecentActivity(daily, events24h);

  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={HEIGHT}
      viewBox={`0 0 ${width} ${HEIGHT}`}
      className="shrink-0"
    >
      <title>{label}</title>
      {daily.map((n, index) => {
        // A day with events is never shorter than 3px; a quiet day is a tick
        // on the baseline, so the fourteen days are still countable.
        const height = n > 0 ? Math.max(3, Math.round((n / max) * HEIGHT)) : 1;
        return (
          <rect
            key={index}
            x={index * (BAR_WIDTH + GAP)}
            y={HEIGHT - height}
            width={BAR_WIDTH}
            height={height}
            rx={n > 0 ? 1 : 0}
            className={n > 0 ? 'fill-nw-violet' : 'fill-gray-300'}
          />
        );
      })}
    </svg>
  );
}
