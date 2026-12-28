/**
 * useSignerLandingFlow — the signer landing page's flow: the access token
 * captured once and cleared from the address bar, the initial validation that
 * picks the first step, the re-validation after a challenge (OTP, access code,
 * KBA), completion and rejection.
 *
 * Moved verbatim out of SignerLandingPage.tsx so the live page and the
 * Navigator redesign (src/site/pages/NavigatorSigningPage.tsx) run the very
 * same flow — the same token handling, the same calls and the same step
 * decisions — and differ only in how each step is drawn.
 *
 * Flow: loading → otp → signing → complete
 *       loading → waiting (sequential signing)
 *       loading → already_signed (the link opened again after signing)
 *       loading → expired (invalid token)
 *       loading → unreachable (no answer: the link may be fine, so offer to try again)
 *       signing → rejected (signer declines)
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { SignerSessionData } from '../types';
import { useSignerSession } from './useSignerSession';

export type SigningStep =
  | 'loading'
  | 'expired'
  | 'unreachable'
  | 'otp'
  | 'kba'
  | 'signing'
  | 'waiting'
  | 'complete'
  | 'already_signed'
  | 'rejected';

/**
 * The link, for as long as its tab is open. It leaves the address bar at once
 * (below), and a phone reloads a tab that was left to read the code in the
 * mailbox: without this the page then called a good link expired. Unlike the
 * address, session storage is in no history, is sent nowhere and goes with the
 * tab. The answers kept beside it have always been stored under the same token.
 */
const TAB_KEY = 'nw-esign-link';

function linkOfThisTab(fromAddress: string | null): string | null {
  try {
    if (fromAddress) sessionStorage.setItem(TAB_KEY, fromAddress);
    return fromAddress ?? sessionStorage.getItem(TAB_KEY);
  } catch {
    return fromAddress; // storage switched off: the link works until a reload
  }
}

/**
 * The step a good link opens on. The server names every check that is still
 * open. Going by the signer's status as well asked somebody who came back
 * within the half hour for a code that nobody had sent them.
 */
function stepFor(data: SignerSessionData): SigningStep {
  const missing = data.missing_factors ?? [];
  if (data.signer_status === 'signed') return 'already_signed';
  if (data.signer_status === 'rejected' || data.signer_status === 'declined') return 'rejected';
  // Sequential signing: not this signer's turn yet
  if (data.is_turn === false) return 'waiting';
  if (missing.includes('otp') || missing.includes('access_code')) return 'otp';
  if (missing.includes('kba')) return 'kba';
  return data.challenge_required ? 'expired' : 'signing';
}

export function useSignerLandingFlow() {
  const [searchParams] = useSearchParams();

  // SECURITY (SECURITY-AUDIT S8): the access token arrives as `/sign?token=…`
  // and IS the signer's credential. Left in the address bar it reaches browser
  // history, the `Referer` header on any outbound link, and anything reading
  // `location.href`. It is therefore captured ONCE here and stripped from the
  // URL below.
  //
  // The capture must be kept rather than a plain read: after the
  // `replaceState` the query string is gone, so re-reading `searchParams` on a
  // later render would yield null and bounce a valid signer to the "expired"
  // screen. Every later use in this component (OTP, KBA, submit, reject) reads
  // this captured value.
  const [token] = useState(() => linkOfThisTab(searchParams.get('token')));

  useEffect(() => {
    if (!token) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('token')) return;
    url.searchParams.delete('token');
    // replaceState, not pushState: the token-bearing entry must be REPLACED, or
    // Back would restore it to the address bar.
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [token]);

  const [currentStep, setCurrentStep] = useState<SigningStep>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const {
    sessionData,
    validateToken,
    verifyOtp,
    verifyKba,
    submitSignature,
    rejectDocument,
    resendOtp,
  } = useSignerSession();

  /** Asks the server about the link and goes to the step it names. */
  const openDocument = useCallback(async () => {
    if (!token) {
      setCurrentStep('expired');
      return;
    }
    const { success, data, error, retryable } = await validateToken(token);
    if (!success || !data) {
      setErrorMessage(error || '');
      // Nothing is wrong with the link itself when there was no proper answer.
      setCurrentStep(retryable ? 'unreachable' : 'expired');
      return;
    }
    const step = stepFor(data);
    if (step === 'expired') {
      setErrorMessage('This signing challenge is not supported. Please contact the sender.');
    }
    setCurrentStep(step);
  }, [token, validateToken]);

  useEffect(() => {
    void openDocument();
  }, [openDocument]);

  const tryAgain = () => {
    setCurrentStep('loading');
    void openDocument();
  };

  const handleSigningComplete = () => {
    setCurrentStep('complete');
  };

  // A code counts for 30 minutes. A signer who read for longer was refused at
  // Finish, and could not open the link again: it has left the address bar. Go
  // back to the check instead. What they filled in is kept in this browser and
  // returns with the document (useInProgressSignatures).
  const checkAgainIfLapsed = async (error?: string) => {
    if (error?.startsWith('Required verification incomplete')) await openDocument();
  };

  const handleSubmit: typeof submitSignature = async (...args) => {
    const result = await submitSignature(...args);
    if (!result.success) await checkAgainIfLapsed(result.error);
    return result;
  };

  /** Answers why the document could not be declined, or nothing when it was. */
  const handleReject = async (reason: string): Promise<string | undefined> => {
    if (!token) return;

    const result = await rejectDocument(token, reason);
    if (result.success) {
      setCurrentStep('rejected');
      return;
    }
    await checkAgainIfLapsed(result.error);
    return result.error || 'The document could not be declined. Please try again.';
  };

  return {
    token,
    currentStep,
    errorMessage,
    sessionData,
    verifyOtp,
    verifyKba,
    submitSignature: handleSubmit,
    resendOtp,
    handleChallengeVerified: openDocument,
    tryAgain,
    handleSigningComplete,
    handleReject,
    checkAgainIfLapsed,
  };
}
