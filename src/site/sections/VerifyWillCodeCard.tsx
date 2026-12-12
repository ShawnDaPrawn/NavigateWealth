/**
 * The second card on the verification page: a will checked by the code
 * printed at the foot of each of its pages.
 *
 * The code is read the way it is typed from paper (readVerificationCode), so
 * a slip the alphabet rules out is answered here and no request is made. The
 * card is a polite live region, as the upload card is.
 */
import { useState, type FormEvent } from 'react';
import { readVerificationCode } from '../../shared/wills/verificationCode';
import {
  verifyWill,
  WILL_CHECK_FAILED,
  WillVerifyError,
  type IssuedWill,
} from '../../utils/wills/verifyWill';
import { VerifyDocumentIcon } from './VerifyDocumentIcons';
import { VerifyWillByCode } from './VerifyWillResult';

type CodeState = 'idle' | 'checking' | 'found' | 'not_found' | 'error';

const TITLES: Record<CodeState, string> = {
  idle: 'Check a Will by Its Code',
  checking: 'Check a Will by Its Code',
  found: 'Will Check Result',
  not_found: 'Will Check Result',
  error: 'Will Check Error',
};

export const NOT_A_CODE =
  'That is not a verification code. A code is NW followed by three groups of four letters and numbers.';

export function VerifyWillCodeCard() {
  const [state, setState] = useState<CodeState>('idle');
  const [typed, setTyped] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [will, setWill] = useState<IssuedWill | null>(null);
  const [checked, setChecked] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = readVerificationCode(typed);
    if (!code) {
      setFieldError(NOT_A_CODE);
      return;
    }
    setFieldError('');
    setChecked(code);
    setState('checking');
    try {
      const answer = await verifyWill({ code });
      if (answer.verified) {
        setWill(answer.will);
        setState('found');
      } else {
        setState('not_found');
      }
    } catch (err) {
      setErrorMsg(err instanceof WillVerifyError ? err.message : WILL_CHECK_FAILED);
      setState('error');
    }
  };

  const reset = () => {
    setState('idle');
    setTyped('');
    setFieldError('');
    setWill(null);
    setChecked('');
    setErrorMsg('');
  };

  const entering = state === 'idle' || state === 'checking';
  return (
    <section className="nwvd-card" aria-live="polite">
      <div className="nwvd-card-head">
        <h2 className="nwvd-card-title">{TITLES[state]}</h2>
        {entering ? (
          <p className="nwvd-card-desc">
            Each page of a will issued through Navigate Wealth has a verification code at the foot,
            such as <span className="nw-mono nwvd-code-whole">NW-7K3M-Q9TD-X2HP</span>. Enter it to
            see whether that will was issued, and when.
          </p>
        ) : null}
      </div>
      <div className="nwvd-card-body">
        {entering ? (
          <form className="nwvd-code-form" onSubmit={submit} noValidate>
            <div className="nwc-field nwvd-code-field">
              <label className="nwc-label" htmlFor="nwvd-will-code">
                Verification code
              </label>
              <input
                id="nwvd-will-code"
                className="nwc-input nw-mono"
                type="text"
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  if (fieldError) setFieldError('');
                }}
                placeholder="NW-XXXX-XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? 'nwvd-will-code-error' : undefined}
              />
            </div>
            <button
              type="submit"
              className="nw-btn nwvd-retry nwvd-code-submit"
              disabled={state === 'checking' || typed.trim() === ''}
            >
              {state === 'checking' ? 'Checking' : 'Check Code'}
            </button>
            {fieldError ? (
              <p id="nwvd-will-code-error" className="nwvd-pick-error nwvd-code-error" role="alert">
                {fieldError}
              </p>
            ) : null}
          </form>
        ) : null}

        {state === 'found' && will ? <VerifyWillByCode will={will} onReset={reset} /> : null}

        {state === 'not_found' ? (
          <div className="nwvd-result nw-in">
            <div className="nwvd-banner nwvd-banner--danger">
              <span className="nwvd-banner-icon">
                <VerifyDocumentIcon name="shieldAlert" size={22} />
              </span>
              <div>
                <p className="nwvd-banner-title">No Will Found</p>
                <p className="nwvd-banner-text">
                  No will issued through Navigate Wealth has the code{' '}
                  <span className="nw-mono nwvd-code-whole">{checked}</span>. Check it against the
                  foot of the page: a code never uses the letters I, L, O or U.
                </p>
              </div>
            </div>
            <button type="button" className="nw-outline nwvd-again nwvd-will-again" onClick={reset}>
              Try Another Code
            </button>
          </div>
        ) : null}

        {state === 'error' ? (
          <div className="nwvd-result nw-in">
            <div className="nwvd-banner nwvd-banner--danger" role="alert">
              <span className="nwvd-banner-icon">
                <VerifyDocumentIcon name="alertCircle" size={22} />
              </span>
              <div>
                <p className="nwvd-banner-title">Error</p>
                <p className="nwvd-banner-text nwvd-banner-text--plain">{errorMsg}</p>
              </div>
            </div>
            <button type="button" className="nw-btn nwvd-retry" onClick={reset}>
              Try Again
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
