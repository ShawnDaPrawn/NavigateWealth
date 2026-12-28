/**
 * The quote funnel files two submissions for one person: the enquiry from the
 * contact step, then the full form. Finishing the second closes the first, so
 * the firm does not follow up on an enquiry that is already answered.
 *
 * The real submissions service runs here, so the id the pages send back has to
 * be one the Submissions Manager knows.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quote-request-two-stages.contract.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => true),
  getFooterSettings: async () => ({}),
  createEmailTemplate: (body: string) => body,
}));
vi.mock('../contact-pdf-generator.ts', () => ({ generateContactPdf: () => 'cGRm' }));

const app = (await import('../quote-request-routes.ts')).default;

async function submit(overrides: Record<string, unknown>, status = 200) {
  const res = await app.request('/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      firstName: 'Zora',
      lastName: 'Example',
      email: 'zora@example.com',
      phone: '0820000000',
      service: 'risk-management',
      ...overrides,
    }),
  });
  expect(res.status).toBe(status);
  return (await res.json()) as { submissionEntryId: string };
}

const entry = (id: string) => kvStore.get(`submission:${id}`) as Record<string, unknown>;

beforeEach(() => kvStore.clear());

describe('finishing the full quote form', () => {
  it('closes the enquiry it came from and keeps what staff wrote on it', async () => {
    const first = await submit({ stage: 'initial' });
    kvStore.set(`submission:${first.submissionEntryId}`, {
      ...entry(first.submissionEntryId),
      notes: 'Phoned on Monday, call back after five.',
    });

    const full = await submit({ stage: 'full', parentSubmissionId: first.submissionEntryId });

    const enquiry = entry(first.submissionEntryId);
    expect(enquiry.status).toBe('completed');
    expect(enquiry.notes).toContain('Phoned on Monday, call back after five.');
    expect(enquiry.notes).toContain(full.submissionEntryId);
    expect(entry(full.submissionEntryId).status).toBe('new');
  });

  it("leaves another person's enquiry alone", async () => {
    const theirs = await submit({ stage: 'initial', email: 'someone.else@example.com' });

    await submit({ stage: 'full', parentSubmissionId: theirs.submissionEntryId });

    expect(entry(theirs.submissionEntryId)).toMatchObject({ status: 'new' });
    expect(entry(theirs.submissionEntryId).notes).toBeUndefined();
  });

  it('is possible for each of the five quotes a person may ask for in an hour', async () => {
    for (let quote = 1; quote <= 5; quote++) {
      const { submissionEntryId } = await submit({ stage: 'initial' });
      await submit({ stage: 'full', parentSubmissionId: submissionEntryId });
    }

    // Both halves have a limit of their own.
    await submit({ stage: 'initial' }, 429);
    await submit({ stage: 'full' }, 429);
  });
});
