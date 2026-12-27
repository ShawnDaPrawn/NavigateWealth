/**
 * Adding or changing one particular gift: what it is, who receives it, and
 * what happens to it if they die first.
 *
 * The gift's own questions are checked the way the whole questionnaire is
 * (`readQuestionnaire`, on a copy that holds only this gift), so the dialog
 * and the step can never disagree about what is still open. Who receives it
 * and how much it is are among them. Anything else the rules refuse about
 * the gift keeps it from being saved too, once the steps before this one
 * are answered, which is when the rules are read.
 */
import { useEffect, useId, useState } from 'react';

import { gapsOn, issuesOn, readQuestionnaire } from '../../../shared/wills/questionnaire/reading';
import type { WillWorking, WorkingBequest } from '../../../shared/wills/questionnaire/working';
import { Button } from '../../ui/button';
import { CurrencyInputField } from '../../ui/currency-input';
import { PortalSheetDialog } from '../PortalSheetDialog';
import { ChoiceCards, Question, TextQuestion, YesNoQuestion } from './fields';
import {
  BEQUEST_RIGHT_OPTIONS,
  BEQUEST_TYPE_OPTIONS,
  BOND_OPTIONS,
  IF_BENEFICIARY_DIES_OPTIONS,
} from './labels';
import { PeoplePicker } from './PeoplePicker';
import { PersonSelect } from './PersonSelect';
import { saToday } from './useWillQuestionnaire';

const DESCRIBE: Partial<Record<WorkingBequest['type'], string>> = {
  cash: 'For example “a gift of money for her studies”. The amount goes below.',
  fixed_property: 'The street address, or the erf and township, so there is no doubt which one.',
  vehicle: 'The make, the model and the registration number.',
  firearm: 'The make, the calibre and the serial number.',
  business_interest: 'The company or close corporation, and how much of it you hold.',
  digital_asset: 'What it is and where it is held.',
  pet: 'The animal’s name and what it is.',
};

interface BequestDialogProps {
  /** The gift to change, or a new one to fill in. Null keeps the dialog shut. */
  bequest: WorkingBequest | null;
  isNew: boolean;
  working: WillWorking;
  update: (change: (working: WillWorking) => WillWorking) => void;
  onSave: (bequest: WorkingBequest) => void;
  onClose: () => void;
}

