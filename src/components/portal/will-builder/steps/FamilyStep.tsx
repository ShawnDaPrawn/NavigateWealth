/**
 * Step 2: the marriage or partnership, and the list of everyone the will
 * names. Every later step chooses people from this list.
 */
import { useState } from 'react';
import { Building2, Pencil, Trash2, User, UserPlus } from 'lucide-react';

import { hasPartner } from '../../../../shared/wills/answers';
import {
  emptyPerson,
  mentionsOf,
  nextId,
  withoutPerson,
  type WillWorking,
  type WorkingPerson,
} from '../../../../shared/wills/questionnaire/working';
import { Button } from '../../../ui/button';
import { PortalSheetDialog } from '../../PortalSheetDialog';
import { ChoiceCards, YesNoQuestion } from '../fields';
import {
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  MARRIAGE_TYPE_OPTIONS,
  personName,
  relationshipLabel,
} from '../labels';
import { PersonDialog } from '../PersonDialog';
import { PersonSelect } from '../PersonSelect';
import type { StepProps } from './types';

type Marital = WillWorking['marital'];

function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return '';
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** One line about a person under their name: how they are related, and when they were born. */
function personDetail(person: WorkingPerson): string {
  const born = person.kind === 'person' ? formatDate(person.dateOfBirth) : '';
  return [relationshipLabel(person), born ? `born ${born}` : ''].filter(Boolean).join(' · ');
}

