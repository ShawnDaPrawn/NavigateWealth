/**
 * CalculatorFields — a public calculator's inputs, in the site's own fields.
 *
 * Renders any `CalculatorDefinition`'s fields the way the admin workspace
 * does (the same grouping, units and help lines), so a calculator is written
 * once and the website needs no screen of its own for it. Rand amounts and
 * numbers go through the app's CurrencyInputField and NumberInputField, as
 * everywhere else, so they format and read back exactly as there.
 *
 * An input the answer waits for and nobody has given is passed in as
 * `undefined` and shown empty. Emptying one sends `undefined` back.
 */
import { useId } from 'react';
import { CurrencyInputField } from '../../components/ui/currency-input';
import { NumberInputField } from '../../components/ui/number-input';
import {
  groupFields,
  type CalculatorField,
  type CalculatorValue,
  type CalculatorValues,
} from '../../shared/calculators/types';
import '../styles/calculators.css';

interface CalculatorFieldsProps {
  fields: ReadonlyArray<CalculatorField>;
  values: CalculatorValues;
  unanswered: ReadonlyArray<string>;
  /**
   * Raised to draw every control afresh. A number field keeps what was typed
   * while it still means the stored number, and to it an empty field and 0 are
   * the same number, so without this a typed 0 would survive a reset.
   */
  generation: number;
  onChange: (key: string, value: CalculatorValue | undefined) => void;
}

export function CalculatorFields({
  fields,
  values,
  unanswered,
  generation,
  onChange,
}: CalculatorFieldsProps) {
  return (
    <div className="nwcl-fields">
      {groupFields(fields).map((run) => {
        const controls = run.fields.map((field) => (
          <FieldControl
            key={`${field.key}:${generation}`}
            field={field}
            value={unanswered.includes(field.key) ? undefined : values[field.key]}
            onChange={(value) => onChange(field.key, value)}
          />
        ));
        return run.group ? (
          <fieldset key={run.fields[0].key} className="nwcl-run">
            <legend className="nwcl-legend">{run.group}</legend>
            {controls}
          </fieldset>
        ) : (
          <div key={run.fields[0].key} className="nwcl-run">
            {controls}
          </div>
        );
      })}
    </div>
  );
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: CalculatorField;
  value: CalculatorValue | undefined;
  onChange: (value: CalculatorValue | undefined) => void;
}) {
  const id = useId();
  const helpId = field.help ? `${id}-help` : undefined;
  const unit = field.kind === 'percent' ? '%' : field.unit;
  const help = field.help && (
    <p id={helpId} className="nwcl-help">
      {field.help}
    </p>
  );

  if (field.kind === 'toggle') {
    return (
      <div className="nwcl-field">
        <label className="nwcl-check" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            aria-describedby={helpId}
            checked={value === true}
            onChange={(event) => onChange(event.target.checked)}
          />
          <span>{field.label}</span>
        </label>
        {help}
      </div>
    );
  }

  return (
    <div className="nwcl-field">
      <label className="nwcl-label" htmlFor={id}>
        {field.label}
      </label>
      {field.kind === 'select' ? (
        <div className="nwcl-select-box">
          <select
            id={id}
            className="nwcl-input nwcl-select"
            aria-describedby={helpId}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
          >
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <svg
            className="nwcl-chev"
            aria-hidden="true"
            focusable="false"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      ) : field.kind === 'currency' ? (
        <div className="nwcl-money">
          <CurrencyInputField
            id={id}
            className="nwcl-input nw-mono"
            aria-describedby={helpId}
            value={typeof value === 'number' ? value : 0}
            onValueChange={onChange}
          />
        </div>
      ) : (
        <div className="nwcl-unit-row">
          <NumberInputField
            id={id}
            className="nwcl-input nw-mono"
            aria-describedby={helpId}
            decimals={field.kind === 'percent' ? 2 : (field.decimals ?? 0)}
            // A return or an inflation rate can be negative; a count cannot.
            allowNegative={field.kind === 'percent'}
            value={typeof value === 'number' ? value : null}
            onValueChange={onChange}
          />
          {unit && <span className="nwcl-unit">{unit}</span>}
        </div>
      )}
      {help}
    </div>
  );
}
