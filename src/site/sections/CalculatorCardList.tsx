/**
 * CalculatorCardList — the cards of some public calculators: each one's
 * photograph, kicker, question and lead, linking to its page. The photograph
 * is decorative (`alt=""`): the card's own words say what it is, as the
 * service cards do.
 *
 * It needs only what public-calculators.json says of each calculator, not
 * the calculator itself, so a page that only links to calculators (a service
 * page) does not load their definitions.
 */
import { Link } from 'react-router';
import type { PublicShareCard } from '../../shared/calculators/publicCatalogue';
import { NwImage } from '../components/NwImage';
import { calculatorPhoto } from './calculatorPhotos';
import '../styles/calculators.css';

export interface CalculatorCardData {
  id: string;
  path: string;
  card: PublicShareCard;
}

export function CalculatorCardList({
  calculators,
}: {
  calculators: ReadonlyArray<CalculatorCardData>;
}) {
  return (
    <ul className={calculators.length === 2 ? 'nwcl-cards nwcl-cards--two' : 'nwcl-cards'}>
      {calculators.map((calculator) => {
        const photo = calculatorPhoto(calculator.id);
        return (
          <li key={calculator.id}>
            <Link className="nwcl-card" to={calculator.path}>
              <span className="nwcl-card-photo">
                <NwImage
                  src={photo.src}
                  imageKey={photo.imageKey}
                  alt=""
                  sizes="(min-width: 2560px) 780px, (min-width: 641px) 31vw, 100vw"
                  width={1440}
                  height={1080}
                />
              </span>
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
        );
      })}
    </ul>
  );
}
