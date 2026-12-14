/**
 * CalculatorHero — the navy opening of the calculators index and of each
 * calculator: the breadcrumb, the kicker, the question as the heading, and
 * the lead. The line saying the page is general information is the one the
 * site already publishes for Ask Vasco, word for word (§23.1).
 */
import { Link } from 'react-router';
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
}

export const GENERAL_INFORMATION_LINE = 'General information only — not personal financial advice.';

export function CalculatorHero({ crumbs, kicker, title, accent, lead }: CalculatorHeroProps) {
  return (
    <section className="nwcl-hero" aria-label="Introduction">
      <div className="nw-grid-bg nwcl-fade" aria-hidden="true" />
      <div className="nw-wrap nwcl-hero-inner">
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
    </section>
  );
}
