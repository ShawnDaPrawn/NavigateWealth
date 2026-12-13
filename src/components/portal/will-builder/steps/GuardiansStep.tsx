/** Step 4, when a child is under 18: who raises the children. */
import { ChoiceCards } from '../fields';
import { OTHER_PARENT_OPTIONS } from '../labels';
import { PersonSelect } from '../PersonSelect';
import type { StepProps } from './types';

export function GuardiansStep({ working, update, messageFor }: StepProps) {
  const { guardians } = working;
  const set = (change: Partial<typeof guardians>) =>
    update((current) => ({ ...current, guardians: { ...current.guardians, ...change } }));
  const adult = (person: { kind: string }) => person.kind === 'person';

  return (
    <div className="space-y-6">
      <ChoiceCards
        label="Is your children’s other parent alive?"
        hint="A surviving parent normally keeps caring for the children. A guardian you name acts when there is no parent to."
        message={messageFor('guardians.otherParentAlive')}
        options={OTHER_PARENT_OPTIONS}
        value={guardians.otherParentAlive}
        onChange={(otherParentAlive) => set({ otherParentAlive })}
        columns={3}
      />

      <PersonSelect
        label="Who should be your children’s guardian?"
        hint="A person of 18 or older. Ask them before you name them."
        working={working}
        update={update}
        value={guardians.guardianPersonId}
        onChange={(guardianPersonId) =>
          // With no guardian there is nobody for an alternate to stand in for.
          set({ guardianPersonId, ...(guardianPersonId ? {} : { alternateGuardianPersonId: '' }) })
        }
        allow={adult}
        exclude={[guardians.alternateGuardianPersonId].filter(Boolean)}
        noneLabel="Nobody named"
      />

      {guardians.guardianPersonId ? (
        <PersonSelect
          label="And if that person cannot act?"
          hint="An alternate guardian, if you want to name one."
          working={working}
          update={update}
          value={guardians.alternateGuardianPersonId}
          onChange={(alternateGuardianPersonId) => set({ alternateGuardianPersonId })}
          allow={adult}
          exclude={[guardians.guardianPersonId]}
          noneLabel="Nobody named"
        />
      ) : null}
    </div>
  );
}
