import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  getSmsProviderStatus,
  sendInviteSms,
  sendOtpSms,
  sendReminderSms,
  toE164,
} from '../sms-service.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const send = vi.fn();
const signing = {
  to: '082 000 0000',
  signerName: 'Sam Lee',
  envelopeTitle: 'Plan',
  signingUrl: 'https://example.org/sign/test',
};
const to = '+27820000000';
let env: Record<string, string>;
beforeEach(() => {
  env = {};
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] } });
  vi.stubGlobal('fetch', send.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  [null, null],
  [' ', null],
  ['123', null],
  ['082-000-0000', to],
  ['27820000000', to],
  ['+27 (82) 000-0000', to],
  ['+27 082 000 0000', to],
  ['441234567890', '+441234567890'],
] as const)('normalises %s before delivery', (raw, expected) => {
  expect(toE164(raw)).toBe(expected);
});

it('does not claim delivery for an invalid recipient or unconfigured provider', async () => {
  expect(await sendInviteSms({ ...signing, to: 'bad' })).toMatchObject({
    success: false,
    delivered: false,
  });
  expect(await sendInviteSms(signing)).toMatchObject({ provider: 'noop', delivered: false });
  for (const provider of ['twilio', 'clickatell']) {
    env.SMS_PROVIDER = provider;
    expect(getSmsProviderStatus()).toEqual({ provider, configured: false });
    expect(await sendInviteSms(signing)).toMatchObject({ provider: 'noop', delivered: false });
  }
  expect(send).not.toHaveBeenCalled();
});

it('sends the configured expiry and normalised recipient in a Twilio form', async () => {
  env = {
    SMS_PROVIDER: 'Twilio',
    TWILIO_ACCOUNT_SID: 'test',
    TWILIO_AUTH_TOKEN: 'fixture',
    TWILIO_FROM_NUMBER: '+27000000000',
  };
  send.mockResolvedValueOnce(Response.json({ sid: 'test-id' }));
  expect(getSmsProviderStatus().configured).toBe(true);
  expect(
    await sendOtpSms({ to: signing.to, otp: '123456', expiresInMinutes: 5, envelopeTitle: 'Plan' }),
  ).toMatchObject({ provider: 'twilio', messageId: 'test-id', delivered: true });
  const body: URLSearchParams = send.mock.calls[0][1].body;
  expect(body.get('To')).toBe(to);
  expect(body.get('From')).toBe(env.TWILIO_FROM_NUMBER);
  expect(body.get('Body')).toContain('123456 is your code to sign "Plan". Expires in 5 min.');
});

it('preserves the signing link and pending age in a shortened reminder', async () => {
  env = { SMS_PROVIDER: 'clickatell', CLICKATELL_API_KEY: 'test' };
  send.mockResolvedValueOnce(Response.json({ messages: [{ apiMessageId: 'accepted' }] }));
  expect(getSmsProviderStatus().configured).toBe(true);
  expect(
    await sendReminderSms({ ...signing, envelopeTitle: 'A'.repeat(70), daysPending: 3 }),
  ).toMatchObject({ provider: 'clickatell', delivered: true, messageId: 'accepted' });
  expect(JSON.parse(send.mock.calls[0][1].body).messages).toEqual([
    {
      to,
      channel: 'sms',
      content:
        'Hi Sam, reminder to sign "' + 'A'.repeat(37) + '..." (pending 3d): ' + signing.signingUrl,
    },
  ]);
});

it.each(['twilio', 'clickatell'])(
  'reports a %s refusal or transport failure without retrying',
  async (provider) => {
    env = {
      SMS_PROVIDER: provider,
      CLICKATELL_API_KEY: 'test',
      TWILIO_ACCOUNT_SID: 'test',
      TWILIO_AUTH_TOKEN: 'fixture',
      TWILIO_FROM_NUMBER: '+27000000000',
    };
    send
      .mockResolvedValueOnce(new Response('internal detail', { status: 429 }))
      .mockRejectedValueOnce(new Error('offline'));
    const expected = { provider, success: false, delivered: false };
    expect(await sendOtpSms({ to, otp: '123456' })).toMatchObject({
      ...expected,
      error: expect.stringMatching(/429$/),
    });
    expect(await sendInviteSms(signing)).toMatchObject({ ...expected, error: 'offline' });
    expect(send).toHaveBeenCalledTimes(2);
  },
);
