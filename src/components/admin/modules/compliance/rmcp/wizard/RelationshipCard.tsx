/**
 * Why the relationship exists and where the money comes from (FICA s21A),
 * asked on client reports. Staff reports do not show this card.
 *
 * Purpose, expected payments and expected value start from the person's
 * standing record when the report has none of its own; what the client
 * declared in the portal is shown beside the questions for the adviser to
 * check their answers against.
 */
import { useEffect, useRef, useState } from 'react';
import { Input } from '../../../../../ui/input';
import { DsCard, DsCardBody, DsCardHead, DsMeta, DsPill } from '../../../../layout/page';
import {
  currentRating,
  isEntityKind,
  needsSourceOfWealth,
  pepCategoryOf,
  relationshipOf,
  type RelationshipDetails,
} from '../../../../../../shared/compliance';
import { useSubjectRecord } from '../../hooks';
import { Field } from '../../parts';
import { PAYMENT_OPTIONS, VALUE_OPTIONS } from '../subject/relationshipOptions';
import {
  ENTITY_FUNDS_OPTIONS,
  ENTITY_WEALTH_OPTIONS,
  FUNDS_OPTIONS,
  PURPOSE_OPTIONS,
  WEALTH_OPTIONS,
  declaredSource,
  prefillFromRecord,
} from './relationshipChoices';
import { LinkButton, NativeSelect, type StepProps } from './shared';

const OTHER = '__other__';

