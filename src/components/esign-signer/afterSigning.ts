/**
 * What a signer is told once their signature is in. The page used to say that
 * the signed document had been emailed, also when others still had to sign and
 * there was no signed document yet.
 */
import type { SignerSessionData } from './types';

const TOLD = 'The sender will be notified that you have signed the document';

export function afterSigning(session: Pick<SignerSessionData, 'envelope_complete'> | null): {
  email: string;
  steps: string[];
} {
  if (session?.envelope_complete) {
    return {
      email: 'The signed document is on its way to your email.',
      steps: [TOLD, 'You were the last to sign, so you will receive the final completed document'],
    };
  }
  return {
    email: 'We will email you the signed document once everyone has signed.',
    steps: [
      TOLD,
      'If other signers are required, they will receive their signing invitations',
      'Once all parties have signed, you will receive the final completed document',
    ],
  };
}
