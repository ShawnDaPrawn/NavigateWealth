/** The marks on a fund's row: its manager's logo and its asset mix as one bar. */
import { ProviderLogo } from '../../../../shared/ProviderLogo';
import { providerLogoForName } from '../../../../shared/assets/provider-logos';
import { ASSET_CLASSES, ASSET_CLASS_LABEL, type AssetClass, type Fund } from '@/shared/funds/fund';
import { pct } from './fundFormat';

/** The manager's logo where the registry has one, otherwise its name. */
export function ManagerMark({ name }: { name: string | null }) {
  const src = providerLogoForName(name);
  return (
    <span className="flex h-9 w-[84px] shrink-0 items-center overflow-hidden text-xs font-semibold leading-4 text-nw-ink">
      {src && name ? (
        // The bundled logos are 2:1 with clear space around the mark, so the
        // image is taller than its slot.
        <ProviderLogo
          src={src}
          alt={name}
          width={84}
          height={42}
          className="h-[42px] w-[84px] object-contain object-left"
        />
      ) : (
        (name ?? 'No manager')
      )}
    </span>
  );
}

const CLASS_FILL: Record<AssetClass, string> = {
  equity: 'bg-nw-ink',
  bonds: 'bg-slate-500',
  property: 'bg-slate-400',
  cash: 'bg-slate-300',
  other: 'bg-slate-200',
};

/** The asset classes as one bar, with the two figures an adviser looks for first. */
export function FundMixBar({ fund }: { fund: Fund }) {
  const given = ASSET_CLASSES.filter((key) => (fund.mix[key] ?? 0) > 0);
  if (given.length === 0) return <span className="text-nw-text-3">–</span>;
  const label = given
    .map((key) => `${ASSET_CLASS_LABEL[key]} ${pct(fund.mix[key])}`)
    .concat(fund.offshore === null ? [] : [`held offshore ${pct(fund.offshore)}`])
    .join(', ');
  return (
    <div>
      <div
        role="img"
        aria-label={label}
        className="flex h-1.5 w-full gap-px overflow-hidden rounded-full"
      >
        {given.map((key) => (
          <span
            key={key}
            className={CLASS_FILL[key]}
            style={{ width: `${Math.min(100, fund.mix[key] ?? 0)}%` }}
          />
        ))}
      </div>
      <div className="ds-meta mt-1 tabular-nums">
        {`${pct(fund.mix.equity ?? 0)} equity`}
        {fund.offshore === null ? '' : `, ${pct(fund.offshore)} offshore`}
      </div>
    </div>
  );
}
