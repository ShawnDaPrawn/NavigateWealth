/** The marks on a policy's schedule: the provider's logo and a business purpose. */
import { ProviderLogo } from '../../shared/ProviderLogo';
import { providerLogoForName } from '../../shared/assets/provider-logos';

/** The provider's logo where the registry has one, otherwise its name. */
export function ProviderMark({ name, size }: { name: string; size: 'strip' | 'summary' }) {
  const src = providerLogoForName(name);
  if (!src) {
    return (
      <span className="whitespace-nowrap text-sm font-semibold text-nw-ink" data-provider-name="">
        {name}
      </span>
    );
  }
  // The bundled logos are 2:1 with clear space around the mark, so the image
  // box is taller than the slot and the mark itself sits at the slot's height.
  return size === 'strip' ? (
    <ProviderLogo
      src={src}
      alt={name}
      width={136}
      height={68}
      className="-my-3 h-[68px] w-[136px] object-contain object-left"
    />
  ) : (
    <ProviderLogo
      src={src}
      alt={name}
      width={112}
      height={56}
      className="-my-3.5 h-14 w-28 object-contain object-left"
    />
  );
}

/** A business purpose, as a quiet slate tag. */
export function PurposeTag({ purpose }: { purpose: string }) {
  return (
    <span className="inline-flex whitespace-nowrap rounded border border-nw-biz-line bg-nw-biz-tint px-2 py-0.5 text-xs font-semibold text-nw-biz">
      {purpose}
    </span>
  );
}
