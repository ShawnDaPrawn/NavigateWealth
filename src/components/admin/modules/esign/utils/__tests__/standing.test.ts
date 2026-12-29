import { expect, it } from 'vitest';
import { calculateSigningProgress } from '../esignHelpers';
import { expiryMatters, signerStanding, whoSigns } from '../standing';
import type { EsignEnvelope, EsignSigner, SignerStatus } from '../../types';

const OPEN = ['draft', 'sent', 'viewed', 'partially_signed'];
const OVER = ['declined', 'rejected', 'expired', 'voided'];
const WAITING: SignerStatus[] = ['pending', 'sent', 'viewed', 'otp_verified'];

it.each(OPEN)('keeps saying how far each signer is while a document is "%s"', (document) => {
  for (const status of WAITING) expect(signerStanding(document, { status })).toBe(status);
});

it.each(OVER)('waits for nobody once a document is "%s"', (document) => {
  for (const status of WAITING) expect(signerStanding(document, { status })).toBe('not_signed');
  // What a signer did stays true.
  for (const status of ['signed', 'declined'] as const)
    expect(signerStanding(document, { status })).toBe(status);
});

it('never waits for somebody who only gets a copy, and does not count them', () => {
  const copy = { status: 'pending', kind: 'cc' } as const;
  for (const document of [...OPEN, ...OVER, 'completed'])
    expect(signerStanding(document, copy)).toBe('copy');
  const signers: Pick<EsignSigner, 'status' | 'kind'>[] = [
    { status: 'signed' },
    { status: 'signed', kind: 'witness' },
    copy,
  ];
  expect(whoSigns(signers)).toEqual(signers.slice(0, 2));
  // The client's file said "2 of 3" about a finished document.
  expect(calculateSigningProgress({ signers } as unknown as EsignEnvelope)).toMatchObject({
    totalSigners: 2,
    signedCount: 2,
    isComplete: true,
  });
});

it.each([
  ['sent', true],
  ['partially_signed', true],
  ['expired', true],
  ['draft', false],
  ['completed', false],
  ['declined', false],
  ['voided', false],
])('a day of expiry means something for "%s": %s', (document, matters) => {
  expect(expiryMatters(document)).toBe(matters);
});
