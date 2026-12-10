import { useMemo } from 'react';
import { CALCULATORS, findCalculator } from '../../../../../shared/calculators/catalogue';
import { useCurrentUserPermissions } from '../../personnel';
import { useBreadcrumbTrail, useUrlState } from '../../../layout/page';
import { CalculatorsList } from './CalculatorsList';
import { RetirementCalculator } from './RetirementCalculator';
import { CalculatorWorkspace } from './framework/CalculatorWorkspace';

/**
 * The calculator catalogue; one calculator opens as a page of its own
 * (?calculator=<id>), so reload, Back and a pasted link return to it.
 */
export function CalculatorsManager() {
  const ids = useMemo(() => ['none', 'retirement', ...CALCULATORS.map((c) => c.id)], []);
  const [active, setActive] = useUrlState<string>('calculator', 'none', ids);
  const { isSuperAdmin } = useCurrentUserPermissions();

  const definition = findCalculator(active);
  const openTitle = active === 'retirement' ? 'Retirement Planner' : definition?.title;

  useBreadcrumbTrail(
    openTitle
      ? [{ label: 'Calculators', onClick: () => setActive('none') }, { label: openTitle }]
      : [{ label: 'Calculators' }],
  );

  if (active === 'retirement') {
    return <RetirementCalculator onBack={() => setActive('none')} />;
  }
  if (definition) {
    // Keyed so one calculator's inputs never carry into the next.
    return (
      <CalculatorWorkspace
        key={definition.id}
        calculator={definition}
        onBack={() => setActive('none')}
      />
    );
  }

  return (
    <CalculatorsList
      showPlanned={isSuperAdmin}
      onSelectCalculator={(id) => setActive(ids.includes(id) ? id : 'none')}
    />
  );
}
