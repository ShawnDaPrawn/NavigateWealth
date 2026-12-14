/**
 * The pieces the Funds band and "Where this money is invested" share: a
 * share bar, and the asset mix looked through the funds (`lookThrough`).
 */
import { ASSET_CLASSES, ASSET_CLASS_LABEL } from '@/shared/funds/fund';
import type { LookThrough } from '@/shared/funds/holdings';
import { fundShare, mixPercent } from './fundNumbers';

export function FundBar({ value, label }: { value: number; label: string }) {
  return (
    <span
      className="block h-1.5 w-full overflow-hidden rounded-full bg-nw-line-soft"
      role="img"
      aria-label={label}
    >
      <span
        className="block h-full rounded-full bg-nw-ink"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}

/**
 * One bar per asset class and one for offshore, with where the figures come
 * from and, when some of the value has no mix in the library, how much of it
 * they stand for.
 */
export function AssetMixList({ look }: { look: LookThrough }) {
  return (
    <>
      <dl className="text-sm">
        {[
          ...ASSET_CLASSES.map((key) => [ASSET_CLASS_LABEL[key], look.mix[key]] as const),
          ['Offshore', look.offshore] as const,
        ].map(([label, figure]) => (
          <div
            key={label}
            className="grid grid-cols-[76px_minmax(0,1fr)_52px] items-center gap-3 border-b border-nw-line-soft py-2 last:border-b-0"
          >
            <dt className="text-nw-text-2">{label}</dt>
            <dd className="contents">
              <FundBar
                value={figure ?? 0}
                label={`${label} ${figure === null ? 'unknown' : mixPercent(figure)}`}
              />
              <span className="text-right tabular-nums text-nw-ink">
                {figure === null ? '–' : mixPercent(figure)}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="ds-meta mt-2">
        From each fund&rsquo;s latest fact sheet in the fund library.
        {look.coverage < 99.5 &&
          ` Covers ${fundShare(look.coverage)} of the value: funds without a mix in the library are left out.`}
      </p>
    </>
  );
}
