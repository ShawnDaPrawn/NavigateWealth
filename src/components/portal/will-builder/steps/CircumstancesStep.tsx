/** Step 8: the facts that decide whether an adviser reads the will first, and the person's wishes. */
import type { WillWorking } from '../../../../shared/wills/questionnaire/working';
import { ChoiceCards, LongTextQuestion, YesNoQuestion } from '../fields';
import { FUNERAL_OPTIONS, type Option } from '../labels';
import type { StepProps } from './types';

type Circumstances = WillWorking['circumstances'];

const QUESTIONS: Array<{ field: keyof Circumstances; label: string; hint?: string }> = [
  {
    field: 'hasForeignAssets',
    label: 'Do you own anything outside South Africa?',
    hint: 'Property, a bank account or investments in another country.',
  },
  { field: 'hasForeignWill', label: 'Do you have a will in another country?' },
  {
    field: 'hasTrustInterests',
    label: 'Are any of your assets held in a trust?',
    hint: 'For example a family trust you set up.',
  },
  {
    field: 'wantsToDisinherit',
    label: 'Do you want to leave out a spouse or a child?',
    hint: 'Someone who would otherwise expect to inherit from you.',
  },
  { field: 'hasPreviousWill', label: 'Have you made a will before?' },
];

const DONOR_OPTIONS: Option<'yes' | 'no'>[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export function CircumstancesStep({ working, update, messageFor }: StepProps) {
  const { circumstances, wishes } = working;
  const setWishes = (change: Partial<typeof wishes>) =>
    update((current) => ({ ...current, wishes: { ...current.wishes, ...change } }));

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        {QUESTIONS.map(({ field, label, hint }) => (
          <YesNoQuestion
            key={field}
            label={label}
            hint={hint}
            message={messageFor(`circumstances.${field}`)}
            value={circumstances[field]}
            onChange={(answer) =>
              update((current) => ({
                ...current,
                circumstances: { ...current.circumstances, [field]: answer },
              }))
            }
          />
        ))}

        <YesNoQuestion
          label="Should inheritances stay out of your heirs’ marriages?"
          hint="If yes, what an heir inherits from you does not become part of a joint estate with their spouse, and is left out of an accrual claim between them."
          message={messageFor('protectInheritances')}
          value={working.protectInheritances}
          onChange={(protectInheritances) =>
            update((current) => ({ ...current, protectInheritances }))
          }
        />
      </div>

      <section aria-labelledby="will-wishes-heading" className="space-y-6">
        <div>
          <h3 id="will-wishes-heading" className="text-base font-semibold text-gray-900">
            Your wishes
          </h3>
          <p className="mt-0.5 text-sm text-gray-600">
            Optional. They guide your family and your executor; nothing you leave depends on them.
          </p>
        </div>
        <ChoiceCards
          label="Your funeral"
          options={FUNERAL_OPTIONS}
          value={wishes.funeral}
          onChange={(funeral) => setWishes({ funeral })}
          columns={3}
        />
        <LongTextQuestion
          label="Anything to add about your funeral"
          value={wishes.funeralNote}
          onChange={(funeralNote) => setWishes({ funeralNote })}
          maxLength={500}
        />
        <ChoiceCards
          label="Do you wish to donate your organs and tissue?"
          options={DONOR_OPTIONS}
          value={wishes.organDonor === null ? '' : wishes.organDonor ? 'yes' : 'no'}
          onChange={(answer) => setWishes({ organDonor: answer === 'yes' })}
          columns={2}
        />
      </section>
    </div>
  );
}
