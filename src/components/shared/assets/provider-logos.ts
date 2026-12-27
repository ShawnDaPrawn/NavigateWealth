/**
 * Provider Logos — Centralised Asset Registry
 *
 * Single source of truth for all financial provider logo imports.
 * Every page, modal, and carousel that displays provider logos must
 * import from this module instead of declaring its own figma:asset imports.
 *
 * This eliminates ~60 redundant import declarations across 11 files
 * and ensures logo references are consistent and maintainable.
 *
 * Guidelines §5.3 — centralised constants and configuration
 * Memory Audit §3 — image & vector control
 */

// ─── Individual logo imports (each asset resolved once) ───────────────────────
import allanGrayLogo from 'figma:asset/fd6511affe61694a459c9045604285d749d7eec8.png';
import brightRockLogo from 'figma:asset/7f3a830d4aaf877636e790293960ff63a842e4fa.png';
import capitalLegacyLogo from 'figma:asset/c505e16f603199f9f6e099328fa60863eea2b0a4.png';
import coronationLogo from 'figma:asset/595b5dafa415eb1b2bc7151fc2a63aa7de133bf7.png';
import discoveryLogo from 'figma:asset/ec22996319fc583c67408cd6d525bfd9d80a3c28.png';
import ewSerfonteinLogo from 'figma:asset/5ad590314498c6876333b25d45ae64ea2938787f.png';
import foordLogo from 'figma:asset/976b36cb93a482d9038bf171da4d6486ad5cb63d.png';
import hollardLogo from 'figma:asset/b0906bc7f1c0d8e245965e6df2752c0454fc4f4f.png';
import inn8Logo from 'figma:asset/796c1e649470eb0836626041af34ac621ac5579f.png';
import justLogo from 'figma:asset/b97811d5cc1be8c99fd6e9de8a94e3fa8dcff34a.png';
import libertyLogo from 'figma:asset/babc74c9965824d11fb6fe0aa9dd0133e10fd66b.png';
import mgLogo from 'figma:asset/83a693d0df5b34f67359bea0637a1a7bdafd7dab.png';
import momentumLogo from 'figma:asset/658982ebed7e0dfaed88848d4c25d44da4ec2b0d.png';
import nedgroupLogo from 'figma:asset/d2f23419f5e5c73e716376345466d20f0f42be51.png';
import oldMutualLogo from 'figma:asset/eeda4aac6f4cf8965f899a22c841c57c87562d12.png';
import orbisLogo from 'figma:asset/21ca9e8be8f548a116136e617f31dad64fcf98ca.png';
import profinLogo from 'figma:asset/e9ad412b6e704d27523e203d6d64cf4b018d8010.png';
import psgLogo from 'figma:asset/a8f6501f03702c2ff91c21140ee3fed0bd702769.png';
import sanlamLogo from 'figma:asset/ad6ef49da98c4f2ada1c11054e5db1894b83bf2e.png';
import stanlibLogo from 'figma:asset/e599bccdec66ed4c52fa231161e6088f3e4c4b94.png';
import sygniaLogo from 'figma:asset/eb0a94d1f9889b9024b3266d68e2e1ceae56294e.png';
import yellowSquareLogo from 'figma:asset/131a8ec979ac2253c0267cb9f4d58cb3f56e8dfc.png';

/**
 * Hash of each logo's source export, so `ResponsiveImage` can serve the
 * generated AVIF/WebP variants instead of the raw PNG.
 *
 * These are `logoKey` rather than `imageKey` on purpose. An `imageKey` asks
 * `optimize-images.mjs` for the four page widths (480/768/1024/1440); a logo
 * never renders wider than ~200 CSS px, so those top two widths would be
 * generated, deployed, and never fetched. Measured on the 2000x1000 sources:
 * the 1024 and 1440 variants come to ~2.5 MB across the first sixteen files —
 * about half the weight this change exists to remove. `logoKey` gets
 * LOGO_WIDTHS (200/400) instead, which covers 200px at 1x and 2x.
 */
export const PROVIDER_LOGO_KEYS = {
  allanGrayLogo: { logoKey: 'fd6511affe61694a459c9045604285d749d7eec8' },
  brightRockLogo: { logoKey: '7f3a830d4aaf877636e790293960ff63a842e4fa' },
  capitalLegacyLogo: { logoKey: 'c505e16f603199f9f6e099328fa60863eea2b0a4' },
  coronationLogo: { logoKey: '595b5dafa415eb1b2bc7151fc2a63aa7de133bf7' },
  discoveryLogo: { logoKey: 'ec22996319fc583c67408cd6d525bfd9d80a3c28' },
  ewSerfonteinLogo: { logoKey: '5ad590314498c6876333b25d45ae64ea2938787f' },
  foordLogo: { logoKey: '976b36cb93a482d9038bf171da4d6486ad5cb63d' },
  hollardLogo: { logoKey: 'b0906bc7f1c0d8e245965e6df2752c0454fc4f4f' },
  inn8Logo: { logoKey: '796c1e649470eb0836626041af34ac621ac5579f' },
  justLogo: { logoKey: 'b97811d5cc1be8c99fd6e9de8a94e3fa8dcff34a' },
  libertyLogo: { logoKey: 'babc74c9965824d11fb6fe0aa9dd0133e10fd66b' },
  mgLogo: { logoKey: '83a693d0df5b34f67359bea0637a1a7bdafd7dab' },
  momentumLogo: { logoKey: '658982ebed7e0dfaed88848d4c25d44da4ec2b0d' },
  nedgroupLogo: { logoKey: 'd2f23419f5e5c73e716376345466d20f0f42be51' },
  oldMutualLogo: { logoKey: 'eeda4aac6f4cf8965f899a22c841c57c87562d12' },
  orbisLogo: { logoKey: '21ca9e8be8f548a116136e617f31dad64fcf98ca' },
  profinLogo: { logoKey: 'e9ad412b6e704d27523e203d6d64cf4b018d8010' },
  psgLogo: { logoKey: 'a8f6501f03702c2ff91c21140ee3fed0bd702769' },
  sanlamLogo: { logoKey: 'ad6ef49da98c4f2ada1c11054e5db1894b83bf2e' },
  stanlibLogo: { logoKey: 'e599bccdec66ed4c52fa231161e6088f3e4c4b94' },
  sygniaLogo: { logoKey: 'eb0a94d1f9889b9024b3266d68e2e1ceae56294e' },
  yellowSquareLogo: { logoKey: '131a8ec979ac2253c0267cb9f4d58cb3f56e8dfc' },
} as const;