export function FamilyStep({ working, update, messageFor }: StepProps) {
  const { marital, people } = working;
  const [editing, setEditing] = useState<{ person: WorkingPerson; isNew: boolean } | null>(null);
  const [removing, setRemoving] = useState<WorkingPerson | null>(null);

  const setMarital = (change: Partial<Marital>) =>
    update((current) => ({ ...current, marital: { ...current.marital, ...change } }));

  const married = marital.status === 'married';
  const partnered = hasPartner(marital.status);
  const partnerWord = married ? 'spouse' : 'partner';
  // Only a customary marriage can have more than one spouse.
  const severalSpouses = married && marital.marriageType === 'customary';
  const partnerSlots = [
    ...marital.partnerPersonIds,
    ...(marital.partnerPersonIds.length === 0 ? [''] : []),
  ];

  const setPartner = (index: number, personId: string) => {
    const next = [...marital.partnerPersonIds];
    if (personId) next[index] = personId;
    else next.splice(index, 1);
    setMarital({ partnerPersonIds: [...new Set(next.filter(Boolean))] });
  };

  const savePerson = (person: WorkingPerson) => {
    update((current) => ({
      ...current,
      people: current.people.some((other) => other.id === person.id)
        ? current.people.map((other) => (other.id === person.id ? person : other))
        : [...current.people, person],
    }));
    setEditing(null);
  };

  const askToRemove = (person: WorkingPerson) => {
    if (mentionsOf(working, person.id).length > 0) setRemoving(person);
    else update((current) => withoutPerson(current, person.id));
  };

  const add = (kind: WorkingPerson['kind']) =>
    setEditing({ person: { ...emptyPerson(nextId('person', people)), kind }, isNew: true });

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <ChoiceCards
          label="Your marital status"
          message={messageFor('marital.status')}
          options={MARITAL_STATUS_OPTIONS}
          value={marital.status}
          onChange={(status) =>
            setMarital(hasPartner(status) ? { status } : { status, partnerPersonIds: [] })
          }
          columns={2}
        />

        {married ? (
          <>
            <ChoiceCards
              label="How were you married?"
              message={messageFor('marital.marriageType')}
              options={MARRIAGE_TYPE_OPTIONS}
              value={marital.marriageType}
              onChange={(marriageType) => setMarital({ marriageType })}
              columns={2}
            />
            <ChoiceCards
              label="Which property arrangement does your marriage have?"
              hint="It decides how much of what you own together is yours to leave."
              message={messageFor('marital.regime')}
              options={MARITAL_REGIME_OPTIONS}
              value={marital.regime}
              onChange={(regime) => setMarital({ regime })}
            />
          </>
        ) : null}

        {partnered
          ? partnerSlots.map((personId, index) => (
              <PersonSelect
                key={personId || 'new'}
                label={index === 0 ? `Your ${partnerWord}` : `Your ${partnerWord} (${index + 1})`}
                message={index === 0 ? messageFor('marital.partnerPersonIds') : undefined}
                working={working}
                update={update}
                value={personId}
                onChange={(chosen) => setPartner(index, chosen)}
                allow={(person) => person.kind === 'person'}
                exclude={marital.partnerPersonIds}
                noneLabel={index === 0 ? undefined : 'Remove this spouse'}
                newPerson={{ relationship: married ? 'spouse' : 'life_partner' }}
              />
            ))
          : null}
        {severalSpouses && marital.partnerPersonIds.length > 0 ? (
          <PersonSelect
            key={`another-${marital.partnerPersonIds.length}`}
            label="Another spouse"
            hint="Only if you have more than one spouse in a customary marriage."
            working={working}
            update={update}
            value=""
            onChange={(chosen) => setPartner(marital.partnerPersonIds.length, chosen)}
            allow={(person) => person.kind === 'person'}
            exclude={marital.partnerPersonIds}
            noneLabel="No other spouse"
            newPerson={{ relationship: 'spouse' }}
          />
        ) : null}

        <YesNoQuestion
          label="Has a court ordered you to pay maintenance?"
          hint="For a former spouse or for a child."
          message={messageFor('marital.maintenanceOrder')}
          value={marital.maintenanceOrder}
          onChange={(maintenanceOrder) => setMarital({ maintenanceOrder })}
        />
      </div>

      <section aria-labelledby="will-people-heading" className="space-y-3">
        <div>
          <h3 id="will-people-heading" className="text-base font-semibold text-gray-900">
            The people in your will
          </h3>
          <p className="mt-0.5 text-sm text-gray-600">
            Add each of your children, even one you leave nothing in particular, so that your will
            can provide for a child who is under 18.
          </p>
        </div>

        {people.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-600">
            Nobody has been added yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {people.map((person) => {
              const open =
                messageFor(`people.${person.id}.fullName`) ??
                messageFor(`people.${person.id}.relationship`) ??
                messageFor(`people.${person.id}.dateOfBirth`);
              const Icon = person.kind === 'organisation' ? Building2 : User;
              return (
                <li
                  key={person.id}
                  className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white px-3.5 py-3"
                >
                  <Icon className="mt-0.5 size-5 shrink-0 text-gray-400" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-gray-900">
                      {personName(person)}
                    </p>
                    {personDetail(person) ? (
                      <p className="text-sm text-gray-600">{personDetail(person)}</p>
                    ) : null}
                    {open ? (
                      <p role="alert" className="mt-1 text-sm text-red-700">
                        {open}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-[44px] sm:size-10"
                      aria-label={`Change ${personName(person)}`}
                      onClick={() => setEditing({ person, isNew: false })}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-[44px] sm:size-10"
                      aria-label={`Remove ${personName(person)}`}
                      onClick={() => askToRemove(person)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            onClick={() => add('person')}
          >
            <UserPlus aria-hidden="true" />
            Add a person
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            onClick={() => add('organisation')}
          >
            <Building2 aria-hidden="true" />
            Add an organisation
          </Button>
        </div>
      </section>

      <PersonDialog
        person={editing?.person ?? null}
        isNew={editing?.isNew ?? false}
        onSave={savePerson}
        onClose={() => setEditing(null)}
      />

      <PortalSheetDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? `Remove ${personName(removing)}?` : 'Remove this person?'}
        description="Your will names them in the places below. Removing them takes them out of each one."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              className="h-[44px] sm:h-10"
              onClick={() => setRemoving(null)}
            >
              Keep
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-[44px] sm:h-10"
              onClick={() => {
                if (removing) update((current) => withoutPerson(current, removing.id));
                setRemoving(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-800">
          {(removing ? mentionsOf(working, removing.id) : []).map((mention) => (
            <li key={mention}>{mention}</li>
          ))}
        </ul>
      </PortalSheetDialog>
    </div>
  );
}
