/** Step 5: particular gifts, left before the rest of the estate is divided. */
import { useState } from 'react';
import { Gift, Pencil, Plus, Trash2 } from 'lucide-react';

import {
  emptyBequest,
  nextId,
  type WillWorking,
  type WorkingBequest,
} from '../../../../shared/wills/questionnaire/working';
import { Button } from '../../../ui/button';
import { BequestDialog } from '../BequestDialog';
import { YesNoQuestion } from '../fields';
import { bequestTypeLabel, personName } from '../labels';
import type { StepProps } from './types';

const rand = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  maximumFractionDigits: 2,
});

function receivers(working: WillWorking, bequest: WorkingBequest): string {
  const names = bequest.beneficiaryPersonIds
    .map((personId) => working.people.find((person) => person.id === personId))
    .flatMap((person) => (person ? [personName(person)] : []));
  return names.length > 0 ? `To ${names.join(', ')}` : 'Nobody chosen yet';
}

export function BequestsStep({ working, reading, update, messageFor }: StepProps) {
  const { bequests, hasBequests } = working;
  const [editing, setEditing] = useState<{ bequest: WorkingBequest; isNew: boolean } | null>(null);

  const save = (bequest: WorkingBequest) => {
    update((current) => ({
      ...current,
      bequests: current.bequests.some((other) => other.id === bequest.id)
        ? current.bequests.map((other) => (other.id === bequest.id ? bequest : other))
        : [...current.bequests, bequest],
    }));
    setEditing(null);
  };
  const remove = (bequestId: string) =>
    update((current) => ({
      ...current,
      bequests: current.bequests.filter((bequest) => bequest.id !== bequestId),
    }));

  return (
    <div className="space-y-6">
      <YesNoQuestion
        label="Do you want to leave a particular thing, or a sum of money, to someone?"
        hint="If not, everything goes to the heirs you name on the next step."
        message={messageFor('hasBequests')}
        value={hasBequests}
        onChange={(answer) => update((current) => ({ ...current, hasBequests: answer }))}
      />

      {hasBequests ? (
        <section aria-labelledby="will-gifts-heading" className="space-y-3">
          <h3 id="will-gifts-heading" className="text-base font-semibold text-gray-900">
            Your gifts
          </h3>

          {bequests.length === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-600">
              No gift has been added yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {bequests.map((bequest) => {
                const open = reading.gaps.some((gap) => gap.subjectId === bequest.id);
                const what = bequest.description.trim() || 'Not described yet';
                return (
                  <li
                    key={bequest.id}
                    className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white px-3.5 py-3"
                  >
                    <Gift className="mt-0.5 size-5 shrink-0 text-gray-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="break-words font-medium text-gray-900">{what}</p>
                      <p className="text-gray-600">
                        {bequestTypeLabel(bequest)}
                        {bequest.type === 'cash' && bequest.amount
                          ? ` · ${rand.format(bequest.amount)}`
                          : ''}
                      </p>
                      <p className="break-words text-gray-600">{receivers(working, bequest)}</p>
                      {open ? (
                        <p role="alert" className="mt-1 text-red-700">
                          This gift has a question open. Change it to answer.
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-[44px] sm:size-10"
                        aria-label={`Change the gift: ${what}`}
                        onClick={() => setEditing({ bequest, isNew: false })}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-[44px] sm:size-10"
                        aria-label={`Remove the gift: ${what}`}
                        onClick={() => remove(bequest.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {messageFor('bequests') ? (
            <p role="alert" className="text-sm text-red-700">
              {messageFor('bequests')}
            </p>
          ) : null}

          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            disabled={bequests.length >= 40}
            onClick={() =>
              setEditing({ bequest: emptyBequest(nextId('gift', bequests)), isNew: true })
            }
          >
            <Plus aria-hidden="true" />
            Add a gift
          </Button>
        </section>
      ) : null}

      <BequestDialog
        bequest={editing?.bequest ?? null}
        isNew={editing?.isNew ?? false}
        working={working}
        update={update}
        onSave={save}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}