export function BequestDialog({
  bequest,
  isNew,
  working,
  update,
  onSave,
  onClose,
}: BequestDialogProps) {
  const [draft, setDraft] = useState<WorkingBequest | null>(bequest);
  const [tried, setTried] = useState(false);
  const amountId = useId();

  useEffect(() => {
    setDraft(bequest);
    setTried(false);
  }, [bequest]);

  if (!draft) return null;
  const set = (change: Partial<WorkingBequest>) => setDraft({ ...draft, ...change });

  const reading = readQuestionnaire(
    { ...working, hasBequests: true, bequests: [draft] },
    saToday(),
  );
  const open = gapsOn(reading, 'bequests');
  // What else the rules refuse about this gift, such as money left for one
  // person to use and another to own.
  const refused = issuesOn(reading, 'bequests').filter(
    (issue) => issue.severity === 'blocker' && issue.subjectId === draft.id,
  );
  const messageFor = (field: string) =>
    tried ? open.find((gap) => gap.field === `bequests.${draft.id}.${field}`)?.message : undefined;

  const save = () => {
    setTried(true);
    if (open.length === 0 && refused.length === 0) onSave(draft);
  };

  // Money can only be owned, and only a home can be lived in. A right the new
  // kind of gift cannot have goes back to ownership, or its question would be
  // hidden while the rules still refused it.
  const setType = (type: WorkingBequest['type']) => {
    const fits =
      type === 'cash'
        ? draft.right === 'ownership'
        : draft.right !== 'habitation' || type === 'fixed_property';
    set(fits ? { type } : { type, right: 'ownership' });
  };

  const limited = draft.right !== 'ownership';
  return (
    <PortalSheetDialog
      open
      onOpenChange={(isOpen) => !isOpen && onClose()}
      title={isNew ? 'Add a gift' : 'Change this gift'}
      description="One thing, or one sum of money, left to the people you name."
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
      <div className="space-y-6">
        <ChoiceCards
          label="What are you leaving?"
          message={messageFor('type')}
          options={BEQUEST_TYPE_OPTIONS}
          value={draft.type}
          onChange={setType}
          columns={2}
        />

        <TextQuestion
          label="Describe it"
          hint={(draft.type && DESCRIBE[draft.type]) || 'In words your executor could not mistake.'}
          message={messageFor('description')}
          value={draft.description}
          onChange={(description) => set({ description })}
          maxLength={300}
        />

        {draft.type === 'cash' ? (
          <Question label="How much, in rand?" htmlFor={amountId} message={messageFor('amount')}>
            <CurrencyInputField
              id={amountId}
              value={draft.amount}
              onValueChange={(amount) => set({ amount: amount ?? null })}
              className="h-[44px] text-[16px] sm:h-10 sm:text-sm"
            />
          </Question>
        ) : null}

        <PeoplePicker
          label="Who receives it?"
          hint="If you choose more than one, they share it equally."
          message={messageFor('beneficiaryPersonIds')}
          working={working}
          update={update}
          value={draft.beneficiaryPersonIds}
          onChange={(beneficiaryPersonIds) =>
            set({
              beneficiaryPersonIds,
              // Whoever receives the gift cannot also stand in for themselves.
              ...(beneficiaryPersonIds.includes(draft.substitutePersonId)
                ? { substitutePersonId: '' }
                : {}),
            })
          }
          max={10}
          organisations
        />

        {draft.type !== 'cash' ? (
          <ChoiceCards
            label="What do they receive?"
            options={
              draft.type === 'fixed_property'
                ? BEQUEST_RIGHT_OPTIONS
                : BEQUEST_RIGHT_OPTIONS.filter((option) => option.value !== 'habitation')
            }
            value={draft.right}
            onChange={(right) => set({ right })}
          />
        ) : null}

        {limited ? (
          <PeoplePicker
            label="Who owns it in the end?"
            hint="They own it while the other person has the use of it, and receive it afterwards."
            message={messageFor('bareOwnerPersonIds')}
            working={working}
            update={update}
            value={draft.bareOwnerPersonIds}
            onChange={(bareOwnerPersonIds) => set({ bareOwnerPersonIds })}
            max={10}
            organisations
          />
        ) : null}

        <ChoiceCards
          label="If the person it is for dies before you"
          message={messageFor('ifBeneficiaryPredeceases')}
          options={IF_BENEFICIARY_DIES_OPTIONS}
          value={draft.ifBeneficiaryPredeceases}
          onChange={(ifBeneficiaryPredeceases) => set({ ifBeneficiaryPredeceases })}
        />
        {draft.ifBeneficiaryPredeceases === 'substitute' ? (
          <PersonSelect
            label="Who receives it then?"
            message={messageFor('substitutePersonId')}
            working={working}
            update={update}
            value={draft.substitutePersonId}
            onChange={(substitutePersonId) => set({ substitutePersonId })}
            exclude={draft.beneficiaryPersonIds}
            organisations
          />
        ) : null}

        {draft.type === 'fixed_property' ? (
          <>
            <ChoiceCards
              label="Is there a bond on it?"
              message={messageFor('bond')}
              options={BOND_OPTIONS}
              value={draft.bond}
              onChange={(bond) => set({ bond })}
            />
            <YesNoQuestion
              label="Do you own it with someone else?"
              message={messageFor('jointlyOwned')}
              value={draft.jointlyOwned}
              onChange={(jointlyOwned) => set({ jointlyOwned })}
            />
            <YesNoQuestion
              label="Is it farm land?"
              hint="Land zoned for agriculture."
              message={messageFor('farmLand')}
              value={draft.farmLand}
              onChange={(farmLand) => set({ farmLand })}
            />
          </>
        ) : null}

        {draft.type === 'business_interest' ? (
          <YesNoQuestion
            label="Does a buy-and-sell agreement cover it?"
            hint="An agreement with your co-owners about who buys your share when you die."
            message={messageFor('buySellAgreement')}
            value={draft.buySellAgreement}
            onChange={(buySellAgreement) => set({ buySellAgreement })}
          />
        ) : null}

        {tried && refused.length > 0 ? (
          <ul role="alert" className="space-y-1 text-sm text-red-700">
            {refused.map((issue) => (
              <li key={issue.code}>{issue.title}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </PortalSheetDialog>
  );
}
