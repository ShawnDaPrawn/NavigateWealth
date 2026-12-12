/**
 * A client's saved scenarios for the open calculator in one table: the
 * inputs that differ, then the figures each scenario comes to.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  CalculatorDefinition,
  CalculatorValues,
} from '../../../../../../shared/calculators/types';
import { resourceKeys } from '../../../../../../utils/queryKeys';
import { cn } from '../../../../../ui/utils';
import { DsButton, DsCard, DsCardBody, DsCardHead, DsState } from '../../../../layout/page';
import { calculatorScenariosApi } from '../../api';
import { compareScenarios } from './compare';

interface ScenarioComparisonProps {
  calculator: CalculatorDefinition<CalculatorValues>;
  clientId: string;
  onClose: () => void;
}

/** The fewest saved scenarios there is anything to compare between. */
export const FEWEST_TO_COMPARE = 2;

export function ScenarioComparisonCard({ calculator, clientId, onClose }: ScenarioComparisonProps) {
  // The same query the saved scenarios card runs. It has just loaded the
  // list, so opening the comparison asks for nothing; a scenario saved or
  // deleted there invalidates the query and shows here.
  const scenarios = useQuery({
    queryKey: resourceKeys.calculatorScenarios(calculator.id, clientId),
    queryFn: () => calculatorScenariosApi.list(calculator.id, clientId),
    refetchOnMount: false,
  });
  const saved = scenarios.data;
  const comparison = useMemo(
    () => (saved && saved.length >= FEWEST_TO_COMPARE ? compareScenarios(calculator, saved) : null),
    [calculator, saved],
  );

  return (
    <DsCard>
      <DsCardHead
        title="Scenarios side by side"
        actions={
          <DsButton size="sm" onClick={onClose}>
            Close comparison
          </DsButton>
        }
      />
      {!comparison ? (
        <DsCardBody>
          <DsState title="Nothing to compare">
            Save at least two scenarios for this client to see them side by side.
          </DsState>
        </DsCardBody>
      ) : (
        <div className="max-h-[640px] overflow-auto">
          <table
            className="w-full border-collapse text-sm"
            // Each scenario needs room for a seven-figure amount; more than fit scroll inside the card (§8.6).
            style={{ minWidth: `${180 + comparison.scenarios.length * 140}px` }}
          >
            <thead className="sticky top-0 bg-white">
              <tr>
                <th
                  scope="col"
                  className="border-b border-nw-line px-4 py-2.5 text-left text-xs font-semibold text-nw-text-3"
                >
                  Scenario
                </th>
                {comparison.scenarios.map((scenario, index) => (
                  <th
                    key={index}
                    scope="col"
                    className="border-b border-nw-line px-4 py-2.5 text-right text-xs font-semibold text-nw-ink"
                  >
                    {scenario.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <SectionRow
                title="Inputs that differ"
                columns={comparison.scenarios.length}
                empty={comparison.inputs.length === 0 ? 'Every scenario has the same inputs.' : ''}
              />
              {comparison.inputs.map((row) => (
                <ValueRow key={`input ${row.label}`} label={row.label} values={row.values} />
              ))}
              <SectionRow title="Results" columns={comparison.scenarios.length} empty="" />
              {comparison.figures.map((row) => (
                <ValueRow
                  key={`figure ${row.label}`}
                  label={row.label}
                  values={row.values}
                  notes={row.notes}
                />
              ))}
              {comparison.scenarios.some((scenario) => scenario.problem) && (
                <tr className="border-b border-nw-line-soft last:border-0">
                  <th scope="row" className="px-4 py-2 text-left font-normal text-nw-text-2">
                    Cannot be calculated
                  </th>
                  {comparison.scenarios.map((scenario, index) => (
                    <td key={index} className="px-4 py-2 text-right text-nw-text-2">
                      {scenario.problem ?? ''}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </DsCard>
  );
}

function SectionRow({ title, columns, empty }: { title: string; columns: number; empty: string }) {
  return (
    <tr className="border-b border-nw-line-soft bg-nw-paper-2">
      <th
        scope="colgroup"
        colSpan={columns + 1}
        className="px-4 py-2 text-left text-xs font-semibold text-nw-text-3"
      >
        {title}
        {empty && <span className="ml-2 font-normal">{empty}</span>}
      </th>
    </tr>
  );
}

/** One row of the table; a figure's note sits under its number, as on the answer. */
export function ValueRow({
  label,
  values,
  notes,
}: {
  label: string;
  values: string[];
  notes?: string[];
}) {
  const differs =
    new Set(values.map((value, index) => `${value}\n${notes?.[index] ?? ''}`)).size > 1;
  return (
    <tr className="border-b border-nw-line-soft last:border-0">
      <th scope="row" className="min-w-[160px] px-4 py-2 text-left font-normal text-nw-text-2">
        {label}
      </th>
      {values.map((value, index) => (
        <td
          key={index}
          className={cn(
            'whitespace-nowrap px-4 py-2 text-right tabular-nums text-nw-ink',
            differs && 'font-medium',
          )}
        >
          {value}
          {notes?.[index] && (
            <span className="block whitespace-normal text-xs font-normal text-nw-text-3">
              {notes[index]}
            </span>
          )}
        </td>
      ))}
    </tr>
  );
}
