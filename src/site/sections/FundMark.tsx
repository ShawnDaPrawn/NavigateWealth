import { ProviderLogo } from '../../components/shared/ProviderLogo';
import { providerLogoForName } from '../../components/shared/assets/provider-logos';

/** An asset manager's logo where the site has one, otherwise its name. */
export function FundMark({ manager }: { manager: string }) {
  const src = providerLogoForName(manager);
  if (!src) return <span className="nwfn-mark nwfn-mark--text">{manager}</span>;
  return (
    <span className="nwfn-mark">
      <ProviderLogo src={src} alt={manager} width={112} height={56} />
    </span>
  );
}
