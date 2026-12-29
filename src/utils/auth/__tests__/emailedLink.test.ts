import { describe, expect, it } from 'vitest';
import { beganByEmail, isPasswordPage } from '../emailedLink';

/** A token as the sign-in service makes it: base64url, without padding. */
const token = (claims: object) =>
  `h.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;

describe('beganByEmail', () => {
  it.each([
    ['an emailed link', { amr: [{ method: 'otp', timestamp: 1 }] }, true],
    ['an invitation', { amr: [{ method: 'invite' }] }, true],
    ['methods listed by name', { amr: ['recovery'] }, true],
    ['a password', { amr: [{ method: 'password', timestamp: 1 }] }, false],
    ['a password and a code', { amr: [{ method: 'password' }, { method: 'otp' }] }, false],
    ['a token that does not say', { sub: 'client-a' }, false],
    ['an empty list', { amr: [] }, false],
    // Characters that base64 and base64url write differently.
    ['a name with other letters', { amr: [{ method: 'otp' }], name: '~~~???>>>' }, true],
  ])('%s', (_what, claims, expected) => {
    expect(beganByEmail(token(claims))).toBe(expected);
  });

  it.each([undefined, '', 'nonsense', 'a.b.c'])('says no when it cannot read %s', (value) => {
    expect(beganByEmail(value)).toBe(false);
  });
});

describe('isPasswordPage', () => {
  it.each([
    ['/reset-password', true],
    ['/reset-password/', true],
    ['/auth/callback', true],
    ['/', false],
    ['/login', false],
    ['/reset-password-help', false],
  ])('%s: %s', (path, expected) => {
    expect(isPasswordPage(path)).toBe(expected);
  });
});
