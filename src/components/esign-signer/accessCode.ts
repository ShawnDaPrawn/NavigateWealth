import type { InputHTMLAttributes } from 'react';
import type { SignerSessionData } from './types';

interface AccessCodeQuestion {
  label: string;
  help: string;
  field: Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'autoComplete'>;
}

const OWN_NUMBER =
  'The number on your client file. We ask for it so that nobody else can open this document.';

/**
 * How the signing page asks for a document's access code. Staff who choose a
 * client as the signer get that client's own number filled in as the code, and
 * the client is told nothing else about it, so the page has to say so here.
 */
export function accessCodeQuestion(
  session: Pick<SignerSessionData, 'access_code_hint'> | null,
): AccessCodeQuestion {
  switch (session?.access_code_hint) {
    case 'id_number':
      return {
        label: 'Your ID number',
        help: OWN_NUMBER,
        field: { type: 'text', inputMode: 'numeric', autoComplete: 'off' },
      };
    case 'passport_number':
      return {
        label: 'Your passport number',
        help: OWN_NUMBER,
        field: { type: 'text', autoComplete: 'off' },
      };
    default:
      return {
        label: 'Document access code',
        help: 'The sender set this code for the document. If you do not have it, ask them for it.',
        field: { type: 'password', autoComplete: 'one-time-code' },
      };
  }
}
