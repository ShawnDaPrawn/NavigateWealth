/**
 * What a Funds or Beneficiaries field does, shown under its row in the
 * structure editor (design PM-Structure): what is captured for each row, what
 * is checked as it is captured, and what the policy shows.
 *
 * Ticks mark what every such field does. The checkboxes and the heading
 * choice are the field's settings (`fieldSettings`), saved with the structure:
 * units and unit price for each fund, an ID number for each beneficiary, and
 * which heading the beneficiaries go under on the policy.
 */
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

import { Checkbox } from '../../../../ui/checkbox';
import { RadioGroup, RadioGroupItem } from '../../../../ui/radio-group';
import { FUND_TABLE_TYPE } from '@/shared/funds/holdings';
import { categoryHeadingKind } from '../../../profile-sections/beneficiaryHeading';
import {
  fieldSettings,
  withSetting,
  type BeneficiaryHeadingKind,
  type FieldSettings,
} from '../../../profile-sections/fieldSettings';
import { hasFieldDetails } from '../structureFields';
import type { ProductField } from '../types';

function Fixed({ label, note }: { label: string; note?: string }) {
  return (
    <li className="flex gap-2 text-[13px] text-nw-ink">
      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nw-text-3" aria-hidden="true" />
      <span className="min-w-0">
        {label}
        {note && <span className="ds-meta block">{note}</span>}
      </span>
    </li>
  );
}

function Optional({
  id,
  label,
  note,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  note: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <li className="flex gap-2 text-[13px] text-nw-ink">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
        className="mt-0.5 h-3.5 w-3.5"
      />
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        {label}
        <span className="ds-meta block">{note}</span>
      </label>
    </li>
  );
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-[12px] font-medium text-nw-text-2">{title}</h4>
      {children}
    </div>
  );
}

const HEADINGS: { kind: BeneficiaryHeadingKind; label: string; note: string }[] = [
  {
    kind: 'nominated',
    label: 'Nominated beneficiaries',
    note: 'Retirement funds and approved group schemes. The policy adds that the trustees decide, under section 37C.',
  },
  { kind: 'direct', label: 'Beneficiaries', note: 'Paid to them directly, outside the estate' },
];

export function FieldDetails({
  field,
  categoryId,
  onSettings,
}: {
  field: ProductField;
  categoryId: string;
  onSettings: (settings: FieldSettings | undefined) => void;
}) {
  if (!hasFieldDetails(field.type)) return null;
  const settings = fieldSettings(field);
  const set = <K extends keyof FieldSettings>(key: K, value: FieldSettings[K]) =>
    onSettings(withSetting(field, key, value));
  const panel = 'grid gap-4 rounded-md border border-nw-line bg-white px-4 py-3.5 md:grid-cols-3';

  if (field.type === FUND_TABLE_TYPE) {
    return (
      <div className={panel}>
        <Column title="Captured for each fund">
          <ul className="space-y-1.5">
            <Fixed label="The fund, picked from the fund library" />
            <Fixed label="Value" />
            <Fixed label="Share of new contributions" />
            <Optional
              id={`${field.id}-units`}
              label="Units and unit price"
              note="The value is worked out from them"
              checked={!!settings.units}
              onChange={(on) => set('units', on)}
            />
          </ul>
        </Column>
        <Column title="Checked as it is captured">
          <ul className="space-y-1.5">
            <Fixed label="Shares of new contributions add up to 100%" />
            <Fixed label="Each fund is found in the fund library" />
          </ul>
        </Column>
        <Column title="Shown on the policy">
          <ul className="space-y-1.5">
            <Fixed label="Each fund’s share of the policy" />
            <Fixed label="Asset mix, looking through the funds" />
            <Fixed label="Weighted annual cost" />
          </ul>
        </Column>
      </div>
    );
  }

  const heading = settings.heading ?? categoryHeadingKind(categoryId);
  return (
    <div className={panel}>
      <Column title="Captured for each person">
        <ul className="space-y-1.5">
          <Fixed label="Name" />
          <Fixed label="Relationship" />
          <Fixed label="Share" />
          <Optional
            id={`${field.id}-id-number`}
            label="ID number"
            note="ID or passport number"
            checked={!!settings.idNumber}
            onChange={(on) => set('idNumber', on)}
          />
        </ul>
      </Column>
      <Column title="Checked as it is captured">
        <ul className="space-y-1.5">
          <Fixed label="Shares add up to 100%" />
        </ul>
      </Column>
      <Column title="Heading on the policy">
        <RadioGroup
          aria-label={`Heading for ${field.name || 'the beneficiaries'} on the policy`}
          value={heading}
          onValueChange={(value) => set('heading', value as BeneficiaryHeadingKind)}
          className="gap-2"
        >
          {HEADINGS.map((option) => (
            <div key={option.kind} className="flex gap-2 text-[13px] text-nw-ink">
              <RadioGroupItem
                id={`${field.id}-heading-${option.kind}`}
                value={option.kind}
                className="mt-0.5 border-nw-control-border data-[state=checked]:border-nw-violet"
              />
              <label htmlFor={`${field.id}-heading-${option.kind}`} className="cursor-pointer">
                {option.label}
                <span className="ds-meta block">{option.note}</span>
              </label>
            </div>
          ))}
        </RadioGroup>
        <p className="ds-meta mt-2">
          A living annuity always shows Beneficiaries.
          {categoryId === 'risk_planning' && ' Business cover shows “Proceeds paid to”.'}
        </p>
      </Column>
    </div>
  );
}
