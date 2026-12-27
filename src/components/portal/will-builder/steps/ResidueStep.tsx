/** Step 6: who inherits everything that is left, and in what shares. */
import { useId, useState } from 'react';

import { canInheritLast } from '../../../../shared/wills/rules/estate';
import type { WillWorking } from '../../../../shared/wills/questionnaire/working';
import { Button } from '../../../ui/button';
import { NumberInputField } from '../../../ui/number-input';
import { ChoiceCards, Question } from '../fields';
import { IF_HEIR_DIES_OPTIONS, personName } from '../labels';
import { PeoplePicker } from '../PeoplePicker';
import { PersonSelect } from '../PersonSelect';
import { equalShares } from '../shares';
import type { StepProps } from './types';

type Residue = WillWorking['residue'];

export function ResidueStep({ working, update, messageFor }: StepProps) {
  const { residue, people } = working;
  const sharesId = useId();
  const set = (change: Partial<Residue>) =>
    update((current) => {
      const next = { ...current.residue, ...change };
      // A previous last resort might now be an heir or a named substitute.
      next.fallbackPersonIds = next.fallbackPersonIds.filter((id) => canInheritLast(next, id));
      return { ...current, residue: next };
    });

  const heirIds = residue.heirs.map((heir) => heir.personId);
  const nameOf = (personId: string) => {
    const person = people.find((other) => other.id === personId);
    return person ? personName(person) : 'Someone removed from your list';
  };

  const setHeirs = (personIds: string[]) => {
    const kept = residue.heirs.filter((heir) => personIds.includes(heir.personId));
    const added = personIds
      .filter((personId) => !heirIds.includes(personId))
      .map((personId) => ({ personId, sharePercent: null as number | null }));
    const heirs = [...kept, ...added];
    set({
      // One heir takes everything; there is nothing to ask.
      heirs: heirs.length === 1 ? [{ ...heirs[0], sharePercent: 100 }] : heirs,
      substitutes: residue.substitutes.filter((substitute) =>
        personIds.includes(substitute.forPersonId),
      ),
    });
  };
  const setShare = (personId: string, sharePercent: number | null) =>
    set({
      heirs: residue.heirs.map((heir) =>
        heir.personId === personId ? { ...heir, sharePercent } : heir,
      ),
    });
  const shareEqually = () => {
    const shares = equalShares(residue.heirs.length);
    set({ heirs: residue.heirs.map((heir, index) => ({ ...heir, sharePercent: shares[index] })) });
  };
  const setSubstitute = (forPersonId: string, personId: string) =>
    set({
      substitutes: [
        ...residue.substitutes.filter((substitute) => substitute.forPersonId !== forPersonId),
        ...(personId ? [{ forPersonId, personId }] : []),
      ],
    });

  const total = residue.heirs.reduce((sum, heir) => sum + (heir.sharePercent ?? 0), 0);
  const totalShown = Number(total.toFixed(2));
  // One heir is asked nothing, unless kept answers give them less than
  // everything. Then the share stays open while it is put right, so that it
  // does not vanish under the person's hand on reaching 100.
  const soleHeir = residue.heirs.length === 1;
  const [correctingSoleShare, setCorrectingSoleShare] = useState(soleHeir && total !== 100);
  if (soleHeir && total !== 100 && !correctingSoleShare) setCorrectingSoleShare(true);
  if (!soleHeir && correctingSoleShare) setCorrectingSoleShare(false);
  const askShares = residue.heirs.length > 1 || (soleHeir && correctingSoleShare);

  return (
    <div className="space-y-6">
      <PeoplePicker
        label="Who inherits the rest of your estate?"
        hint="Your heirs. Choose one person, or several who share it."
        message={messageFor('residue.heirs')}
        working={working}
        update={update}
        value={heirIds}
        onChange={setHeirs}
        max={20}
        organisations
      />

      {askShares ? (
        <Question
          label="What share does each heir receive?"
          hint="As percentages that add up to 100."
          message={messageFor('residue.shares')}
        >
          <ul className="space-y-2">
            {residue.heirs.map((heir) => (
              <li key={heir.personId} className="flex items-center gap-3">
                <label
                  htmlFor={`${sharesId}-${heir.personId}`}
                  className="min-w-0 flex-1 break-words text-sm text-gray-900"
                >
                  {nameOf(heir.personId)}
                </label>
                <div className="flex w-28 shrink-0 items-center gap-1.5">
                  <NumberInputField
                    id={`${sharesId}-${heir.personId}`}
                    value={heir.sharePercent}
                    onValueChange={(share) => setShare(heir.personId, share ?? null)}
                    decimals={2}
                    className="h-[44px] text-right text-[16px] sm:h-10 sm:text-sm"
                    aria-label={`Share for ${nameOf(heir.personId)}, in percent`}
                  />
                  <span className="text-sm text-gray-600" aria-hidden="true">
                    %
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-[44px] sm:h-10"
              onClick={shareEqually}
            >
              Share equally
            </Button>
            <p
              className={`text-sm font-medium ${totalShown === 100 ? 'text-emerald-700' : 'text-gray-700'}`}
            >
              Total: {totalShown}%
            </p>
          </div>
        </Question>
      ) : null}

      <ChoiceCards
        label="If an heir dies before you"
        message={messageFor('residue.ifHeirPredeceases')}
        options={IF_HEIR_DIES_OPTIONS}
        value={residue.ifHeirPredeceases}
        onChange={(ifHeirPredeceases) => set({ ifHeirPredeceases })}
      />

      {residue.ifHeirPredeceases === 'named_substitute'
        ? residue.heirs.map((heir) => (
            <PersonSelect
              key={heir.personId}
              label={`If ${nameOf(heir.personId)} dies before you, their share goes to`}
              working={working}
              update={update}
              value={
                residue.substitutes.find((substitute) => substitute.forPersonId === heir.personId)
                  ?.personId ?? ''
              }
              onChange={(personId) => setSubstitute(heir.personId, personId)}
              allow={(person) => person.id !== heir.personId}
              noneLabel="Choose a substitute"
              organisations
            />
          ))
        : null}

      <PeoplePicker
        label="If none of them is alive when you die, who inherits?"
        hint="Optional. Without it, the law on dying without a will decides."
        working={working}
        update={update}
        value={residue.fallbackPersonIds}
        onChange={(fallbackPersonIds) => set({ fallbackPersonIds })}
        allow={(person) => canInheritLast(residue, person.id)}
        max={10}
        organisations
      />
    </div>
  );
}
