/**
 * PressHero — the press page's opening: the heading, the media-kit request and
 * a preview of the brand assets the kit contains.
 *
 * The three logos are the True North brand files served from
 * public/brand-assets (see its README): the stacked logo, the same reversed for
 * dark backgrounds, and the compass mark on its own.
 */
import type { MouseEvent } from 'react';
import { BRAND_COLOURS, BRAND_ICON, BRAND_LOGO_STACKED } from '@/shared/brand/brandLogo';
import { PressIcon } from './PressIcons';
import '../styles/sections.css';
import '../styles/press.css';

const LOGO_FULL = BRAND_LOGO_STACKED.svg.light;
const LOGO_REVERSED = BRAND_LOGO_STACKED.svg.dark;
const COMPASS_MARK = BRAND_ICON.svg.light;
/** The compass needle's violet, as the board labels it. */
const BRAND_HEX = BRAND_COLOURS.needle;
/** Intrinsic sizes, so the browser reserves the right box before the files load. */
const STACKED_H = 300;
const ICON_H = 270;

interface PressHeroProps {
  badge: string;
  title: string;
  accent: string;
  lead: string;
  onRequestKit: (event: MouseEvent<HTMLButtonElement>) => void;
  /** In-page anchor of the media contact section. */
  contactHref: string;
}

export function PressHero({
  badge,
  title,
  accent,
  lead,
  onRequestKit,
  contactHref,
}: PressHeroProps) {
  return (
    <section className="nwpr2-hero" aria-label="Hero">
      <div className="nw-grid-bg" aria-hidden="true" />
      <div className="nwpr2-glow" aria-hidden="true" />
      <div className="nw-wrap nwpr2-hero-grid">
        <div>
          <div className="nwpr2-pill">
            <PressIcon name="newspaper" size={14} stroke="#C5CAD3" />
            <span>{badge}</span>
          </div>
          <h1 className="nwpr2-title">
            {title} <span className="nw-accent">{accent}</span>
          </h1>
          <p className="nwpr2-lead">{lead}</p>
          <div className="nwpr2-hero-ctas">
            <button
              type="button"
              className="nw-btn nw-btn--lg nwpr2-kit-btn"
              aria-haspopup="dialog"
              onClick={onRequestKit}
            >
              Request Media Kit <PressIcon name="mail" size={18} />
            </button>
            <a className="nw-ghost-dark nw-btn--lg" href={contactHref}>
              Media Contact
            </a>
          </div>
        </div>

        <div className="nwpr2-brand" role="group" aria-label="Brand assets preview">
          <div className="nwpr2-brand-main">
            <img
              src={LOGO_FULL}
              alt="Navigate Wealth logo with compass mark"
              width={Math.round(STACKED_H * BRAND_LOGO_STACKED.aspect)}
              height={STACKED_H}
              decoding="async"
            />
          </div>
          <div className="nwpr2-brand-dark">
            <img
              src={LOGO_REVERSED}
              alt="Navigate Wealth logo, reversed for dark backgrounds"
              width={Math.round(STACKED_H * BRAND_LOGO_STACKED.aspect)}
              height={STACKED_H}
              decoding="async"
            />
          </div>
          <div className="nwpr2-brand-mark">
            <span className="nwpr2-brand-tile">
              <img
                src={COMPASS_MARK}
                alt="Navigate Wealth compass mark"
                width={Math.round(ICON_H * BRAND_ICON.aspect)}
                height={ICON_H}
                loading="lazy"
                decoding="async"
              />
            </span>
            <span className="nwpr2-hex nw-mono">{BRAND_HEX}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
