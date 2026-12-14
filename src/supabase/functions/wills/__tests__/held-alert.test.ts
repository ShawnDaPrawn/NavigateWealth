/**
 * The email that tells someone a will is waiting for an adviser: who it goes
 * to, what it says and what it leaves out, and that it never fails a draft.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/held-alert.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
});
vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));
vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

import { assessWill, type WillAnswers } from '../../../../shared/wills/index';
import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import { PRACTICE, type Recipient } from '../../server/client-adviser-recipient';
import { createTellAdviser, heldWillEmail, heldWillUrl, type HeldWillEmail } from '../held-alert';
import type { StoredWill } from '../store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const WILL = '33333333-3333-4333-8333-333333333333';

const ADMIN_ADVISER: Recipient = {
  id: 'adviser-1',
  name: 'Sipho Dlamini',
  email: 'sipho@example.com',
  isAdmin: true,
};
const PLAIN_ADVISER: Recipient = { ...ADMIN_ADVISER, isAdmin: false };

/** A will the rules hold twice over: assets abroad, and a will in another country. */
function heldWill(change: (answers: WillAnswers) => void = () => {}): StoredWill {
  const answers = simpleWill();
  answers.testator.fullName = 'Lerato Mokoena';
  answers.circumstances.hasForeignAssets = true;
  answers.circumstances.hasForeignWill = true;
  change(answers);
  const assessment = assessWill(answers, TODAY);
  return {
    id: WILL,
    userId: CLIENT,
    createdBy: CLIENT,
    status: 'held_for_review',
    answers,
    assessment: {
      complexity: assessment.complexity,
      canIssue: assessment.canIssue,
      heldForReview: assessment.heldForReview,
      issues: assessment.issues,
    },
    will: null,
    findings: null,
    failure: null,
    engineVersion: 'test',
    model: 'test',
    createdAt: '2026-12-14T08:00:00Z',
    updatedAt: '2026-12-14T08:05:00Z',
    draftedAt: '2026-12-14T08:05:00Z',
    issue: null,
  };
}

const reviewTitles = (will: StoredWill) =>
  will.assessment.issues.filter((issue) => issue.severity === 'review').map((issue) => issue.title);

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('the held will’s page', () => {
  it('is the will in the Wills tab of AI Management', () => {
    expect(heldWillUrl(WILL)).toBe(
      `https://www.navigatewealth.co/admin?module=ai-management&tab=wills&will=${WILL}`,
    );
  });
});

describe('what the email says, and to whom', () => {
  it('goes to the client’s adviser when they can open the Wills tab', () => {
    const email = heldWillEmail(heldWill(), ADMIN_ADVISER);

    expect(email.to).toBe('sipho@example.com');
    expect(email.greeting).toBe('Hi Sipho,');
    expect(email.subject).toBe("Lerato Mokoena's will is waiting for an adviser");
    expect(email.buttonUrl).toBe(heldWillUrl(WILL));
    expect(email.text).toContain(heldWillUrl(WILL));
    expect(email.text).not.toContain('practice mailbox');
  });

  it('goes to the practice when the adviser cannot open the Wills tab, and says whose client it is', () => {
    const email = heldWillEmail(heldWill(), PLAIN_ADVISER);

    expect(email.to).toBe(PRACTICE.email);
    expect(email.greeting).toBe('Hi,');
    expect(email.text).toContain(
      'Their adviser, Sipho Dlamini, cannot open the Wills tab, so this came to the practice mailbox.',
    );
  });

  it('goes to the practice when nobody is assigned', () => {
    const email = heldWillEmail(heldWill(), PRACTICE);

    expect(email.to).toBe(PRACTICE.email);
    expect(email.text).toContain('No adviser is assigned to this client');
  });

  it('says how many things held the will, and not what they are', () => {
    const will = heldWill();
    const titles = reviewTitles(will);
    expect(titles.length).toBe(2);

    const email = heldWillEmail(will, ADMIN_ADVISER);

    expect(email.text).toContain('2 things in their answers need an adviser');
    for (const title of titles) {
      expect(email.text).not.toContain(title);
      expect(email.content).not.toContain(title);
    }
    expect(email.text).not.toContain('8001015009087');
  });

  it('says "one thing" for a single reason', () => {
    const will = heldWill((answers) => {
      answers.circumstances.hasForeignWill = false;
    });
    expect(reviewTitles(will)).toHaveLength(1);

    expect(heldWillEmail(will, ADMIN_ADVISER).text).toContain(
      'One thing in their answers needs an adviser',
    );
  });

  it('escapes the client’s name in the body', () => {
    const email = heldWillEmail(
      heldWill((answers) => {
        answers.testator.fullName = 'Lerato <b>Mokoena</b>';
      }),
      ADMIN_ADVISER,
    );

    expect(email.content).not.toContain('<b>');
    expect(email.content).toContain('&lt;b&gt;');
  });
});

describe('telling the adviser', () => {
  it('finds the adviser of the will’s owner and sends them the email', async () => {
    const sent: HeldWillEmail[] = [];
    const recipientFor = vi.fn(async () => ADMIN_ADVISER);
    const tell = createTellAdviser({
      recipientFor,
      send: async (email) => {
        sent.push(email);
        return true;
      },
    });

    await tell(heldWill());

    expect(recipientFor).toHaveBeenCalledWith(CLIENT);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('sipho@example.com');
  });

  it('tells the practice when the adviser cannot be looked up', async () => {
    const sent: HeldWillEmail[] = [];
    const tell = createTellAdviser({
      recipientFor: async () => {
        throw new Error('the store is away');
      },
      send: async (email) => {
        sent.push(email);
        return true;
      },
    });

    await tell(heldWill());

    expect(sent[0].to).toBe(PRACTICE.email);
  });

  it('never rejects, whether the email is refused or the sending throws', async () => {
    await expect(
      createTellAdviser({ recipientFor: async () => PRACTICE, send: async () => false })(
        heldWill(),
      ),
    ).resolves.toBeUndefined();
    await expect(
      createTellAdviser({
        recipientFor: async () => PRACTICE,
        send: async () => {
          throw new Error('the mail server is away');
        },
      })(heldWill()),
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it('sends nothing when email is not set up, and does not reject', async () => {
    await expect(
      createTellAdviser({ recipientFor: async () => PRACTICE })(heldWill()),
    ).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('was not emailed'));
  });
});
