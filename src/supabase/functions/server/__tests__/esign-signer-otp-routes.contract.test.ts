// @vitest-environment node
// Keep the rate-limit middleware, token lookup, OTP lifecycle, email renderer
// and audit trail real. The provider calls and storage run in memory.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { EsignKeys } from '../esign-keys.ts';
import { storeOTP } from '../esign-otp.ts';
import app from '../esign-signer-otp-routes.ts';
import accessApp from '../esign-signer-access-routes.ts';

const { rpc, sendEmail, sendOtpSms } = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  return { rpc: vi.fn(), sendEmail: vi.fn(), sendOtpSms: vi.fn() };
});
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ rpc }) }));
vi.mock('../email-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../email-service.ts')>()),
  sendEmail,
}));
vi.mock('../sms-service.ts', () => ({ sendOtpSms }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const signer = {
  id: 'signer-1',
  envelope_id: 'env-1',
  name: 'Alex',
  email: 'alex@example.invalid',
  phone: '+12025550123',
  requires_otp: true,
  status: 'sent',
  sms_opt_in: false,
};
const signerKey = EsignKeys.PREFIX_SIGNER + signer.id;
const otpKey = `esign:otp:${signer.id}`;
const allow = {
  data: { allowed: true, remaining: 2, blocked: false, resetAt: Date.now() + 60000 },
};
const deny = { data: { allowed: false, remaining: 0, blocked: true, resetAt: Date.now() + 60000 } };

function post(action: 'verify' | 'resend', body: Record<string, unknown> = {}) {
  return request(app, `/signer/${action}-otp`, {
    method: 'POST',
    auth: false,
    body: { access_token: 'invite', ...body },
  });
}

function audit() {
  const ids = kvStore.get(EsignKeys.envelopeAudit(signer.envelope_id)) as string[] | undefined;
  return (ids ?? []).map((id) => kvStore.get(EsignKeys.PREFIX_AUDIT + id));
}

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  kvStore.set(EsignKeys.signerToken('invite'), signer.id);
  kvStore.set(signerKey, signer);
  kvStore.set(EsignKeys.envelope(signer.envelope_id), {
    id: signer.envelope_id,
    title: 'Advice record',
    status: 'sent',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  rpc.mockResolvedValue(allow);
  sendEmail.mockResolvedValue(true);
  sendOtpSms.mockResolvedValue({ delivered: true, provider: 'test', messageId: 'sms-1' });
});

describe('signing invitation verification', () => {
  it('requires both factors, consumes the code once and audits the correct signer', async () => {
    kvStore.set(signerKey, { ...signer, access_code: 'test-code' });
    await storeOTP(signer.id, '123456');
    expect((await post('verify')).status).toBe(400);
    expect((await post('verify', { otp: '123456' })).status).toBe(401);
    expect((await post('verify', { otp: '123456', access_code: 'wrong' })).status).toBe(401);
    expect((await post('verify', { otp: '654321', access_code: 'test-code' })).status).toBe(401);
    expect(audit()).toEqual([]);
    expect(kvStore.get(signerKey)).toMatchObject({ status: 'sent' });
    const body = { otp: '123456', access_code: 'test-code' };
    const res = await post('verify', body);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, verified: true });
    expect(kvStore.has(otpKey)).toBe(false);
    expect(kvStore.get(signerKey)).toMatchObject({
      status: 'viewed',
      otp_verified: true,
      otp_verified_at: expect.any(String),
    });
    expect((await post('verify', body)).status).toBe(401);
    expect(audit()).toMatchObject([
      { action: 'signer_status_changed', metadata: { from: 'sent', to: 'viewed' } },
      { action: 'otp_verified', actor_id: signer.id, envelope_id: signer.envelope_id },
    ]);
  });

  it('takes the client’s own number as they write it, and says which number a wrong one is not', async () => {
    kvStore.set('user_profile:client-1:personal_info', { idNumber: '8506155012089' });
    kvStore.set(signerKey, {
      ...signer,
      client_id: 'client-1',
      requires_otp: false,
      access_code: '8506155012089',
    });
    const wrong = await post('verify', { access_code: '8001015009087' });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error).toBe(
      'This is not the ID number on your client file. Please check it.',
    );
    expect((await post('verify', { access_code: '850615 5012 089' })).status).toBe(200);
  });

  it('tells the page which number is asked for, and never the number', async () => {
    const hint = async (over: Record<string, unknown>) => {
      const asked = { ...signer, client_id: 'client-1', requires_otp: false, ...over };
      kvStore.set(signerKey, asked);
      const res = await request(accessApp, '/signer/validate', {
        method: 'POST',
        auth: false,
        body: { access_token: 'invite' },
      });
      expect(res.status).toBe(200);
      const session = (await res.json()) as Record<string, unknown>;
      expect(session.missing_factors).toEqual(['access_code']);
      expect(JSON.stringify(session)).not.toContain(asked.access_code);
      return session.access_code_hint;
    };
    // The page opens also when the client's file cannot be read.
    expect(await hint({ access_code: '8506155012089' })).toBeNull();
    kvStore.set('user_profile:client-1:personal_info', {
      idNumber: '850615 5012 089',
      passportNumber: 'A1234567',
    });
    expect(await hint({ access_code: '8506155012089' })).toBe('id_number');
    expect(await hint({ access_code: 'a1234567' })).toBe('passport_number');
    expect(await hint({ access_code: 'NW-2026' })).toBeNull();
    expect(await hint({ access_code: '8506155012089', client_id: undefined })).toBeNull();
  });

  it('does not mind spaces, dashes or capitals in a code that the sender passed on', async () => {
    kvStore.set(signerKey, { ...signer, requires_otp: false, access_code: 'NW-Mandate 7' });
    const wrong = await post('verify', { access_code: 'NW-Mandate 8' });
    expect((await wrong.json()).error).toBe(
      'This is not the code the sender set. Please check it.',
    );
    expect((await post('verify', { access_code: 'nw mandate7' })).status).toBe(200);
    // Nothing is left of this one without its dashes: then it has to be exact.
    kvStore.set(signerKey, { ...signer, requires_otp: false, access_code: '---' });
    expect((await post('verify', { access_code: '-' })).status).toBe(401);
    expect((await post('verify', { access_code: '---' })).status).toBe(200);
  });

  it('discards an expired code without marking the document viewed', async () => {
    await storeOTP(signer.id, '123456');
    kvStore.set(otpKey, { ...(kvStore.get(otpKey) as object), expiresAt: '2000-01-01T00:00:00Z' });
    expect((await post('verify', { otp: '123456' })).status).toBe(401);
    expect(kvStore.has(otpKey)).toBe(false);
    expect(kvStore.get(signerKey)).toEqual(signer);
    expect(audit()).toEqual([]);
  });

  it.each(['verify', 'resend'] as const)(
    'rejects missing or unknown invitations on %s',
    async (action) => {
      expect((await post(action, { access_token: '' })).status).toBe(400);
      expect((await post(action, { access_token: 'unknown' })).status).toBe(404);
      expect(sendEmail).not.toHaveBeenCalled();
      expect(audit()).toEqual([]);
    },
  );

  it.each(['verify', 'resend'] as const)(
    'honours the signer-specific %s limit after the IP check',
    async (action) => {
      rpc.mockResolvedValueOnce(allow).mockResolvedValueOnce(deny);
      expect((await post(action, { otp: '123456' })).status).toBe(429);
      expect(rpc).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({
          p_identifier: signer.id,
          p_action: `esign_otp_${action}`,
        }),
      );
      expect(sendEmail).not.toHaveBeenCalled();
      expect(kvStore.get(signerKey)).toEqual(signer);
      expect(audit()).toEqual([]);
    },
  );
});

