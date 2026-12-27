import { useMemo, useState } from 'react';
import { CALCULATORS, findCalculator } from '../../../../../shared/calculators/catalogue';
import type { CalculatorValues } from '../../../../../shared/calculators/types';
import { useCurrentUserPermissions } from '../../personnel';
import { useBreadcrumbTrail, useUrlState } from '../../../layout/page';
import { TaxTablesNotice } from '../../../layout/page/TaxTablesNotice';
import { CalculatorsList } from './CalculatorsList';
import { CalculatorWorkspace } from './framework/CalculatorWorkspace';
import type { CalculatorCarry, CalculatorSubject } from './framework/subject';

/** A calculator opened from another one, and the way back to it. */
interface HandOff {
  /** The calculator that was opened, and what it opened with. */
  to: string;
  carried: CalculatorCarry;
  /** The calculator it was opened from, with its inputs as they were. */
  from: { id: string; title: string; values: CalculatorValues };
}

/**
 * The calculator catalogue; one calculator opens as a page of its own
 * (?calculator=<id>), so reload and a pasted link return to it.
 *
 * A calculator can hand its answer to another one. What is handed over is
 * kept here, not in the address, so it lasts until the adviser leaves the
 * pair: the back link of the second returns to the first with its inputs as
 * they were.
 */
export function CalculatorsManager() {
  const ids = useMemo(() => ['none', ...CALCULATORS.map((c) => c.id)], []);
  const [active, setActive] = useUrlState<string>('calculator', 'none', ids);
  const { isSuperAdmin } = useCurrentUserPermissions();
  const [handOff, setHandOff] = useState<HandOff | null>(null);
  // The inputs put back when the back link returns to the first calculator.
  const [returned, setReturned] = useState<{ id: string; carried: CalculatorCarry } | null>(null);

  const definition = findCalculator(active);
  const openTitle = definition?.title;

  const open = (id: string) => {
    setHandOff(null);
    setReturned(null);
    setActive(ids.includes(id) ? id : 'none');
  };

  useBreadcrumbTrail(
    openTitle
      ? [{ label: 'Calculators', onClick: () => open('none') }, { label: openTitle }]
      : [{ label: 'Calculators' }],
  );

  if (definition) {
    const arrived = handOff?.to === definition.id ? handOff : null;
    const carried = arrived?.carried ?? (returned?.id === definition.id ? returned.carried : null);
    const handOver = (
      to: string,
      values: CalculatorValues,
      from: { values: CalculatorValues; subject: CalculatorSubject },
    ) => {
      if (!findCalculator(to)) return;
      setReturned(null);
      setHandOff({
        to,
        carried: { values, subject: from.subject, fromTitle: definition.title },
        from: { id: definition.id, title: definition.title, values: from.values },
      });
      setActive(to);
    };
    const back = () => {
      if (!arrived) {
        open('none');
        return;
      }
      setReturned({
        id: arrived.from.id,
        carried: { values: arrived.from.values, subject: arrived.carried.subject, fromTitle: '' },
      });
      setHandOff(null);
      setActive(arrived.from.id);
    };
    // Keyed so one calculator's inputs never carry into the next unasked.
    return (
      <div className="flex flex-col gap-5">
        <TaxTablesNotice />
        <CalculatorWorkspace
          key={definition.id}
          calculator={definition}
          carried={carried ?? undefined}
          backTo={arrived ? arrived.from.title : undefined}
          onHandOff={handOver}
          onBack={back}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <TaxTablesNotice />
      <CalculatorsList showPlanned={isSuperAdmin} onSelectCalculator={open} />
    </div>
  );
}
