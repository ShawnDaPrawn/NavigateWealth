import { describe, expect, it } from 'vitest';
import { clientConsents } from '../clientConsents';

const none = { popia: false, fais: false, electronic: false, marketing: false };
const own = (consents: Record<string, string>) => ({
  complianceDeclarations: {
    consents: Object.fromEntries(
      Object.entries(consents).map(([name, status]) => [name, { status, recordedAt: '' }]),
    ),
  },
});

describe('what a client has agreed to', () => {
  it('is nothing where nobody wrote anything down', () => {
    for (const profile of [undefined, null, {}, { _applicationMeta: null, _termsConsent: 'yes' }]) {
      expect(clientConsents(profile)).toEqual(none);
    }
  });

  it('is found on the approved application, at the first sign-in, or on the one sent in', () => {
    expect(clientConsents({ _applicationMeta: { communicationConsent: true } })).toEqual({
      ...none,
      marketing: true,
    });
    expect(
      clientConsents({ _termsConsent: { popiaConsent: true, faisAcknowledged: true } }),
    ).toEqual({ ...none, popia: true, fais: true });
    expect(
      clientConsents({}, { popiaConsent: true, electronicCommunicationConsent: true }),
    ).toEqual({ ...none, popia: true, electronic: true });
  });

  it('is a plain yes only: another value on file is no consent', () => {
    expect(
      clientConsents({ _applicationMeta: { popiaConsent: 'true', communicationConsent: 1 } }),
    ).toEqual(none);
  });

  it("is the client's own answer before all others, whichever it is", () => {
    const before = {
      _applicationMeta: { communicationConsent: true, electronicCommunicationConsent: true },
    };
    const sentIn = { popiaConsent: true };
    expect(
      clientConsents({ ...before, ...own({ marketing: 'declined', dataProcessing: '' }) }, sentIn),
    ).toEqual({ ...none, popia: true, electronic: true });
    expect(clientConsents({ ...own({ marketing: 'granted' }) })).toEqual({
      ...none,
      marketing: true,
    });
    expect(
      clientConsents({ ...before, ...own({ electronicDelivery: 'declined' }) }, sentIn),
    ).toEqual({ ...none, popia: true, marketing: true });
  });
});