// ─── Named exports ────────────────────────────────────────────────────────────
export {
  allanGrayLogo,
  brightRockLogo,
  capitalLegacyLogo,
  coronationLogo,
  discoveryLogo,
  ewSerfonteinLogo,
  foordLogo,
  hollardLogo,
  inn8Logo,
  justLogo,
  libertyLogo,
  mgLogo,
  momentumLogo,
  nedgroupLogo,
  oldMutualLogo,
  orbisLogo,
  profinLogo,
  psgLogo,
  sanlamLogo,
  stanlibLogo,
  sygniaLogo,
  yellowSquareLogo,
};

/**
 * Every logo binding, keyed by its own identifier. Pairing the source URL with
 * its hash goes through this rather than a third hand-written list: the key
 * space is the binding name, so a typo in either structure is a type error
 * instead of a logo that silently renders the wrong brand.
 */
const LOGO_SOURCES = {
  allanGrayLogo,
  brightRockLogo,
  capitalLegacyLogo,
  coronationLogo,
  discoveryLogo,
  ewSerfonteinLogo,
  foordLogo,
  hollardLogo,
  inn8Logo,
  justLogo,
  libertyLogo,
  mgLogo,
  momentumLogo,
  nedgroupLogo,
  oldMutualLogo,
  orbisLogo,
  profinLogo,
  psgLogo,
  sanlamLogo,
  stanlibLogo,
  sygniaLogo,
  yellowSquareLogo,
} satisfies Record<keyof typeof PROVIDER_LOGO_KEYS, string>;

const LOGO_KEY_BY_SRC = new Map<string, string>(
  Object.entries(LOGO_SOURCES).map(([name, src]) => [
    src,
    PROVIDER_LOGO_KEYS[name as keyof typeof PROVIDER_LOGO_KEYS].logoKey,
  ]),
);

/**
 * Resolve a logo's optimised-variant key from the imported source URL.
 *
 * Returns undefined for anything not in this registry — a provider logo loaded
 * from the database, say — so callers keep their plain <img> path for those
 * rather than pointing <source> at variants that were never generated.
 */
export function logoKeyForSrc(src: string | undefined | null): string | undefined {
  return src ? LOGO_KEY_BY_SRC.get(src) : undefined;
}

// ─── Provider type (shared across consumers) ─────────────────────────────────
export interface ProviderInfo {
  id: string;
  name: string;
  logo: string;
  description: string;
  category: string;
  rating: number;
  established: string;
}

// ─── Lookup map for config-driven UI ──────────────────────────────────────────
export const PROVIDER_LOGO_MAP: Record<string, string> = {
  'allan-gray': allanGrayLogo,
  brightrock: brightRockLogo,
  'capital-legacy': capitalLegacyLogo,
  coronation: coronationLogo,
  discovery: discoveryLogo,
  'ew-serfontein': ewSerfonteinLogo,
  foord: foordLogo,
  hollard: hollardLogo,
  inn8: inn8Logo,
  just: justLogo,
  liberty: libertyLogo,
  'm-g': mgLogo,
  momentum: momentumLogo,
  nedgroup: nedgroupLogo,
  'old-mutual': oldMutualLogo,
  orbis: orbisLogo,
  profin: profinLogo,
  psg: psgLogo,
  sanlam: sanlamLogo,
  stanlib: stanlibLogo,
  sygnia: sygniaLogo,
  'yellow-square': yellowSquareLogo,
} as const;

/**
 * The bundled logo for a provider as its name is stored on a policy or a
 * provider record ("Allan Gray", "Discovery Health", "Hollard "), or undefined
 * when the registry has none (Ninety One, say), so the caller writes the name
 * instead. Matching is on the slug, then on a slug the name starts with.
 */
export function providerLogoForName(
  name: string | undefined | null,
  logos: Record<string, string> = PROVIDER_LOGO_MAP,
): string | undefined {
  const slug = String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) return undefined;
  if (logos[slug]) return logos[slug];
  const prefix = Object.keys(logos).find((key) => slug.startsWith(`${key}-`));
  return prefix ? logos[prefix] || undefined : undefined;
}
