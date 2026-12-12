/**
 * What the will store makes of the database's answer when a will is issued:
 * written, refused, or no answer at all.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/store.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { message: string; code?: string } | null };

const database = vi.hoisted(() => ({
  answer: { data: [], error: null } as Answer,
  updates: [] as Array<{ values: Record<string, unknown>; where: Array<[string, unknown]> }>,
}));

vi.mock('../service-client.ts', () => ({
  serviceClient: () => ({
    from: () => ({
      update(values: Record<string, unknown>) {
        const where: Array<[string, unknown]> = [];
        database.updates.push({ values, where });
        const query = {
          eq(column: string, value: unknown) {
            where.push([column, value]);
            return query;
          },
          select: async () => database.answer,
        };
        return query;
      },
    }),
  }),
}));

import { createSupabaseWillStore, IssueUnconfirmedError } from '../store';

const ID = '00000000-0000-4000-8000-000000000001';
const RECORD = {
  code: 'NW-7K3M-Q9TD-X2HP',
  issuedBy: '11111111-1111-4111-8111-111111111111',
  sha256: 'ab'.repeat(32),
  path: 'owner/will/NW-7K3M-Q9TD-X2HP.pdf',
  bytes: 87_842,
  pages: 3,
};

const issue = () => createSupabaseWillStore().issue(ID, 'ready', RECORD);

beforeEach(() => {
  database.updates.length = 0;
});

describe('recording that a will was issued', () => {
  it('writes the record to the will, only while it is still in the state it was read in', async () => {
    database.answer = { data: [{ id: ID }], error: null };

    expect(await issue()).toBe('issued');
    expect(database.updates).toHaveLength(1);
    expect(database.updates[0].where).toEqual([
      ['id', ID],
      ['status', 'ready'],
    ]);
    expect(database.updates[0].values).toMatchObject({
      status: 'issued',
      verification_code: RECORD.code,
      pdf_sha256: RECORD.sha256,
      pdf_path: RECORD.path,
      pdf_bytes: RECORD.bytes,
      pdf_pages: RECORD.pages,
      issued_by: RECORD.issuedBy,
    });
  });

  it('says so when the will was no longer in that state', async () => {
    database.answer = { data: [], error: null };

    expect(await issue()).toBe('not_issuable');
  });

  it('says so when another will has the code', async () => {
    database.answer = { data: null, error: { message: 'duplicate key', code: '23505' } };

    expect(await issue()).toBe('code_taken');
  });

  it('throws an ordinary error when the database refused the record', async () => {
    database.answer = {
      data: null,
      error: { message: 'violates check constraint', code: '23514' },
    };

    const refused = await issue().catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(Error);
    expect(refused).not.toBeInstanceOf(IssueUnconfirmedError);
  });

  it.each([
    ['the request failed on the way', { message: 'TypeError: fetch failed', code: '' }],
    ['a gateway answered in place of the database', { message: '<html>504</html>' }],
  ])('cannot say whether the record was written when %s', async (_how, error) => {
    database.answer = { data: null, error };

    await expect(issue()).rejects.toBeInstanceOf(IssueUnconfirmedError);
  });
});
