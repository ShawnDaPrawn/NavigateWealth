/**
 * CalculatorCards — a card per public calculator: its kicker, the question it
 * answers and what it gives, linking to its page. With `grouped`, the cards
 * sit under a heading per planning area.
 */
import { Link } from 'react-router';
import {
  groupPublicCalculators,
  type PublicCalculator,
} from '../../shared/calculators/publicCatalogue';
import '../styles/calculators.css';

export function CalculatorCards({
  calculators,
  grouped = false,
}: {
  calculators: ReadonlyArray<PublicCalculator>;
  grouped?: boolean;
}) {
  if (!grouped) return <CardList calculators={calculators} />;
  return (
    <div className="nwcl-groups">
      {groupPublicCalculators(calculators).map((group) => (
        <section key={group.area} className="nwcl-group" aria-label={group.label}>
          <h3 className="nwcl-group-title">{group.label}</h3>
          <CardList calculators={group.calculators} />
        </section>
      ))}
    </div>
  );
}

function CardList({ calculators }: { calculators: ReadonlyArray<PublicCalculator> }) {
  return (
    <ul className="nwcl-cards">
      {calculators.map((calculator) => (
        <li key={calculator.id}>
          <Link className="nwcl-card" to={calculator.path}>
            <span className="nw-eyebrow nwcl-card-kicker">{calculator.card.kicker}</span>
            <span className="nwcl-card-title">
              {calculator.card.title} {calculator.card.accent}
            </span>
            <span className="nwcl-card-text">{calculator.card.lead}</span>
            <span className="nwcl-card-go">
              Open the calculator
              <svg
                aria-hidden="true"
                focusable="false"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
