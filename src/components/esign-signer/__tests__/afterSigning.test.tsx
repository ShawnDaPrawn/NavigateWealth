/**
 * The page after the signature, in both designs. A signer whose co-signer still
 * had to sign read that the signed document had been emailed to them.
 */
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@/test/utils';
import { ESignComplete } from '@/site/sections/ESignComplete';
import { SigningCompletePage } from '../SigningCompletePage';
import type { SignerSessionData } from '../types';

const session = (envelope_complete: boolean) =>
  ({ envelope_title: 'Mandate', signer_name: 'Thandi', envelope_complete }) as SignerSessionData;

describe.each([
  ['the present design', ESignComplete],
  ['the earlier design', SigningCompletePage],
])('after signing, in %s', (_design, Page) => {
  const show = (sessionData: SignerSessionData | null) =>
    render(
      <MemoryRouter>
        <Page sessionData={sessionData} token="link" onClose={vi.fn()} />
      </MemoryRouter>,
    );

  it('promises the signed document for when everyone has signed', () => {
    for (const unfinished of [session(false), null]) {
      show(unfinished);
      expect(screen.getByText(/once everyone has signed/)).toBeTruthy();
      expect(screen.queryByText(/on its way/)).toBeNull();
      expect(screen.getByText(/If other signers are required/)).toBeTruthy();
      cleanup();
    }
  });

  it('says that it is on its way after the last signature', () => {
    show(session(true));
    expect(screen.getByText('The signed document is on its way to your email.')).toBeTruthy();
    expect(screen.getByText(/You were the last to sign/)).toBeTruthy();
    expect(screen.queryByText(/If other signers are required/)).toBeNull();
  });
});
