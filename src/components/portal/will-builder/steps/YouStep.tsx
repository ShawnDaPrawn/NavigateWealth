/** Step 1: who is making the will. */
import { ChoiceCards, LongTextQuestion, TextQuestion } from '../fields';
import { DOMICILE_OPTIONS, ID_TYPE_OPTIONS } from '../labels';
import type { StepProps } from './types';

export function YouStep({ working, update, messageFor }: StepProps) {
  const { testator } = working;
  const set = (change: Partial<typeof testator>) =>
    update((current) => ({ ...current, testator: { ...current.testator, ...change } }));

  return (
    <div className="space-y-6">
      <TextQuestion
        label="Your full name"
        hint="As it appears on your identity document."
        message={messageFor('testator.fullName')}
        value={testator.fullName}
        onChange={(fullName) => set({ fullName })}
        maxLength={120}
        autoComplete="name"
      />

      <ChoiceCards
        label="Your identity document"
        options={ID_TYPE_OPTIONS}
        value={testator.idType}
        onChange={(idType) => set({ idType })}
        columns={2}
      />

      <div className="grid gap-6 sm:grid-cols-2">
        <TextQuestion
          label={testator.idType === 'sa_id' ? 'Identity number' : 'Passport number'}
          message={messageFor('testator.idNumber')}
          value={testator.idNumber}
          onChange={(idNumber) => set({ idNumber })}
          maxLength={30}
          inputMode={testator.idType === 'sa_id' ? 'numeric' : 'text'}
        />
        <TextQuestion
          label="Date of birth"
          message={messageFor('testator.dateOfBirth')}
          type="date"
          value={testator.dateOfBirth}
          onChange={(dateOfBirth) => set({ dateOfBirth })}
          maxLength={10}
          autoComplete="bday"
        />
      </div>

      <LongTextQuestion
        label="Where you live"
        hint="Your home address, with the town and the postal code."
        message={messageFor('testator.address')}
        value={testator.address}
        onChange={(address) => set({ address })}
        maxLength={300}
        autoComplete="street-address"
      />

      <ChoiceCards
        label="Is South Africa your permanent home?"
        hint="The country you live in and mean to stay in. It decides which country’s law your estate follows."
        message={messageFor('testator.domicile')}
        options={DOMICILE_OPTIONS}
        value={testator.domicile}
        onChange={(domicile) => set({ domicile })}
      />
    </div>
  );
}
