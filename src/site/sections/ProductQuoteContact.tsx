/**
 * ProductQuoteContact — "Contact details": the name, email and number the
 * quote is sent with. They arrive filled in from the "your details" step
 * (the router state), which the badge says; on a page reached directly they
 * start empty, and the quote form waits until all four are filled in with an
 * address and a number the server accepts (`contactReady`). What is wrong with
 * either is said beside it once the visitor leaves the field.
 */
import { useState } from 'react';
import type { QuoteContactDetails } from '../../components/pages/quote/types';
import { emailError, phoneError } from './formRules';
import { ProductQuoteIcon } from './ProductQuoteIcons';
import '../styles/product-quote.css';

type ContactField = keyof QuoteContactDetails;

const fieldError = (field: ContactField, value: string): string | undefined => {
  if (field === 'email') return emailError(value);
  if (field === 'phone') return phoneError(value);
  return undefined;
};

const FIELDS: {
  name: ContactField;
  id: string;
  label: string;
  type: 'text' | 'email' | 'tel';
  autoComplete: string;
  inputMode?: 'email' | 'tel';
  /** The longest value POST /quote-request/submit accepts. */
  maxLength?: number;
  placeholder: string;
}[] = [
  {
    name: 'firstName',
    id: 'nwpq-first',
    label: 'First Name',
    type: 'text',
    autoComplete: 'given-name',
    maxLength: 100,
    placeholder: 'e.g. John',
  },
  {
    name: 'lastName',
    id: 'nwpq-last',
    label: 'Last Name',
    type: 'text',
    autoComplete: 'family-name',
    maxLength: 100,
    placeholder: 'e.g. Smith',
  },
  {
    name: 'email',
    id: 'nwpq-email',
    label: 'Email',
    type: 'email',
    autoComplete: 'email',
    inputMode: 'email',
    placeholder: 'e.g. john@email.co.za',
  },
  {
    name: 'phone',
    id: 'nwpq-phone',
    label: 'Phone',
    type: 'tel',
    autoComplete: 'tel',
    inputMode: 'tel',
    maxLength: 30,
    placeholder: 'e.g. 082 345 6789',
  },
];

interface ProductQuoteContactProps {
  values: QuoteContactDetails;
  onChange: (field: ContactField, value: string) => void;
  /** Whether the details came from the previous step. */
  prefilled: boolean;
}

export function ProductQuoteContact({ values, onChange, prefilled }: ProductQuoteContactProps) {
  const [left, setLeft] = useState<Partial<Record<ContactField, boolean>>>({});
  return (
    <div className="nwpq-card nwpq-contact">
      <div className="nwpq-contact-head">
        <h2 className="nw-h nwpq-contact-title">Contact details</h2>
        {prefilled ? (
          <span className="nwpq-badge">
            <ProductQuoteIcon name="check" size={12} stroke="#0D1626" />
            Pre-filled from your previous step
          </span>
        ) : null}
      </div>
      <div className="nwpq-contact-fields">
        {FIELDS.map((f) => {
          const error = left[f.name] ? fieldError(f.name, values[f.name]) : undefined;
          return (
            <div key={f.name} className="nwpq-field">
              <label htmlFor={f.id} className="nwpq-contact-label">
                {f.label}
              </label>
              <input
                id={f.id}
                className="nwpq-input nwpq-input--46"
                type={f.type}
                autoComplete={f.autoComplete}
                inputMode={f.inputMode}
                placeholder={f.placeholder}
                required
                maxLength={f.maxLength}
                aria-required="true"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${f.id}-error` : undefined}
                value={values[f.name]}
                onChange={(e) => onChange(f.name, e.target.value)}
                onBlur={() => setLeft((fields) => ({ ...fields, [f.name]: true }))}
              />
              {error ? (
                <p id={`${f.id}-error`} className="nwpq-contact-error">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
