/**
 * inboundFilters — what a rule is, and which reports it matches.
 */
import { describe, expect, it } from 'vitest';
import { asInboundFilters, cleanInboundFilterInput, matchInboundFilter } from '../inboundFilters';

describe('cleanInboundFilterInput', () => {
  it('trims the text and keeps a note', () => {
    expect(
      cleanInboundFilterInput({ field: 'message', value: '  Widget bridge  ', note: ' x ' }),
    ).toEqual({ field: 'message', value: 'Widget bridge', note: 'x' });
  });

  it('refuses text too short to mean anything, text too long, and an unknown field', () => {
    expect(cleanInboundFilterInput({ field: 'message', value: 'abc' })).toBeNull();
    expect(cleanInboundFilterInput({ field: 'message', value: ' a  ' })).toBeNull();
    expect(cleanInboundFilterInput({ field: 'message', value: 'x'.repeat(201) })).toBeNull();
    expect(cleanInboundFilterInput({ field: 'stack', value: 'Widget bridge' })).toBeNull();
    expect(cleanInboundFilterInput({ field: 'message', value: 42 })).toBeNull();
    expect(cleanInboundFilterInput(null)).toBeNull();
  });
});

describe('asInboundFilters', () => {
  it('reads stored rules and leaves out anything that is not one', () => {
    expect(
      asInboundFilters([
        {
          id: 'a',
          field: 'page',
          value: '/legacy-widget',
          createdAt: '2026-12-06T10:00:00Z',
          dropped: '12',
          lastDroppedAt: '2026-12-06T11:00:00Z',
        },
        { id: 'b', field: 'page', value: 'no', createdAt: '2026-12-06T10:00:00Z' },
        { field: 'page', value: '/no-id', createdAt: '2026-12-06T10:00:00Z' },
        'nonsense',
      ]),
    ).toEqual([
      {
        id: 'a',
        field: 'page',
        value: '/legacy-widget',
        createdAt: '2026-12-06T10:00:00Z',
        dropped: 12,
        lastDroppedAt: '2026-12-06T11:00:00Z',
      },
    ]);
    expect(asInboundFilters(undefined)).toEqual([]);
  });
});

describe('matchInboundFilter', () => {
  const report = {
    message: 'Widget bridge is not available on this page.',
    href: 'https://www.navigatewealth.co/admin?module=calendar',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36',
  };
  const rule = (field: 'message' | 'page' | 'browser', value: string) => ({ field, value });

  it('looks for the text in its field, whatever the case', () => {
    expect(matchInboundFilter([rule('message', 'widget BRIDGE')], report)).toBeTruthy();
    expect(matchInboundFilter([rule('browser', 'chrome/126')], report)).toBeTruthy();
    expect(matchInboundFilter([rule('page', 'module=calendar')], report)).toBeTruthy();
  });

  it('does not look in the other fields', () => {
    expect(matchInboundFilter([rule('page', 'Widget bridge')], report)).toBeUndefined();
    expect(matchInboundFilter([rule('message', 'Chrome/126')], report)).toBeUndefined();
  });

  it('matches a page by its path, not by the name of the site', () => {
    expect(matchInboundFilter([rule('page', 'navigatewealth')], report)).toBeUndefined();
    expect(matchInboundFilter([rule('page', '/admin')], report)).toBeTruthy();
  });

  it('returns the first rule that matches, and none for a report with nothing to match', () => {
    const rules = [rule('message', 'not this one'), rule('message', 'not available')];
    expect(matchInboundFilter(rules, report)).toBe(rules[1]);
    expect(matchInboundFilter(rules, {})).toBeUndefined();
  });

  it('never applies a rule shorter than the screen would accept', () => {
    expect(matchInboundFilter([rule('message', 'e')], report)).toBeUndefined();
  });
});
