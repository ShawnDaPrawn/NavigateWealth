/**
 * NavigatorCalculatorsPage — /calculators, the public calculators, logged out.
 *
 * One card per calculator in public-calculators.json, each opening its own
 * page. The search copy is the same file's, which the build's prerender reads
 * too, so crawlers and visitors see the same page.
 */
import { Link } from 'react-router';
import { SEO, createWebPageSchema } from '../../components/seo/SEO';
import { getSEOData } from '../../components/seo/seo-config';
import {
  PUBLIC_CALCULATORS,
  PUBLIC_CALCULATORS_INDEX,
} from '../../shared/calculators/publicCatalogue';
import { CalculatorHero } from '../sections/CalculatorHero';
import { CalculatorCards } from '../sections/CalculatorCards';
import '../styles/navigator.css';
import '../styles/sections.css';
import '../styles/calculators.css';

export function NavigatorCalculatorsPage() {
  const seoData = getSEOData('calculators');
  const card = PUBLIC_CALCULATORS_INDEX.card;

  return (
    <div className="nw-site nw-base nwcl">
      <SEO
        title={seoData.title}
        description={seoData.description}
        keywords={seoData.keywords}
        canonicalUrl={seoData.canonicalUrl}
        ogType={seoData.ogType}
        structuredData={createWebPageSchema(
          seoData.title,
          seoData.description,
          seoData.canonicalUrl,
        )}
      />

      <CalculatorHero
        crumbs={[{ label: 'Home', to: '/' }, { label: 'Calculators' }]}
        kicker={card.kicker}
        title={card.title}
        accent={card.accent}
        lead={card.lead}
      />

      <section className="nwcl-section" aria-labelledby="nwcl-list-title">
        <div className="nw-wrap">
          <h2 id="nwcl-list-title" className="nwcl-section-title">
            Choose a calculator
          </h2>
          <p className="nwcl-section-lead">
            Free, with no sign-up. Each works the figures out in your browser as you type.
          </p>
          <CalculatorCards calculators={PUBLIC_CALCULATORS} grouped />
        </div>
      </section>

      <section className="nwcl-section nwcl-section--paper" aria-labelledby="nwcl-talk-title">
        <div className="nw-wrap nwcl-talk">
          <div>
            <h2 id="nwcl-talk-title" className="nwcl-section-title">
              Want a second opinion on the numbers?
            </h2>
            <p className="nwcl-section-lead">
              A calculator answers one question. A financial plan puts the answers together.
            </p>
          </div>
          <Link className="nw-btn nw-btn--lg" to="/schedule-consultation">
            Schedule a Free Consultation
          </Link>
        </div>
      </section>
    </div>
  );
}

export default NavigatorCalculatorsPage;
