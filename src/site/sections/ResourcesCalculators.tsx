/**
 * ResourcesCalculators — the Resources page's Calculators tab: a card per
 * public calculator, each opening its own page (/calculators/:id). The cards
 * are the calculators index's own, so the two list the same calculators.
 */
import { useId } from 'react';
import { PUBLIC_CALCULATORS } from '../../shared/calculators/publicCatalogue';
import { CalculatorCards } from './CalculatorCards';
import '../styles/resources.css';
import '../styles/calculators.css';

export function ResourcesCalculators() {
  const titleId = useId();
  return (
    <section className="nw-in nwrs-tabsec" aria-labelledby={titleId}>
      <div className="nw-wrap">
        <p className="nw-eyebrow nwrs-eyebrow">Calculators</p>
        <h2 id={titleId} className="nwrs-h2 nwrs-h2--tight nwrs-h2--flush">
          Work out <span className="nwrs-accent-l">the numbers</span>
        </h2>
        <p className="nwcl-section-lead">
          Retirement, your home, your tax, your savings and your family's cover. Free, with no
          sign-up: the figures are worked out in your browser as you type.
        </p>
        <CalculatorCards calculators={PUBLIC_CALCULATORS} grouped />
      </div>
    </section>
  );
}
