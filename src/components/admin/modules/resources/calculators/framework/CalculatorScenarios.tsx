/**
 * A client's saved scenarios for the open calculator: save the current
 * inputs under a name, reopen one, or delete it.
 */
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CalculatorValues } from '../../../../../../shared/calculators/types';
import { resourceKeys } from '../../../../../../utils/queryKeys';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  Notice,
  useConfirm,
} from '../../../../layout/page';
import { calculatorScenariosApi, type CalculatorScenario } from '../../api';
import { reportDate } from '../../../../../../shared/calculators/report';
import { FEWEST_TO_COMPARE } from './ScenarioComparison';

interface CalculatorScenariosProps {
  calculatorId: string;
  clientId: string;
  /** The inputs on screen, saved as they are. Null while they cannot be calculated. */
  values: CalculatorValues | null;
  onLoad: (inputs: CalculatorScenario['inputs']) => void;
  /** Opens the saved scenarios side by side. Offered once there are two. */
  onCompare: () => void;
}

export function CalculatorScenarios({
  calculatorId,
  clientId,
  values,
  onLoad,
  onCompare,
}: CalculatorScenariosProps) {
  const nameId = useId();
  const [name, setName] = useState('');
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const queryKey = resourceKeys.calculatorScenarios(calculatorId, clientId);

  const scenarios = useQuery({
    queryKey,
    queryFn: () => calculatorScenariosApi.list(calculatorId, clientId),
  });

  // Saved first and the old copies removed after, so a failed save never
  // loses the inputs that were there. The server has no update, so the two
  // steps cannot be one: when the save lands but a removal does not, the
  // scenario is saved and the screen says an earlier copy is still listed.
  // Replacing removes every scenario of that name, so the next save under it
  // clears a copy left behind this way.
  const save = useMutation({
    mutationFn: async (replacing: CalculatorScenario[]) => {
      await calculatorScenariosApi.save(calculatorId, {
        clientId,
        name: replacing[0]?.name ?? name.trim(),
        inputs: values ?? {},
      });
      const removals = await Promise.allSettled(
        replacing.map((old) => calculatorScenariosApi.remove(calculatorId, clientId, old.id)),
      );
      return { leftBehind: removals.some((removal) => removal.status === 'rejected') };
    },
    onSuccess: ({ leftBehind }, replacing) => {
      if (leftBehind) {
        toast.warning(
          'Scenario saved, but the earlier copy could not be removed. Delete it from the list.',
        );
      } else {
        toast.success(replacing.length > 0 ? 'Scenario replaced' : 'Scenario saved');
      }
      setName('');
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: () => {
      toast.error('The scenario could not be saved. Try again.');
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const askSave = async () => {
    const wanted = name.trim().toLowerCase();
    if (!wanted || !values) return;
    const sameName = (scenarios.data ?? []).filter(
      (scenario) => scenario.name.trim().toLowerCase() === wanted,
    );
    if (sameName.length > 0) {
      const ok = await confirm({
        title: `Replace "${sameName[0].name}"?`,
        description: 'A scenario with this name is already saved. Its inputs are replaced.',
        confirmLabel: 'Replace scenario',
      });
      if (!ok) return;
    }
    save.mutate(sameName);
  };

  const remove = useMutation({
    mutationFn: (scenarioId: string) =>
      calculatorScenariosApi.remove(calculatorId, clientId, scenarioId),
    onSuccess: () => {
      toast.success('Scenario deleted');
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: () => toast.error('The scenario could not be deleted. Try again.'),
  });

  const askDelete = async (scenario: CalculatorScenario) => {
    const ok = await confirm({
      title: `Delete "${scenario.name}"?`,
      description: 'The saved inputs are removed. This cannot be undone.',
      confirmLabel: 'Delete scenario',
      destructive: true,
    });
    if (ok) remove.mutate(scenario.id);
  };

  return (
    <DsCard>
      <DsCardHead title="Saved scenarios" />
      <DsCardBody className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void askSave();
          }}
        >
          <Label htmlFor={nameId}>Save these inputs as</Label>
          <div className="flex gap-2">
            <Input
              id={nameId}
              value={name}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
            <DsButton type="submit" disabled={!name.trim() || !values || save.isPending}>
              Save
            </DsButton>
          </div>
        </form>

        {scenarios.isError ? (
          <Notice
            kind="error"
            title="Saved scenarios could not be loaded."
            action={
              <DsButton size="sm" onClick={() => void scenarios.refetch()}>
                Try again
              </DsButton>
            }
          />
        ) : scenarios.isLoading ? (
          <p className="ds-meta">Loading saved scenarios</p>
        ) : (scenarios.data ?? []).length === 0 ? (
          <p className="ds-meta">Nothing saved for this client in this calculator yet.</p>
        ) : (
          <ul className="flex flex-col">
            {(scenarios.data ?? []).map((scenario) => (
              <li
                key={scenario.id}
                className="flex items-center gap-2 border-b border-nw-line-soft py-1.5 last:border-0"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate rounded text-left text-sm font-medium text-nw-ink hover:text-nw-violet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                  onClick={() => {
                    onLoad(scenario.inputs);
                    toast.success(`Opened "${scenario.name}"`);
                  }}
                >
                  {scenario.name}
                </button>
                <span className="ds-meta shrink-0">
                  {scenario.updatedAt ? reportDate(new Date(scenario.updatedAt)) : ''}
                </span>
                <DsButton
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete ${scenario.name}`}
                  disabled={remove.isPending}
                  onClick={() => void askDelete(scenario)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </DsButton>
              </li>
            ))}
          </ul>
        )}
        {(scenarios.data ?? []).length >= FEWEST_TO_COMPARE && (
          <DsButton size="sm" className="self-start" onClick={onCompare}>
            Compare scenarios
          </DsButton>
        )}
      </DsCardBody>
      {confirmDialog}
    </DsCard>
  );
}
