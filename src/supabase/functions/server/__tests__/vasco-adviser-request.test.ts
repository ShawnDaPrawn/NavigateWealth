/**
 * The pure parts of "Ask my adviser to look at this": when the task falls
 * due, and what it says. The route contract covers the rest.
 */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  isEmailConfigured: () => false,
  getFooterSettings: async () => ({}),
  createEmailTemplate: (content: string) => content,
  sendEmail: async () => false,
}));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({}) }));

import { workingDaysAfter } from '../office-time.ts';
import { clientRecordUrl, describeRequest, taskUrl } from '../vasco-adviser-request.ts';

describe('when the task falls due', () => {
  it.each([
    ['a Monday', '2026-11-30T08:00:00Z', '2026-12-02'],
    ['a Thursday, over the weekend', '2026-12-03T08:00:00Z', '2026-12-07'],
    ['a Friday', '2026-12-04T08:00:00Z', '2026-12-08'],
    ['a Saturday', '2026-12-05T08:00:00Z', '2026-12-08'],
    ['a Sunday', '2026-12-06T08:00:00Z', '2026-12-08'],
  ])('gives two working days from %s', (_label, from, due) => {
    expect(workingDaysAfter(new Date(from), 2)).toBe(due);
  });

  it('counts from the South African date, not the UTC one', () => {
    // 23:30 UTC on Monday is already Tuesday in Johannesburg.
    expect(workingDaysAfter(new Date('2026-11-30T23:30:00Z'), 2)).toBe('2026-12-03');
  });
});

describe('what the task says', () => {
  const base = {
    clientName: 'Thandi Mokoena',
    clientId: 'client-1',
    at: new Date('2026-12-04T12:32:00Z'),
    question: "Am I covered if I can't work?",
    answer: 'You have R 35,000 a month of income protection.',
    note: null,
    assigned: true,
  };

  it('opens with who asked and when, in South African time', () => {
    expect(describeRequest(base)).toContain(
      'Thandi Mokoena pressed "Ask my adviser to look at this" on one of Vasco\'s answers in the client portal, on 4 December 2026 at 14:32.',
    );
  });

  it('carries the question, the answer and where to read the rest', () => {
    const text = describeRequest(base);

    expect(text).toContain("WHAT THEY ASKED VASCO\nAm I covered if I can't work?");
    expect(text).toContain('WHAT VASCO ANSWERED\nYou have R 35,000 a month of income protection.');
    expect(text).toContain(`Client record: ${clientRecordUrl('client-1')}`);
    expect(text).toContain('Ask Vasco tab');
  });

  it('puts the client’s note first when there is one, and leaves the heading out when not', () => {
    expect(describeRequest(base)).not.toContain('THEIR NOTE TO YOU');

    const text = describeRequest({ ...base, note: 'Call me after 5.' });
    expect(text.indexOf('THEIR NOTE TO YOU\nCall me after 5.')).toBeGreaterThan(0);
    expect(text.indexOf('THEIR NOTE TO YOU')).toBeLessThan(text.indexOf('WHAT THEY ASKED VASCO'));
  });

  it('says when nobody is assigned', () => {
    expect(describeRequest(base)).not.toContain('No adviser is assigned');
    expect(describeRequest({ ...base, assigned: false })).toContain(
      'No adviser is assigned to this client, so this task is unassigned.',
    );
  });

  it('says so rather than leaving a blank when no question was stored', () => {
    expect(describeRequest({ ...base, question: '' })).toContain(
      '(No question was stored with this answer.)',
    );
  });

  it('never outgrows the task’s description field, whatever the lengths', () => {
    const text = describeRequest({
      ...base,
      question: 'Why? '.repeat(1000),
      note: 'n'.repeat(1000),
      answer: 'a'.repeat(20_000),
    });

    expect(text.length).toBeLessThanOrEqual(5000);
    expect(text).toContain('[…shortened: the full answer is in their record]');
    expect(text.endsWith('Vasco explains what is on record and does not give advice.')).toBe(true);
  });

  it('describes Vasco as explaining, never advising', () => {
    expect(describeRequest(base)).toContain('does not give advice');
  });
});

describe('links', () => {
  it('address the admin app on the public site', () => {
    expect(clientRecordUrl('c 1')).toBe(
      'https://www.navigatewealth.co/admin?module=clients&clientId=c+1',
    );
    expect(taskUrl('t-1')).toBe('https://www.navigatewealth.co/admin?module=tasks&task=t-1');
  });
});
