/**
 * CalculatorTakeFurther — the panel under a public calculator's answer that
 * opens the next public calculator with the figures it needs already in
 * (calculatorHandOff.ts). Nothing is shown when the answer leads nowhere
 * public.
 */
import { Link } from 'react-router';
import type { PublicHandOff } from './calculatorHandOff';
import '../styles/calculators.css';

interface CalculatorTakeFurtherProps {
  handOffs: ReadonlyArray<PublicHandOff>;
  onFollow: (handOff: PublicHandOff) => void;
}

export function CalculatorTakeFurther({ handOffs, onFollow }: CalculatorTakeFurtherProps) {
  if (handOffs.length === 0) return null;
  return (
    <div className="nwcl-panel nwcl-further">
      <h2 className="nwcl-panel-title">Take this further</h2>
      <p className="nwcl-next-text">Your figures go with you. Nothing is sent or saved.</p>
      <ul className="nwcl-further-list">
        {handOffs.map((handOff) => (
          <li key={handOff.to.id}>
            <Link
              className="nwcl-further-link"
              to={handOff.to.path}
              onClick={() => onFollow(handOff)}
            >
              <span className="nwcl-further-label">{handOff.label}</span>
              <span className="nwcl-further-to">{handOff.to.card.kicker}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
