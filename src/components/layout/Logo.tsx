import React from 'react';
import { BRAND_LOGO, BRAND_LOGO_ALT, brandLogoWidth } from '@/shared/brand/brandLogo';

/**
 * The Navigate Wealth logo (True North, December 2026).
 *
 * The artwork is cropped to its ink, so `height` is the logo's real height and
 * the width follows from the aspect ratio. Every surface draws the logo
 * through this component or through `@/shared/brand/brandLogo`, never from a
 * file of its own (GUIDELINES §8.5 rule 7).
 */
interface LogoProps {
  /**
   * `default`: for light backgrounds, sized for the site header.
   * `light`: for dark backgrounds (the footer).
   * `admin`: for light backgrounds, sized for the admin sidebar.
   * `admin-white`: for dark backgrounds, sized for admin hero panels.
   */
  variant?: 'default' | 'light' | 'admin-white' | 'admin';
  /** Overrides the variant's height, in CSS pixels. */
  height?: number;
  className?: string;
}

const VARIANT: Record<
  NonNullable<LogoProps['variant']>,
  { tone: 'light' | 'dark'; height: number }
> = {
  default: { tone: 'light', height: 24 },
  light: { tone: 'dark', height: 26 },
  admin: { tone: 'light', height: 20 },
  'admin-white': { tone: 'dark', height: 30 },
};

export function Logo({ variant = 'default', height, className = '' }: LogoProps) {
  const spec = VARIANT[variant];
  const h = height ?? spec.height;

  return (
    <div className={`${className} flex items-center`}>
      <img
        src={BRAND_LOGO.svg[spec.tone]}
        alt={BRAND_LOGO_ALT}
        width={Math.round(brandLogoWidth(h))}
        height={h}
        loading="eager"
        decoding="sync"
        style={{ height: `${h}px`, width: 'auto', maxWidth: 'none' } as React.CSSProperties}
      />
    </div>
  );
}
