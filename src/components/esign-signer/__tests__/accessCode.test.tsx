/**
 * What both signing pages say of a document's access code. Staff who choose a
 * client as the signer get that client's own number filled in, and the client
 * learns only here that this is what they are asked for.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ESignOtpCard } from '../../../site/sections/ESignVerify';
import { OtpVerificationStep } from '../OtpVerificationStep';
import type { SignerSessionData } from '../types';

afterEach(cleanup);

function ask(
  Page: typeof OtpVerificationStep | typeof ESignOtpCard,
  access_code_hint?: SignerSessionData['access_code_hint'],
) {
  const sessionData: SignerSessionData = {
    envelope_id: 'e1',
    envelope_title: 'Mandate',
    signer_id: 's1',
    signer_name: 'Ann',
    signer_email: 'ann@example.test',
    signer_status: 'sent',
    otp_required: false,
    access_code_required: true,
    access_code_hint,
    document_url: '',
    page_count: 1,
    fields: [],
  };
  const calls = { onVerified: vi.fn(), verifyOtp: vi.fn(), resendOtp: vi.fn() };
  render(<Page token="session" sessionData={sessionData} {...calls} />);
}

const helpOf = (field: HTMLElement) =>
  document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent;

describe.each([
  ['the live page', OtpVerificationStep],
  ['the Navigator page', ESignOtpCard],
])('the access code on %s', (_name, Page) => {
  it('asks for the client’s ID number, which they can see while they type it', () => {
    ask(Page, 'id_number');
    const field = screen.getByLabelText('Your ID number');
    expect(field.getAttribute('type')).toBe('text');
    expect(field.getAttribute('inputmode')).toBe('numeric');
    expect(helpOf(field)).toMatch(/number on your client file/);
  });

  it('asks for a passport number with the letters of a keyboard', () => {
    ask(Page, 'passport_number');
    const field = screen.getByLabelText('Your passport number');
    expect(field.getAttribute('inputmode')).toBeNull();
    expect(helpOf(field)).toMatch(/number on your client file/);
  });

  it.each([null, undefined])('says who has a code that staff made up (%s)', (hint) => {
    ask(Page, hint);
    const field = screen.getByLabelText('Document access code');
    expect(field.getAttribute('type')).toBe('password');
    expect(helpOf(field)).toMatch(/ask them for it/);
  });
});
