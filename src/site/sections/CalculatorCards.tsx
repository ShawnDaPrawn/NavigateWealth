/**
 * CalculatorCards — a card per public calculator (CalculatorCardList). With
 * `grouped`, the cards sit under a heading per planning area. The areas with
 * one calculator come last, where they share a row on wider screens instead of
 * each leaving most of one empty.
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
  const groups = groupPublicCalculators(calculators);
  const isSingle = (group: (typeof groups)[number]) => group.calculators.length === 1;
  return (
    <div className="nwcl-groups">
      {[...groups.filter((group) => !isSingle(group)), ...groups.filter(isSingle)].map((group) => (
        <section
          key={group.area}
          className={isSingle(group) ? 'nwcl-group nwcl-group--one' : 'nwcl-group'}
          aria-label={group.label}
        >
          <h3 className="nwcl-group-title">{group.label}</h3>
          <CalculatorCardList calculators={group.calculators} />
        </section>
      ))}
    </div>
  );
}