/** A list of common answers, with "Something else" opening a box for the adviser's own words. */
function ChoiceOrText({
  id,
  label,
  hint,
  value,
  options,
  placeholder,
  maxLength,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  options: readonly string[];
  placeholder: string;
  maxLength: number;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const known = options.includes(value);
  const [other, setOther] = useState(Boolean(value) && !known);
  // A value that arrives later (pre-filled from the record) in the adviser's own words opens the box.
  useEffect(() => {
    if (value && !options.includes(value)) setOther(true);
  }, [value, options]);

  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <NativeSelect
        id={id}
        disabled={disabled}
        value={other ? OTHER : known ? value : ''}
        onChange={(e) => {
          const next = e.target.value;
          setOther(next === OTHER);
          onChange(next === OTHER ? '' : next);
        }}
      >
        <option value="">Not recorded</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={OTHER}>Something else</option>
      </NativeSelect>
      {other && (
        <Input
          aria-label={`${label}, in your own words`}
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function RelationshipCard({
  report,
  framework,
  person,
  entity,
  readOnly,
  onChange,
}: Pick<StepProps, 'report' | 'framework' | 'person' | 'entity' | 'readOnly'> & {
  onChange: (patch: Partial<RelationshipDetails>) => void;
}) {
  const relationship = relationshipOf(report);
  const subject = useSubjectRecord(report.subjectId, report.subjectKind);
  const record = subject.data?.record ?? null;
  const [fromRecord, setFromRecord] = useState<string[]>([]);
  const prefilled = useRef(false);

  // Once, when the person's record arrives: carry over what the report has not filled in.
  useEffect(() => {
    if (prefilled.current || readOnly || !record) return;
    prefilled.current = true;
    const patch = prefillFromRecord(relationship, record);
    const keys = Object.keys(patch);
    if (!keys.length) return;
    setFromRecord(keys);
    onChange(patch);
  }, [record, readOnly, relationship, onChange]);

  const wealthNeeded = needsSourceOfWealth(
    currentRating(report, framework, entity).band,
    Boolean(pepCategoryOf(report, framework, entity)),
  );
  // A company or trust declares nothing in the portal, and its money comes
  // from different places than a person's.
  const forEntity = isEntityKind(report.subjectKind);
  const showWealth = wealthNeeded || Boolean(relationship.sourceOfWealth);
  const complete =
    Boolean(relationship.purpose.trim() && relationship.sourceOfFunds.trim()) &&
    (!wealthNeeded || Boolean(relationship.sourceOfWealth.trim()));

  const declaredFunds = declaredSource(person?.declared, 'Source of funds');
  const declaredWealth = declaredSource(person?.declared, 'Source of wealth');
  const change = (key: keyof RelationshipDetails) => (value: string) => {
    setFromRecord((keys) => keys.filter((k) => k !== key));
    onChange({ [key]: value });
  };
  const recordHint = (key: keyof RelationshipDetails, hint: string) =>
    fromRecord.includes(key) ? `${hint} Carried over from the client’s record: check it.` : hint;

  return (
    <DsCard>
      <DsCardHead
        title="Purpose of the relationship and source of funds"
        actions={
          complete ? <DsPill tone="ok">Recorded</DsPill> : <DsPill tone="warn">Incomplete</DsPill>
        }
      />
      <DsCardBody className="grid gap-5">
        <p className="text-[13px] text-nw-text-3">
          FICA s21A asks why the client wants the relationship and where the money comes from, so
          that anything out of pattern stands out later. Record what the client tells you. The
          report cannot be finalised without the purpose and the source of funds.
        </p>

        <div className={forEntity ? 'hidden' : 'rounded-md border border-nw-line px-3 py-2.5'}>
          <p className="text-sm font-medium text-nw-ink">What the client declared in the portal</p>
          {declaredFunds || declaredWealth ? (
            <ul className="mt-1 grid gap-1 text-sm text-nw-text-2">
              {declaredFunds && (
                <li className="flex flex-wrap items-center gap-x-3">
                  <span className="min-w-0 break-words">Source of funds: {declaredFunds}</span>
                  {!readOnly && relationship.sourceOfFunds !== declaredFunds && (
                    <LinkButton
                      onClick={() => change('sourceOfFunds')(declaredFunds.slice(0, 1000))}
                    >
                      Use for source of funds
                    </LinkButton>
                  )}
                </li>
              )}
              {declaredWealth && (
                <li className="flex flex-wrap items-center gap-x-3">
                  <span className="min-w-0 break-words">Source of wealth: {declaredWealth}</span>
                  {!readOnly && showWealth && relationship.sourceOfWealth !== declaredWealth && (
                    <LinkButton
                      onClick={() => change('sourceOfWealth')(declaredWealth.slice(0, 1000))}
                    >
                      Use for source of wealth
                    </LinkButton>
                  )}
                </li>
              )}
            </ul>
          ) : (
            <DsMeta className="mt-1 block">
              {person
                ? 'Nothing about source of funds or wealth has been declared yet.'
                : 'The profile could not be found, so there is nothing to compare with.'}
            </DsMeta>
          )}
          <DsMeta className="mt-1 block">
            A declaration is the client’s own word. It is not checked against any document here.
          </DsMeta>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ChoiceOrText
            id="relationship-purpose"
            label="Purpose of the relationship"
            hint={recordHint('purpose', 'What the client wants from us.')}
            value={relationship.purpose}
            options={PURPOSE_OPTIONS}
            placeholder="For example: retirement annuity and life cover"
            maxLength={1000}
            disabled={readOnly}
            onChange={change('purpose')}
          />
          <ChoiceOrText
            id="relationship-funds"
            label="Source of funds"
            hint="Where the money for these products comes from, as the client tells you."
            value={relationship.sourceOfFunds}
            options={forEntity ? ENTITY_FUNDS_OPTIONS : FUNDS_OPTIONS}
            placeholder={
              forEntity
                ? 'For example: trading income, shown in the latest financial statements'
                : 'For example: salary, and a bonus paid each March'
            }
            maxLength={1000}
            disabled={readOnly}
            onChange={change('sourceOfFunds')}
          />
          <ChoiceOrText
            id="relationship-payments"
            label="Expected payments"
            hint={recordHint('expectedPayments', 'How, and how often, money will come in.')}
            value={relationship.expectedPayments}
            options={PAYMENT_OPTIONS}
            placeholder="For example: quarterly from a family trust"
            maxLength={200}
            disabled={readOnly}
            onChange={change('expectedPayments')}
          />
          <ChoiceOrText
            id="relationship-value"
            label="Expected value over the next 12 months"
            hint={recordHint('expectedValue', 'Across everything the client holds with us.')}
            value={relationship.expectedValue}
            options={VALUE_OPTIONS}
            placeholder="For example: about R400 000"
            maxLength={200}
            disabled={readOnly}
            onChange={change('expectedValue')}
          />
          {showWealth && (
            <ChoiceOrText
              id="relationship-wealth"
              label="Source of wealth"
              hint={
                wealthNeeded
                  ? 'How the client built up what they own. Needed because the rating is High or the person is politically exposed (FICA s21F–G).'
                  : 'How the client built up what they own. Not needed for the rating as it stands.'
              }
              value={relationship.sourceOfWealth}
              options={forEntity ? ENTITY_WEALTH_OPTIONS : WEALTH_OPTIONS}
              placeholder="For example: sold a business in 2019"
              maxLength={1000}
              disabled={readOnly}
              onChange={change('sourceOfWealth')}
            />
          )}
        </div>
        {!wealthNeeded && (
          <DsMeta>
            Source of wealth is asked only when the rating is High or the person is politically
            exposed. If screening or adverse media changes the rating, come back to this step.
          </DsMeta>
        )}
      </DsCardBody>
    </DsCard>
  );
}
