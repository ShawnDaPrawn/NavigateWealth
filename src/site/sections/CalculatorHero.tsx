/**
 * CalculatorHero — the navy opening of the calculators index and of each
 * calculator: the breadcrumb, the kicker, the question as the heading, and
 * the lead. The line saying the page is general information is the one the
 * site already publishes for Ask Vasco, word for word (§23.1).
 */
import { Link } from 'react-router';
import { NwImage } from '../components/NwImage';
import type { CalculatorPhoto } from './calculatorPhotos';
import '../styles/sections.css';
import '../styles/calculators.css';

export interface CalculatorCrumb {
  label: string;
  /** Omitted for the page itself. */
  to?: string;
}

interface CalculatorHeroProps {
  crumbs: CalculatorCrumb[];
  kicker: string;
  title: string;
  accent: string;
  lead: string;
  /**
   * The calculator's photograph, beside the words on a wide screen. Phones
   * never load it: the figures come first there, and the card already showed it.
   */
  photo?: CalculatorPhoto;
}

/** Below this width the hero is words only. */
const PHOTO_HIDDEN_BELOW = 959;

export const GENERAL_INFORMATION_LINE = 'General information only — not personal financial advice.';

export function CalculatorHero({
  crumbs,
  kicker,
  title,
  accent,
  lead,
  photo,
}: CalculatorHeroProps) {
  return (
    <section className="nwcl-hero" aria-label="Introduction">
      <div className="nw-grid-bg nwcl-fade" aria-hidden="true" />
      <div
        className={
          photo ? 'nw-wrap nwcl-hero-inner nwcl-hero-inner--photo' : 'nw-wrap nwcl-hero-inner'
        }
      >
        <div className="nwcl-hero-words">
          <nav aria-label="Breadcrumb" className="nw-mono nwcl-crumbs">
            <ol>
              {crumbs.map((crumb) => (
                <li key={crumb.label}>
                  {crumb.to ? (
                    <Link to={crumb.to}>{crumb.label}</Link>
                  ) : (
                    <span aria-current="page">{crumb.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <p className="nw-eyebrow nwcl-kicker">{kicker}</p>
          <h1 className="nwcl-title">
            {title} <span className="nw-accent">{accent}</span>
          </h1>
          <p className="nwcl-lead">{lead}</p>
          <p className="nwcl-info">{GENERAL_INFORMATION_LINE}</p>
        </div>
        {photo && (
          <div className="nwcl-hero-photo">
            <NwImage
              src={photo.src}
              imageKey={photo.imageKey}
              alt=""
              sizes="(min-width: 2560px) 1030px, 42vw"
              width={1440}
              height={1080}
              priority
              hiddenBelow={PHOTO_HIDDEN_BELOW}
            />
          </div>
        )}
      </div>
    </section>
  );
}
