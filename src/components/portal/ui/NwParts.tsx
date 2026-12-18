/**
 * The portal's small drawn parts (design: `.pill`, `.meter`): a status pill
 * and a progress bar. Class lists live in `nw.ts`.
 */
import type { ReactNode } from 'react';
import { METER_FILL, PILL, type Tone } from './nw';

export function Pill({ tone = 'plain', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={PILL[tone]}>{children}</span>;
}

/**
 * A bar `value` percent full (clamped to 0–100). Decorative by default: the
 * figure it draws is always in the text beside it. Give `label` when it is not.
 */
export function Meter({
  value,
  fill = 'ink',
  tall = false,
  label,
}: {
  value: number;
  fill?: keyof typeof METER_FILL;
  tall?: boolean;
  label?: string;
}) {
  const width = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className={`${tall ? 'h-2.5' : 'h-1.5'} overflow-hidden rounded-[3px] bg-[#efebe3]`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <div className={`h-full rounded-[3px] ${METER_FILL[fill]}`} style={{ width: `${width}%` }} />
    </div>
  );
}
