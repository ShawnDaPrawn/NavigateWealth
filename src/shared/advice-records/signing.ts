/**
 * A finished Record of Advice and its signatures: where each person signs on
 * the document, what the e-signature module is asked for, and how far it is.
 *
 * The places are kept with the issued PDF (they are drawn by the same code),
 * so a record is sent for signature without anybody placing a field.
 */
import type { SignerRole } from './document.ts';
import type { AdviceRecordContent } from './record.ts';

/** A box on the page, in per cent from its top left. Pages count from 1. */
export interface SignaturePlace {
  role: SignerRole;
  /** `choice`: what the client decides, where the record leaves that open. */
  kind: 'signature' | 'date' | 'choice';
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** What there is to choose from. */
  options?: string[];
}

/** `stopped`: declined, expired or recalled. The document can be sent again. */
export type SigningState = 'waiting' | 'signed' | 'stopped';

export interface SigningPerson {
  name: string;
  state: 'waiting' | 'signed' | 'declined';
  /** When they signed or declined. */
  at: string | null;
}

export interface Signing {
  envelopeId: string;
  /** Null for a document that was prepared and did not go out. */
  state: SigningState | null;
  people: SigningPerson[];
  /** What the client chose while signing, in the words they chose from. */
  decision: string;
}

export interface Signer {
  role: SignerRole;
  name: string;
  email: string;
  clientId?: string;
}

/** Everybody who signs, in the order of the document: the clients, then the adviser. */
export function signersOf({ people, adviser }: AdviceRecordContent): Signer[] {
  const roles: SignerRole[] = ['client', 'second-client'];
  return [
    ...people.slice(0, 2).map(({ name, clientId, identity }, at) => ({
      role: roles[at],
      name,
      email: identity.find(({ label }) => label === 'Email')?.value ?? '',
      clientId,
    })),
    { role: 'adviser' as const, name: adviser.name, email: adviser.email },
  ];
}

/** A4 in points: the e-signature module takes a box's place in per cent and its size in points. */
const PAGE = { width: 595.28, height: 841.89 };
const FIELD_TYPE = { signature: 'signature', date: 'auto_date', choice: 'radio' } as const;

/** The fields to send with the document, each for the signer at its `signerIndex`. */
export function signingFields(places: readonly SignaturePlace[], signers: readonly Signer[]) {
  return places.flatMap(({ role, kind, page, x, y, width, height, options }) => {
    const signerIndex = signers.findIndex((signer) => signer.role === role);
    if (signerIndex < 0) return [];
    return [
      {
        ...{ type: FIELD_TYPE[kind], page, x, y, signerIndex, required: true },
        width: (width / 100) * PAGE.width,
        height: (height / 100) * PAGE.height,
        metadata: options ? { label: 'Your decision', options } : {},
      },
    ];
  });
}

/**
 * Everybody is asked at once, which is quickest. Only where one of two clients
 * makes the choice for both do they sign in turn, so that the second and the
 * adviser see what was chosen before they sign.
 */
export const signingOrder = (places: readonly SignaturePlace[], signers: readonly Signer[]) =>
  places.some(({ kind }) => kind === 'choice') &&
  signers.some(({ role }) => role === 'second-client')
    ? ('sequential' as const)
    : ('parallel' as const);

/** How long the link in the email works. */
export const SIGN_WITHIN_DAYS = 30;

/** What the e-signature module is asked for: who signs, where, and in which order. */
export const signingRequest = (places: readonly SignaturePlace[], signers: readonly Signer[]) => ({
  signers: signers.map(({ role, name, email, clientId }, at) => ({
    ...{ name, email: email.trim(), clientId, order: at + 1, otpRequired: true },
    role: role === 'adviser' ? 'Adviser' : 'Client',
    kind: 'signer' as const,
  })),
  fields: signingFields(places, signers),
  signingMode: signingOrder(places, signers),
  expiryDays: SIGN_WITHIN_DAYS,
});
