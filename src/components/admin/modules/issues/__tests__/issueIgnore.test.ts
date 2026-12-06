/**
 * issueIgnore — the rules that bring an ignored issue back.
 */
import { describe, expect, it } from 'vitest';
import {
  describeIgnoreRule,
  ignoreRuleOptions,
  ignoreRulePayload,
  initialIgnoreRule,
} from '../issueIgnore';

const NOW = Date.parse('2026-12-06T10:00:00.000Z');

describe('ignoreRulePayload', () => {
  it('sends both halves of a rule, null for the one not used', () => {
    expect(ignoreRulePayload('never', { occurrences: 40 }, NOW)).toEqual({
      ignoreUntilAt: null,
      ignoreUntilOccurrences: null,
    });
    expect(ignoreRulePayload('7d', { occurrences: 40 }, NOW)).toEqual({
      ignoreUntilAt: '2026-12-13T10:00:00.000Z',
      ignoreUntilOccurrences: null,
    });
    expect(ignoreRulePayload('30d', { occurrences: 40 }, NOW).ignoreUntilAt).toBe(
      '2027-01-05T10:00:00.000Z',
    );
  });

  it('counts further occurrences from where the issue is now', () => {
    expect(ignoreRulePayload('10x', { occurrences: 40 }, NOW)).toEqual({
      ignoreUntilAt: null,
      ignoreUntilOccurrences: 50,
    });
    expect(ignoreRulePayload('100x', { occurrences: 0 }, NOW).ignoreUntilOccurrences).toBe(101);
  });

  it('sends nothing to keep the rule an issue already has', () => {
    expect(ignoreRulePayload('keep', { occurrences: 40 }, NOW)).toEqual({});
  });
});

describe('ignoreRuleOptions', () => {
  it('offers a count only for errors caught while the app runs', () => {
    const values = (source: 'runtime-client' | 'audit') =>
      ignoreRuleOptions({ status: 'open', source, occurrences: 1 }).map((option) => option.value);
    expect(values('runtime-client')).toEqual(['never', '7d', '30d', '10x', '100x']);
    expect(values('audit')).toEqual(['never', '7d', '30d']);
  });

  it('offers to leave an ignored issue as it is, and says how that is', () => {
    const options = ignoreRuleOptions({
      status: 'ignored',
      source: 'runtime-client',
      occurrences: 40,
      ignoreUntilOccurrences: 1244,
    });
    expect(options[0]).toEqual({
      value: 'keep',
      label: 'As it is: until it has happened 1 244 times',
    });
    expect(initialIgnoreRule({ status: 'ignored' })).toBe('keep');
    expect(initialIgnoreRule({ status: 'open' })).toBe('never');
  });
});

describe('describeIgnoreRule', () => {
  it('reads each kind of rule', () => {
    expect(describeIgnoreRule({})).toBe('For good');
    expect(describeIgnoreRule({ ignoreUntilAt: '2026-12-13T10:00:00.000Z' })).toBe(
      'Until it happens after 13 Dec 2026',
    );
    expect(describeIgnoreRule({ ignoreUntilOccurrences: 50 })).toBe(
      'Until it has happened 50 times',
    );
  });
});
