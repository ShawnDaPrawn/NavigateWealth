/**
 * Adding or changing one person, or one organisation, in the list of
 * everyone the will names.
 *
 * Nothing is added until "Save" is pressed with a name and a relationship,
 * so a half-typed person never reaches the questionnaire.
 */
import { useEffect, useId, useState } from 'react';

import type { WorkingPerson } from '../../../shared/wills/questionnaire/working';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { PortalSheetDialog } from '../PortalSheetDialog';
import { ChoiceCards, TextQuestion } from './fields';
import { ID_TYPE_OPTIONS, ORGANISATION_RELATIONSHIP_OPTIONS, RELATIONSHIP_OPTIONS } from './labels';
import { saToday } from './useWillQuestionnaire';

interface PersonDialogProps {
  /** The person to change, or a new one to fill in. Null keeps the dialog shut. */
  person: WorkingPerson | null;
  /** Whether `person` is already in the list. */
  isNew: boolean;
  onSave: (person: WorkingPerson) => void;
  onClose: () => void;
}

export function PersonDialog({ person, isNew, onSave, onClose }: PersonDialogProps) {
  const [draft, setDraft] = useState<WorkingPerson | null>(person);
  const [tried, setTried] = useState(false);
  const disabilityId = useId();

  useEffect(() => {
    setDraft(person);
    setTried(false);
  }, [person]);

  if (!draft) return null;
  const organisation = draft.kind === 'organisation';
  const set = (change: Partial<WorkingPerson>) => setDraft({ ...draft, ...change });

  const nameMissing = draft.fullName.trim().length < 2;
  const relationshipMissing = !draft.relationship;
  // A year typed wrong would make a grown heir a child in the will.
  const notBornYet = !organisation && draft.dateOfBirth > saToday();
  const save = () => {
    setTried(true);
    if (nameMissing || relationshipMissing || notBornYet) return;
    onSave({ ...draft, fullName: draft.fullName.trim() });
  };

  const noun = organisation ? 'organisation' : 'person';
  return (
    <PortalSheetDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={isNew ? `Add ${organisation ? 'an' : 'a'} ${noun}` : `Change this ${noun}`}
      description={
        organisation
          ? 'A charity, a trust or another organisation your will names.'
          : 'Someone your will names: family, an heir, or a person you ask to act for you.'
      }
      footer={
        <>
          <Button type="button" variant="outline" className="h-[44px] sm:h-10" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" className="h-[44px] sm:h-10" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <TextQuestion
          label={organisation ? 'Registered name' : 'Full name'}
          hint={organisation ? undefined : 'As it appears on their identity document.'}
          message={tried && nameMissing ? 'Enter the full name.' : undefined}
          value={draft.fullName}
          onChange={(fullName) => set({ fullName })}
          maxLength={120}
        />

        <ChoiceCards
          label={organisation ? 'What kind of organisation is it?' : 'How are they related to you?'}
          message={tried && relationshipMissing ? 'Choose one.' : undefined}
          options={organisation ? ORGANISATION_RELATIONSHIP_OPTIONS : RELATIONSHIP_OPTIONS}
          value={draft.relationship}
          onChange={(relationship) => set({ relationship })}
          columns={2}
        />

        {organisation ? (
          <TextQuestion
            label="Registration, trust or NPO number"
            hint="Optional. It helps your executor find the right organisation."
            value={draft.registrationNumber}
            onChange={(registrationNumber) => set({ registrationNumber })}
            maxLength={40}
          />
        ) : (
          <>
            <TextQuestion
              label="Date of birth"
              hint="Needed for a child, for anyone who inherits, and for anyone you ask to act."
              message={tried && notBornYet ? 'Enter a date that is not after today.' : undefined}
              type="date"
              value={draft.dateOfBirth}
              onChange={(dateOfBirth) => set({ dateOfBirth })}
              maxLength={10}
            />
            <ChoiceCards
              label="Identity document"
              options={ID_TYPE_OPTIONS}
              value={draft.idType}
              onChange={(idType) => set({ idType })}
              columns={2}
            />
            <TextQuestion
              label={draft.idType === 'sa_id' ? 'Identity number' : 'Passport number'}
              hint="Optional, but it leaves no doubt about who you mean."
              value={draft.idNumber}
              onChange={(idNumber) => set({ idNumber })}
              maxLength={30}
              inputMode={draft.idType === 'sa_id' ? 'numeric' : 'text'}
            />
            <label
              htmlFor={disabilityId}
              className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-gray-200 px-3.5 py-2.5"
            >
              <Checkbox
                id={disabilityId}
                checked={draft.hasDisability}
                onCheckedChange={(checked) => set({ hasDisability: checked === true })}
                className="mt-0.5"
              />
              <span className="text-sm leading-5 text-gray-900">
                This person cannot manage their own affairs because of a disability
              </span>
            </label>
          </>
        )}
      </div>
    </PortalSheetDialog>
  );
}
