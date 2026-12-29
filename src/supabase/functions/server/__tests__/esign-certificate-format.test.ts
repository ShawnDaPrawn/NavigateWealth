import { expect, it } from 'vitest';
import {
  auditActor,
  auditDetail,
  describeDevice,
  pinChannels,
  signerIdentityRows,
  signerOf,
} from '../esign-certificate-format.ts';

it.each([
  ['Chrome/115.0 Edg/115.3 Windows', 'Edge 115 on Windows'],
  ['OPR/88.0 Linux', 'Opera 88 on Linux'],
  ['SamsungBrowser/19.1 Chrome/101 Android 12', 'Samsung Internet 19 on Android 12'],
  ['iPhone OS 17_2 CriOS/124.0 Safari/605', 'Chrome 124 on iPhone (iOS 17.2)'],
  ['iPad CPU OS 16_4 FxiOS/110.0', 'Firefox 110 on iPad (iPadOS 16.4)'],
  ['CrOS Firefox/88.2', 'Firefox 88 on ChromeOS'],
  ['Macintosh Version/17.2 Safari/605', 'Safari 17 on macOS'],
  ['Android', 'Android'],
  ['unrecognised', 'Unrecognised device'],
])('identifies the signing device from %s', (agent, label) => {
  expect(describeDevice(agent)).toBe(label);
});

it('distinguishes the sender, staff acting on their behalf and a witness', () => {
  const ctx = { senderName: 'Lee', senderUserId: 'staff-1', senderEmail: 'lee@example.org' };
  const signer = { name: 'Pat', kind: 'witness', order: 2, role: 'Attesting' };
  expect(
    auditActor({ actor_type: 'sender_user', actor_id: 'staff-2', actor_name: 'Kim' }, ctx),
  ).toEqual({ who: 'Kim', role: 'Navigate Wealth staff' });
  expect(auditActor({ email: ctx.senderEmail }, ctx)).toEqual({ who: 'Lee', role: 'Sender' });
  expect(auditActor({ actor_type: 'witness' }, { ...ctx, signer })).toEqual({
    who: 'Pat',
    role: 'Witness 2 · Attesting',
  });
  expect(auditActor({ actor_type: 'signer', email: 'other@example.org' }, ctx).role).toBe('Signer');
});

it('finds the signer of an event by id, and by an address only when one person has it', () => {
  const anna = { id: 's1', email: 'nel@example.org' };
  const ben = { id: 's2', email: 'Nel@example.org' };
  const kim = { id: 's3', email: 'kim@example.org' };
  const all = [anna, ben, kim];
  expect(signerOf({ actor_id: 's2', email: anna.email }, all)).toBe(ben);
  expect(signerOf({ metadata: { signerId: 's1' }, email: ben.email }, all)).toBe(anna);
  expect(signerOf({ email: 'KIM@example.org' }, all)).toBe(kim);
  // Older events carry no id. Which of the two it was cannot be said.
  expect(signerOf({ email: anna.email }, all)).toBeUndefined();
  expect(signerOf({ actor_id: 'staff-1' }, all)).toBeUndefined();
});

it.each([
  [{ channels: { email: true, sms: true } }, ['email', 'sms'], 'By email and SMS to Kim'],
  [{ channels: { email: true, sms: false } }, ['email'], 'By email to Kim'],
  [{ channels: { email: false, sms: false } }, [], 'Not delivered to Kim'],
  [{ channel: 'sms' }, ['sms'], 'By SMS to Kim'],
  [{ method: 'sms' }, ['sms'], 'By SMS to Kim'],
  [undefined, ['email'], 'By email to Kim'],
])('says how a one-time PIN went out: %j', (metadata, ways, line) => {
  expect(pinChannels(metadata)).toEqual(ways);
  expect(auditDetail({ action: 'otp_sent', actor_type: 'system', metadata }, 'Kim')).toBe(line);
});

it('records the channels and proof of consent without disclosing the entire mobile number', () => {
  const time = '2026-02-01T22:12:34Z';
  const rows = Object.fromEntries(
    signerIdentityRows({
      email: 'kim@example.org',
      phone: '+27 82 111 2222',
      sms_invite: true,
      requires_otp: true,
      otp_methods: ['WhatsApp', 'SMS'],
      otp_verified_at: time,
      consent_version: '3',
      consent_accepted_at: time,
      kba: { provider: 'Check', status: 'verified', reference: 'test' },
    }),
  );
  expect(rows.Mobile).toBe('+27 82 ••• 2222');
  expect(rows['One-time PIN']).toMatch(/WhatsApp and SMS .*verified 00:12.*SAST/);
  expect(rows.Consent).toMatch(/Version 3 .*accepted 00:12.*SAST/);
  expect(rows['Identity check']).toBe('Check · verified · ref test');
  expect(rows['Signing link']).toContain('email and SMS');
});

it('includes contextual details only for the relevant audit event', () => {
  expect(auditDetail({ action: 'declined', metadata: { reason: 'Incorrect name' } })).toBe(
    'Reason: Incorrect name',
  );
  expect(auditDetail({ action: 'kba_check', metadata: { status: 'verified' } })).toBe(
    'Result: verified',
  );
  expect(auditDetail({ action: 'reminder_sent' }, 'Kim')).toBe('To Kim');
  expect(auditDetail({ action: 'otp_resent', actor_type: 'system' }, 'Kim')).toBe(
    'By email to Kim',
  );
  expect(auditDetail({ action: 'recalled', metadata: { reason: 42 } })).toBe('');
});
