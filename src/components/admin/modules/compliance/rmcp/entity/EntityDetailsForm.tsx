/**
 * The details of a company or a trust, as a form. Used when one is added and
 * on its record. Nothing here is looked up: a person types what the
 * registration documents say.
 */
import { useId } from 'react';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import {
  entityTypesFor,
  registrationLabel,
  type EntityDetails,
} from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import { CheckRow, NativeSelect } from '../wizard/shared';

export function EntityDetailsForm({
  value,
  onChange,
  advisers,
  disabled = false,
}: {
  value: EntityDetails;
  onChange: (patch: Partial<EntityDetails>) => void;
  /** Staff who can be named as the adviser. */
  advisers: ReadonlyArray<{ id: string; name: string }>;
  disabled?: boolean;
}) {
  const id = useId();
  const company = value.kind === 'company';
  const text = (key: keyof EntityDetails, label: string, hint?: string, max = 200) => (
    <Field label={label} hint={hint} htmlFor={`${id}-${key}`}>
      <Input
        id={`${id}-${key}`}
        value={String(value[key] ?? '')}
        maxLength={max}
        disabled={disabled}
        onChange={(e) => onChange({ [key]: e.target.value })}
      />
    </Field>
  );

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {text('name', company ? 'Registered name' : 'Name of the trust')}
        {company &&
          text(
            'tradingName',
            'Trading name',
            'Leave empty when it trades under its registered name.',
          )}
        {text(
          'registrationNumber',
          registrationLabel(value.kind),
          company
            ? 'As on the CIPC certificate.'
            : 'As on the letters of authority, for example IT 1234/2010.',
          60,
        )}
        <Field label={company ? 'Type of entity' : 'Type of trust'} htmlFor={`${id}-type`}>
          <NativeSelect
            id={`${id}-type`}
            value={value.entityType}
            disabled={disabled}
            onChange={(e) => onChange({ entityType: e.target.value })}
          >
            <option value="">Choose a type</option>
            {entityTypesFor(value.kind).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            {value.entityType && !entityTypesFor(value.kind).includes(value.entityType) && (
              <option value={value.entityType}>{value.entityType}</option>
            )}
          </NativeSelect>
        </Field>
        {text('country', company ? 'Country of incorporation' : 'Country', undefined, 80)}
        {text('taxNumber', 'Tax number', undefined, 40)}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {text('registeredAddress', company ? 'Registered address' : 'Address', undefined, 400)}
        {company &&
          text('operatingAddress', 'Operating address', 'Where it actually does business.', 400)}
      </div>

      <Field
        label={company ? 'Nature of the business' : 'Purpose of the trust'}
        htmlFor={`${id}-business`}
      >
        <Textarea
          id={`${id}-business`}
          rows={2}
          value={value.business}
          maxLength={1000}
          disabled={disabled}
          onChange={(e) => onChange({ business: e.target.value })}
        />
      </Field>

      {!company && (
        <Field
          label="How beneficiaries are determined"
          hint="Fill this in when not every beneficiary is named: describe the class as the trust deed does."
          htmlFor={`${id}-beneficiaries`}
        >
          <Textarea
            id={`${id}-beneficiaries`}
            rows={2}
            value={value.beneficiariesDetermined}
            maxLength={1000}
            disabled={disabled}
            onChange={(e) => onChange({ beneficiariesDetermined: e.target.value })}
          />
        </Field>
      )}

      {company && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <CheckRow
              checked={value.listed}
              disabled={disabled}
              onChange={(listed) => onChange({ listed, ...(listed ? {} : { exchange: '' }) })}
            >
              Listed on an exchange
            </CheckRow>
            {value.listed && text('exchange', 'Which exchange', undefined, 120)}
          </div>
          <div className="grid gap-2">
            <CheckRow
              checked={value.regulated}
              disabled={disabled}
              onChange={(regulated) =>
                onChange({ regulated, ...(regulated ? {} : { regulator: '' }) })
              }
            >
              A regulated entity
            </CheckRow>
            {value.regulated &&
              text('regulator', 'Regulator', 'For example FSCA or the Prudential Authority.', 120)}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {text('contactName', 'Contact person', undefined, 160)}
        {text('contactEmail', 'Contact email')}
        {text('contactPhone', 'Contact phone', undefined, 40)}
        <Field label="Adviser" htmlFor={`${id}-adviser`}>
          <NativeSelect
            id={`${id}-adviser`}
            value={value.adviserId}
            disabled={disabled}
            onChange={(e) => onChange({ adviserId: e.target.value })}
          >
            <option value="">No adviser linked</option>
            {advisers.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {value.adviserId && !advisers.some((a) => a.id === value.adviserId) && (
              <option value={value.adviserId}>A staff member no longer listed</option>
            )}
          </NativeSelect>
        </Field>
      </div>
    </div>
  );
}
