/** Step 7, when someone under 18 may inherit: how their inheritance is kept. */
import { WILL_LAW } from '../../../../shared/wills/willLaw';
import { ChoiceCards } from '../fields';
import { MINORS_METHOD_OPTIONS, type Option } from '../labels';
import { PeoplePicker } from '../PeoplePicker';
import type { StepProps } from './types';

const AGE_OPTIONS: Option<string>[] = WILL_LAW.vestingAges.map((age) => ({
  value: String(age),
  label: `At ${age}`,
}));

export function MinorsStep({ working, update, messageFor }: StepProps) {
  const { minors } = working;
  const set = (change: Partial<typeof minors>) =>
    update((current) => ({ ...current, minors: { ...current.minors, ...change } }));

  return (
    <div className="space-y-6">
      <ChoiceCards
        label="How should a young heir’s inheritance be looked after?"
        message={messageFor('minors.method')}
        options={MINORS_METHOD_OPTIONS}
        value={minors.method}
        onChange={(method) => set({ method })}
      />

      {minors.method === 'testamentary_trust' ? (
        <>
          <ChoiceCards
            label="When is the inheritance handed over to the heir?"
            message={messageFor('minors.vestingAge')}
            options={AGE_OPTIONS}
            value={minors.vestingAge === null ? '' : String(minors.vestingAge)}
            onChange={(age) => set({ vestingAge: Number(age) })}
            columns={3}
          />
          <PeoplePicker
            label="Who should the trustees be?"
            hint="Up to three people of 18 or older, whom you trust with money."
            working={working}
            update={update}
            value={minors.trusteePersonIds}
            onChange={(trusteePersonIds) => set({ trusteePersonIds })}
            allow={(person) => person.kind === 'person'}
            max={3}
          />
        </>
      ) : null}
    </div>
  );
}
