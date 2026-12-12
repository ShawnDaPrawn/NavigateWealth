/**
 * The push kinds list: every kind's words are generic and every link stays in
 * the portal (GUIDELINES §23.4).
 *
 * Run: npx vitest run src/shared/notifications
 */
import { describe, expect, it } from 'vitest';

import {
  isPushKind,
  isPushPlatform,
  isSafePortalLink,
  PUSH_KINDS,
  pushKindLabel,
} from '../pushKinds';

describe('PUSH_KINDS', () => {
  it.each(Object.entries(PUSH_KINDS))(
    '%s links inside the portal and stays short',
    (_kind, info) => {
      expect(isSafePortalLink(info.link)).toBe(true);
      expect(info.title.length).toBeLessThanOrEqual(40);
      expect(info.body.length).toBeLessThanOrEqual(120);
      // No placeholders: a kind's words are fixed, never filled in.
      expect(`${info.title} ${info.body}`).not.toMatch(/[{}$%]/);
    },
  );
});

describe('isSafePortalLink', () => {
  it.each(['/dashboard', '/communication?tab=inbox', '/e-sign/abc'])('accepts %s', (link) => {
    expect(isSafePortalLink(link)).toBe(true);
  });

  it.each([
    'https://evil.example/',
    '//evil.example/',
    '/\\evil.example',
    'javascript:alert(1)',
    'dashboard',
    '/line\nbreak',
    '',
    null,
    `/${'a'.repeat(400)}`,
  ])('refuses %s', (link) => {
    expect(isSafePortalLink(link)).toBe(false);
  });
});

describe('guards', () => {
  it('know the kinds and platforms', () => {
    expect(isPushKind('test')).toBe(true);
    expect(isPushKind('toString')).toBe(false);
    expect(isPushPlatform('ios')).toBe(true);
    expect(isPushPlatform('windows')).toBe(false);
    expect(pushKindLabel('test')).toBe('Test notification');
    expect(pushKindLabel('retired_kind')).toBe('retired_kind');
  });
});
