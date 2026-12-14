/**
 * CalculatorCards — a card per public calculator: its kicker, the question it
 * answers and what it gives, linking to its page.
 */
import { Link } from 'react-router';
import type { PublicCalculator } from '../../shared/calculators/publicCatalogue';
import '../styles/calculators.css';

export function CalculatorCards({ calculators }: { calculators: ReadonlyArray<PublicCalculator> }) {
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