describe('signer code delivery', () => {
  it('sends to the registered email only unless the signer opted in to SMS', async () => {
    const res = await post('resend', { email: 'other@example.invalid', sms_opt_in: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ channels: { email: true, sms: false } });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: signer.email, subject: 'Verification Code: Advice record' }),
    );
    expect(sendOtpSms).not.toHaveBeenCalled();
    expect(audit()).toMatchObject([{ action: 'otp_resent', metadata: { channel: 'email' } }]);
  });

  it('sends one usable code via both channels, keeping it out of the response and audit log', async () => {
    kvStore.set(signerKey, { ...signer, sms_opt_in: true });
    const res = await post('resend');
    const data = await res.json();
    expect(data).toMatchObject({ success: true, channels: { email: true, sms: true } });
    const { otp, to } = sendOtpSms.mock.calls[0][0];
    expect(to).toBe(signer.phone);
    expect(otp).toMatch(/^\d{6}$/);
    expect(sendEmail.mock.calls[0][0].text).toContain(otp);
    expect(JSON.stringify(data)).not.toContain(otp);
    for (const event of audit()) expect(event).not.toHaveProperty('metadata.otp');
    expect(audit()).toMatchObject([
      { metadata: { channel: 'email' } },
      { metadata: { channel: 'sms', messageId: 'sms-1' } },
    ]);
    expect((await post('verify', { otp })).status).toBe(200);
  });

  it('reports successful email delivery if the optional SMS provider fails', async () => {
    kvStore.set(signerKey, { ...signer, sms_opt_in: true });
    sendOtpSms.mockRejectedValueOnce(new Error('provider unavailable'));
    const res = await post('resend');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ channels: { email: true, sms: false } });
    expect(audit()).toHaveLength(1);
  });

  it('does not promise delivery or audit a resend if email failed', async () => {
    kvStore.set(signerKey, { ...signer, sms_opt_in: true });
    sendEmail.mockResolvedValueOnce(false);
    expect((await post('resend')).status).toBe(500);
    expect(sendOtpSms).not.toHaveBeenCalled();
    expect(audit()).toEqual([]);
  });

  it('does not issue a code for a signer who needs none', async () => {
    kvStore.set(signerKey, { ...signer, requires_otp: false });
    expect((await post('resend')).status).toBe(400);
    expect(kvStore.has(otpKey)).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
