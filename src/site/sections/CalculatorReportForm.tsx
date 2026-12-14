/**
 * CalculatorReportForm — "Email me my report", under a public calculator's
 * answer. The visitor leaves a name and an email address; the `calculators`
 * function works the answer out again from the inputs, emails it to them and
 * keeps it in Submissions for an adviser (src/services/calculatorReport.ts).
 *
 * The consent wording is the callback form's sentence, unchanged (§23). The
 * figures leave the page only when the visitor sends this form.
 */
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AlertCircle } from 'lucide-react';
import { requestCalculatorReport } from '../../services/calculatorReport';
import type { CalculatorInputs } from '../../shared/calculators/types';
import { emailError } from './formRules';
import '../styles/sections.css';
import '../styles/calculators.css';

interface CalculatorReportFormProps {
  calculatorId: string;
  inputs: CalculatorInputs;
  /** Told once a report has been asked for. Carries no detail. */
  onSent: () => void;
}

type Field = 'name' | 'email';

export function CalculatorReportForm({ calculatorId, inputs, onSent }: CalculatorReportFormProps) {
  const uid = useId();
  const fid = (field: string) => `${uid}-${field}`;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ to: string; emailed: boolean } | null>(null);

  // A message stays only while its field is still as it was when sent.
  const edit = (field: Field, set: (value: string) => void) => (value: string) => {
    set(value);
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  };
  const editName = edit('name', setName);
  const editEmail = edit('email', setEmail);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Partial<Record<Field, string>> = {};
    if (!name.trim()) found.name = 'Enter your name';
    const badEmail = emailError(email);
    if (badEmail) found.email = badEmail;
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    setFailure(null);
    const result = await requestCalculatorReport({ calculatorId, inputs, name, email, website });
    setSending(false);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    setSent({ to: email.trim(), emailed: result.emailed });
    onSent();
  };

  if (sent) {
    return (
      <div className="nwcl-panel nwcl-report" role="status">
        <h2 className="nwcl-panel-title">
          {sent.emailed ? 'Your report is on its way' : 'We have your request'}
        </h2>
        <p className="nwcl-next-text">
          {sent.emailed
            ? `We have emailed it to ${sent.to}. If it is not there in a few minutes, look in your spam folder.`
            : `The email did not go just now, so an adviser will send your report to ${sent.to}.`}
        </p>
      </div>
    );
  }

  const fieldError = (field: Field) =>
    errors[field] ? (
      <p id={`${fid(field)}-error`} className="nwc-error">
        <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
        {errors[field]}
      </p>
    ) : null;

  return (
    <form className="nwcl-panel nwcl-report" onSubmit={submit} noValidate>
      <h2 className="nwcl-panel-title">Email me my report</h2>
      <p className="nwcl-next-text">
        The answer, your figures and what they assume, in your inbox to keep.
      </p>
      <div className="nwcl-report-fields">
        <div className="nwc-field">
          <label className="nwc-label" htmlFor={fid('name')}>
            Name
          </label>
          <input
            id={fid('name')}
            className="nwc-input"
            autoComplete="name"
            value={name}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? `${fid('name')}-error` : undefined}
            onChange={(e) => editName(e.target.value)}
          />
          {fieldError('name')}
        </div>
        <div className="nwc-field">
          <label className="nwc-label" htmlFor={fid('email')}>
            Email
          </label>
          <input
            id={fid('email')}
            className="nwc-input"
            type="email"
            autoComplete="email"
            value={email}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? `${fid('email')}-error` : undefined}
            onChange={(e) => editEmail(e.target.value)}
          />
          {fieldError('email')}
        </div>
      </div>
      <div className="nwc-hp" aria-hidden="true">
        <label htmlFor={fid('website')}>Website</label>
        <input
          id={fid('website')}
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>
      {failure && (
        <p className="nwc-alert" role="alert">
          <AlertCircle size={16} strokeWidth={1.75} aria-hidden="true" />
          {failure}
        </p>
      )}
      <button type="submit" className="nw-btn" disabled={sending}>
        {sending ? 'Sending' : 'Email Me My Report'}
      </button>
      <p className="nwc-note">
        By submitting, you agree to be contacted by Navigate Wealth. We use your details only to
        respond to your enquiry, in line with POPIA and our{' '}
        <Link to="/legal/privacy-notice">Privacy Notice</Link>.
      </p>
    </form>
  );
}
