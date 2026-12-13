/** Step 3: the executor. The firm always acts; the person may add one co-executor. */
import { Landmark } from 'lucide-react';

import { PRIMARY_EXECUTOR, WILL_LAW } from '../../../../shared/wills/willLaw';
import { YesNoQuestion } from '../fields';
import { PersonSelect } from '../PersonSelect';
import type { StepProps } from './types';

const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`;

export function ExecutorStep({ working, update, messageFor }: StepProps) {
  const { coExecutor } = working;
  const { assetsRate, incomeRate } = WILL_LAW.executorFee;
  const set = (change: Partial<typeof coExecutor>) =>
    update((current) => ({ ...current, coExecutor: { ...current.coExecutor, ...change } }));

  return (
    <div className="space-y-6">
      <div className="flex gap-3 rounded-xl border border-purple-200 bg-purple-50/60 p-4">
        <Landmark className="mt-0.5 size-5 shrink-0 text-purple-700" aria-hidden="true" />
        <div className="space-y-2 text-sm text-gray-800">
          <p className="font-medium text-gray-900">
            {PRIMARY_EXECUTOR.tradingName} is the executor of every will made here
          </p>
          <p>
            Your will nominates {PRIMARY_EXECUTOR.legalName}, trading as{' '}
            {PRIMARY_EXECUTOR.tradingName}, as executor. Its fee is {percent(assetsRate)} of the
            gross value of the assets in your estate and {percent(incomeRate)} of the income
            collected after your death, plus VAT where it applies.
          </p>
        </div>
      </div>

      <YesNoQuestion
        label={`Do you want to name a co-executor to act with ${PRIMARY_EXECUTOR.tradingName}?`}
        hint="A co-executor must be a person of 18 or older, not a company. The whole executor’s fee is paid to the firm, so a co-executor is not paid one."
        message={messageFor('coExecutor.wanted')}
        value={coExecutor.wanted}
        onChange={(wanted) => set({ wanted })}
      />

      {coExecutor.wanted ? (
        <PersonSelect
          label="Who should be your co-executor?"
          hint="Someone you trust to work with the firm."
          message={messageFor('coExecutor.personId')}
          working={working}
          update={update}
          value={coExecutor.personId}
          onChange={(personId) => set({ personId })}
          allow={(person) => person.kind === 'person'}
        />
      ) : null}
    </div>
  );
}
