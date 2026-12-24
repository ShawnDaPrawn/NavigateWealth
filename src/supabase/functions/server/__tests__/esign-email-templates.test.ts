/**
 * Every e-sign email is the shared layout, with the admin's footer and wording.
 * Until 2026-12-24 five staff notices were hand-built HTML outside the layout,
 * and the signature request ignored the admin's template.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = {
    env: { get: (name: string) => (name === 'SENDGRID_API_KEY' ? 'test-key' : undefined) },
  };
});
vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
}));

import * as emails from '../esign-email-templates.ts';
import { sendRecallNotification, sendSigningReminder } from '../email-senders-esign.ts';

const EVIL = '<img src=x onerror=alert(1)>';
const AT = '2026-12-24T12:05:00.000Z';

const build = (name: string) => ({
  invite: () =>
    emails.createSigningInviteEmail({
      signerName: name,
      envelopeTitle: name,
      senderName: name,
      signingLink: 'https://www.navigatewealth.co/sign?token=abc',
      message: name,
    }),
  reminder: () =>
    emails.createSigningReminderEmail({
      signerName: name,
      envelopeTitle: name,
      signingLink: 'https://www.navigatewealth.co/sign?token=abc',
    }),
  code: () =>
    emails.createOTPEmail({
      signerName: name,
      otp: '123456',
      envelopeTitle: name,
      expiresInMinutes: 10,
    }),
  recalled: () => emails.createRecallEmail({ signerName: name, envelopeTitle: name }),
  signerComplete: () =>
    emails.createSigningCompleteEmail({
      signerName: name,
      envelopeTitle: name,
      signedAt: AT,
      certificateAvailable: true,
    }),
  senderComplete: () =>
    emails.createEnvelopeCompleteEmail({
      senderName: name,
      envelopeTitle: name,
      completedAt: AT,
      signers: [{ name, signedAt: AT }],
      downloadLink: 'https://www.navigatewealth.co/portal',
    }),
  progress: () =>
    emails.createSigningProgressEmail({
      signerName: name,
      envelopeId: 'e1',
      envelopeTitle: name,
      signedCount: 1,
      totalSigners: 2,
      signingMode: 'sequential',
    }),
  declined: () =>
    emails.createDeclinedEmail({
      signerName: name,
      signerEmail: 'signer@example.com',
      envelopeId: 'e1',
      envelopeTitle: name,
      reason: name,
    }),
  expired: () =>
    emails.createEnvelopeExpiredEmail({
      senderName: name,
      envelopeId: 'e1',
      envelopeTitle: name,
      expiredAt: AT,
      signedCount: 1,
      totalSigners: 2,
      pendingSigners: name,
    }),
  stuck: () =>
    emails.createStuckEnvelopeEmail({
      senderName: name,
      envelopeId: 'e1',
      envelopeTitle: name,
      days: 7,
      signerCount: 1,
    }),
  digest: () =>
    emails.createDigestEmail([{ event: 'signer.declined', envelopeTitle: name, queued_at: AT }]),
});

beforeEach(() => store.clear());
afterEach(() => vi.unstubAllGlobals());

describe('e-sign emails', () => {
  it.each(Object.keys(build('')) as Array<keyof ReturnType<typeof build>>)(
    '%s uses the shared layout, prints the saved footer and escapes what people typed',
    async (kind) => {
      store.set('email_footer_settings', { contactPhone: '+27 99 000 1111' });
      const { html } = await build(EVIL)[kind]();
      expect(html).toContain('nw-px nw-text nw-content'); // the layout's body cell
      expect(html).toContain('Authorised FSP 54606');
      expect(html).toContain('+27 99 000 1111');
      expect(html).not.toContain('<img');
      expect(html).not.toMatch(/\{\{/);
    },
  );

  it('words the signature request from the admin template', async () => {
    store.set('email_template:signature_request', {
      subject: 'Please sign {{ .DocumentName }}',
      title: 'Over to you',
      bodyHtml: '<p>From {{ .SenderName }}</p>',
      buttonUrl: '',
    });
    const mail = await build('Tom & Co $& Ltd').invite();
    expect(mail.subject).toBe('Please sign Tom & Co $& Ltd');
    expect(mail.html).toContain('Over to you');
    expect(mail.html).toContain('<p>From Tom &amp; Co $&amp; Ltd</p>');
    expect(mail.html).toContain('href="https://www.navigatewealth.co/sign?token=abc"');
  });

  it('gives times in South African time', async () => {
    expect((await build('A').signerComplete()).text).toContain('14:05');
  });

  it('sends reminders and recalls, and reports a refusal', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const to = { signerEmail: 'signer@example.com', signerName: 'Ann', envelopeTitle: 'Consent' };
    expect(await sendSigningReminder({ ...to, signingUrl: 'https://example.com/sign' })).toBe(true);
    expect(await sendRecallNotification({ ...to, reason: 'internal only' })).toBe(true);
    const [reminder, recall] = fetchMock.mock.calls.map(([, init]) => init.body);
    expect(reminder).toContain('Reminder: Signature Request for Consent');
    expect(reminder).toContain('https://example.com/sign');
    expect(recall).toContain('Signature Request Recalled: Consent');
    expect(recall).not.toContain('internal only');

    fetchMock.mockResolvedValueOnce(new Response('no', { status: 400 }));
    expect(await sendRecallNotification(to)).toBe(false);
  });

  it('are the only place e-sign code holds email markup', () => {
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const offenders = readdirSync(dir)
      .filter((f) => /^(esign-|email-senders-esign).*\.tsx?$/.test(f))
      .filter((f) => f !== 'esign-email-templates.ts')
      .filter((f) => {
        const source = readFileSync(join(dir, f), 'utf8');
        return /sendEmail\(/.test(source) && /<(div|p|table|h[1-6])[\s>]/.test(source);
      });
    expect(offenders).toEqual([]);
  });
});
