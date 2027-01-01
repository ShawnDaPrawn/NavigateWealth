// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { askVascoPath, matchDestinations, opensAskVasco, questionsFor } from '../askVasco';

describe('Ask Vasco from any page', () => {
  it('finds the pages a client’s words name', () => {
    expect(matchDestinations('tax certificates').map((d) => d.label)).toEqual(['Documents']);
    expect(matchDestinations('who are my beneficiaries')).toEqual([]);
    expect(matchDestinations('change my debit order').map((d) => d.label)).toContain(
      'Bank accounts',
    );
    expect(matchDestinations('budget').map((d) => d.path)).toEqual(['/profile?tab=budgeting']);
    expect(matchDestinations('password').map((d) => d.path)).toEqual(['/security']);
  });

  it('finds nothing for short or empty words', () => {
    expect(matchDestinations('')).toEqual([]);
    expect(matchDestinations('a an')).toEqual([]);
  });

  it('offers questions for the page the client is on', () => {
    expect(questionsFor('/products-services-dashboard')[0]).toBe(
      'Which policy pays if I cannot work?',
    );
    expect(questionsFor('/profile')).toContain('Is my budget on track?');
    expect(questionsFor('/somewhere-else').length).toBeGreaterThan(0);
  });

  it('hands the question to Vasco’s page, trimmed and capped', () => {
    expect(askVascoPath('  who gets paid if I die? ')).toBe(
      '/ai-advisor?ask=who%20gets%20paid%20if%20I%20die%3F',
    );
    const long = 'x'.repeat(600);
    expect(decodeURIComponent(askVascoPath(long).split('=')[1])).toHaveLength(500);
  });

  it('opens on "/" but not while the client is typing or holding a modifier', () => {
    const div = document.createElement('div');
    const input = document.createElement('input');
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    expect(opensAskVasco({ key: '/', target: div })).toBe(true);
    expect(opensAskVasco({ key: '/', target: input })).toBe(false);
    expect(opensAskVasco({ key: '/', target: editor })).toBe(false);
    expect(opensAskVasco({ key: '/', ctrlKey: true, target: div })).toBe(false);
    expect(opensAskVasco({ key: 'a', target: div })).toBe(false);
  });
});
