/**
 * The rules a signer's text field is held to. They were checked inside the
 * text dialog's save and again in the in-place editor; the guided flow now
 * asks them too, so they are tested here once.
 */
import { describe, it, expect } from 'vitest';
import { checkFieldText, isoDateOf, typesInPlace } from '../fieldTextRules';

const text = (metadata?: Record<string, unknown>) => ({ type: 'text', metadata });

describe('typesInPlace', () => {
  it('types dates and plain free text on the page', () => {
    expect(typesInPlace({ type: 'date' })).toBe(true);
    expect(typesInPlace(text())).toBe(true);
    expect(typesInPlace(text({ format: 'free_text' }))).toBe(true);
    expect(typesInPlace(text({ format: 'plain', maxLength: 40 }))).toBe(true);
  });

  it('uses the dialog for anything with a rule to explain, and for other types', () => {
    expect(typesInPlace(text({ format: 'sa_id' }))).toBe(false);
    expect(typesInPlace(text({ format: 'email' }))).toBe(false);
    expect(typesInPlace(text({ minLength: 3 }))).toBe(false);
    expect(typesInPlace(text({ pattern: '^A' }))).toBe(false);
    for (const type of ['signature', 'initials', 'dropdown', 'checkbox', 'attachment']) {
      expect(typesInPlace({ type })).toBe(false);
    }
  });
});

describe('checkFieldText', () => {
  const fails = (metadata: Record<string, unknown>, raw: string) => {
    const result = checkFieldText(text(metadata), raw);
    return result.ok ? null : result.message;
  };

  it('keeps free text trimmed', () => {
    expect(checkFieldText(text(), '  Ann  ')).toEqual({ ok: true, value: 'Ann' });
  });

  it('checks length before format', () => {
    expect(fails({ format: 'email', minLength: 10 }, 'a@b.co')).toBe(
      'Please enter at least 10 characters.',
    );
    expect(fails({ maxLength: 3 }, 'four')).toBe('Please enter at most 3 characters.');
  });

  it('masks a valid SA ID and refuses one that fails the checksum', () => {
    expect(checkFieldText(text({ format: 'sa_id' }), '8001015009087')).toEqual({
      ok: true,
      value: '800101 5009 0 87',
    });
    expect(fails({ format: 'sa_id' }, '1234567890123')).toBe(
      'Please enter a valid 13-digit South African ID number.',
    );
  });

  it.each([
    ['number', '12.5', 'twelve', 'Please enter a valid number.'],
    ['email', 'ann@example.co', 'ann@', 'Please enter a valid email address.'],
    ['phone', '+27 (21) 555-0100', '555', 'Please enter a valid phone number.'],
    [
      'sa_mobile',
      '+27 82 123 4567',
      '082 123',
      'Please enter a valid SA mobile number, e.g. 082 123 4567 or +27 82 123 4567.',
    ],
    ['sa_postal_code', '7700', '770', 'Please enter a valid 4-digit South African postal code.'],
  ])('%s: passes %j, refuses %j', (format, good, bad, message) => {
    expect(fails({ format }, good)).toBeNull();
    expect(fails({ format }, bad)).toBe(message);
  });

  it('holds a custom pattern, and lets the signer through when the pattern is broken', () => {
    expect(fails({ format: 'custom_regex', pattern: '^NW-\\d+$' }, 'NW-12')).toBeNull();
    expect(fails({ format: 'custom_regex', pattern: '^NW-\\d+$' }, 'XX-12')).toBe(
      'The value does not match the required format.',
    );
    expect(fails({ format: 'custom_regex', pattern: '(' }, 'anything')).toBeNull();
  });
});

describe('isoDateOf', () => {
  it('gives a saved date back as a date input takes it', () => {
    expect(isoDateOf('21 Dec 2026')).toBe('2026-12-21');
    expect(isoDateOf('01 Jan 2027')).toBe('2027-01-01');
    expect(isoDateOf('2026-12-21')).toBe('2026-12-21');
  });

  it('is empty for nothing, or for what is not a date', () => {
    expect(isoDateOf('')).toBe('');
    expect(isoDateOf('not a date')).toBe('');
  });
});
