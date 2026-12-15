/**
 * CalculatorCards — a card per public calculator (CalculatorCardList). With
 * `grouped`, the cards sit under a heading per planning area.
 */
import {
  groupPublicCalculators,
  type PublicCalculator,
} from '../../shared/calculators/publicCatalogue';
import { CalculatorCardList } from './CalculatorCardList';
import '../styles/calculators.css';

export function CalculatorCards({
  calculators,
  grouped = false,
}: {
  calculators: ReadonlyArray<PublicCalculator>;
  grouped?: boolean;
}) {
  if (!grouped) return <CalculatorCardList calculators={calculators} />;
  return (
    <div className="nwcl-groups">
      {groupPublicCalculators(calculators).map((group) => (
        <section key={group.area} className="nwcl-group" aria-label={group.label}>
          <h3 className="nwcl-group-title">{group.label}</h3>
          <CalculatorCardList calculators={group.calculators} />
        </section>
      ))}
    </div>
  );
}
