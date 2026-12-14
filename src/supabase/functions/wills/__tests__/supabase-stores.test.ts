/**
 * What the will builder asks the database for when it keeps unfinished
 * answers, lists a person's wills and starts a draft, and what it makes of
 * the answers.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { message: string; code?: string } | null };
type Step = [string, ...unknown[]];

const database = vi.hoisted(() => ({
  answer: { data: null, error: null } as Answer,
  queries: [] as Array<{ table: string; steps: Step[] }>,
}));

vi.mock('../service-client.ts', () => ({
  serviceClient: () => ({
    from(table: string) {
      const steps: Step[] = [];
      database.queries.push({ table, steps });
      // Every step returns the same builder, and awaiting it at any point
      // gives the answer, as the real one does.
      const query: Record<string, unknown> = {
        then: (resolve: (answer: Answer) => unknown) => resolve(database.answer),
      };
      for (const method of [
        'select',
        'insert',
        'upsert',
        'delete',
        'eq',
        'order',
        'limit',
        'single',
        'maybeSingle',
      ]) {
        query[method] = (...args: unknown[]) => {
          steps.push([method, ...args]);
          return query;
        };
      }
      return query;
    },
  }),
}));

import { simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import { createSupabaseSavedAnswers } from '../saved-answers';
import { createSupabaseWillStore, DraftInProgressError, UnknownOwnerError } from '../store';

const USER = '11111111-1111-4111-8111-111111111111';
const ROW = {
  id: '00000000-0000-4000-8000-000000000001',
  user_id: USER,
  created_by: USER,
  status: 'drafting',
  answers: simpleWill(),
  assessment: { complexity: 'simple', canIssue: true, heldForReview: false, issues: [] },
  will: null,
  findings: null,
  failure: null,
  engine_version: 'test',
  model: 'test',
  created_at: '2026-12-12T08:00:00.000Z',
  updated_at: '2026-12-12T08:00:00.000Z',
  drafted_at: null,
  issued_at: null,
  issued_by: null,
  verification_code: null,
  pdf_sha256: null,
  pdf_path: null,
  pdf_bytes: null,
  pdf_pages: null,
};
const NEW_WILL = {
  userId: USER,
  createdBy: USER,
  answers: simpleWill(),
  assessment: { complexity: 'simple' as const, canIssue: true, heldForReview: false, issues: [] },
  engineVersion: 'test',
  model: 'test',
};

const only = () => {
  expect(database.queries).toHaveLength(1);
  return database.queries[0];
};

beforeEach(() => {
  database.queries.length = 0;
  database.answer = { data: null, error: null };
});

describe('unfinished answers in the database', () => {
  const saved = () => createSupabaseSavedAnswers();

  it('reads one person’s row', async () => {
    database.answer = {
      data: { answers: { schemaVersion: 1 }, updated_at: '2026-12-12T08:00:00.000Z' },
      error: null,
    };

    expect(await saved().get(USER)).toEqual({
      answers: { schemaVersion: 1 },
      updatedAt: '2026-12-12T08:00:00.000Z',
    });
    expect(only().table).toBe('will_questionnaires');
    expect(only().steps).toEqual([
      ['select', 'answers, updated_at'],
      ['eq', 'user_id', USER],
      ['maybeSingle'],
    ]);
  });

  it('has nothing for a person with no row', async () => {
    expect(await saved().get(USER)).toBeNull();
  });

  it('writes one row for each person, replacing the one that was there', async () => {
    const kept = await saved().save(USER, { schemaVersion: 1, step: 'family' });

    const [method, row, options] = only().steps[0];
    expect(method).toBe('upsert');
    expect(row).toEqual({
      user_id: USER,
      answers: { schemaVersion: 1, step: 'family' },
      updated_at: kept.updatedAt,
    });
    expect(options).toEqual({ onConflict: 'user_id' });
    expect(Number.isNaN(Date.parse(kept.updatedAt))).toBe(false);
  });

  it('removes one person’s row, and only theirs', async () => {
    await saved().clear(USER);

    expect(only().steps).toEqual([['delete'], ['eq', 'user_id', USER]]);
  });

  it.each([
    ['get', () => saved().get(USER)],
    ['save', () => saved().save(USER, { schemaVersion: 1 })],
    ['clear', () => saved().clear(USER)],
  ])('throws when the database refuses a %s', async (_what, call) => {
    database.answer = { data: null, error: { message: 'permission denied', code: '42501' } };

    await expect(call()).rejects.toThrow('permission denied');
  });
});

describe('a person’s wills in the database', () => {
  const store = () => createSupabaseWillStore();

  it('lists one person’s wills, newest first, up to the number asked for', async () => {
    database.answer = { data: [ROW], error: null };

    const wills = await store().listFor(USER, 20);

    expect(wills.map((will) => [will.id, will.userId, will.status])).toEqual([
      [ROW.id, USER, 'drafting'],
    ]);
    expect(only().table).toBe('wills');
    expect(only().steps).toEqual([
      ['select'],
      ['eq', 'user_id', USER],
      ['order', 'created_at', { ascending: false }],
      ['limit', 20],
    ]);
  });

  it('lists the wills held for an adviser, every person’s, drafted longest ago first', async () => {
    database.answer = { data: [{ ...ROW, status: 'held_for_review' }], error: null };

    const wills = await store().listHeld(100);

    expect(wills.map((will) => [will.id, will.status])).toEqual([[ROW.id, 'held_for_review']]);
    expect(only().table).toBe('wills');
    expect(only().steps).toEqual([
      ['select'],
      ['eq', 'status', 'held_for_review'],
      ['order', 'drafted_at', { ascending: true }],
      ['limit', 100],
    ]);
  });

  it('finds the will being drafted for a person, if one is', async () => {
    database.answer = { data: [ROW], error: null };
    expect((await store().draftingFor(USER))?.id).toBe(ROW.id);
    expect(only().steps).toEqual([
      ['select'],
      ['eq', 'user_id', USER],
      ['eq', 'status', 'drafting'],
      ['limit', 1],
    ]);

    database.answer = { data: [], error: null };
    expect(await store().draftingFor(USER)).toBeNull();
  });

  it('throws when a list or a look cannot be read', async () => {
    database.answer = { data: null, error: { message: 'timeout' } };

    await expect(store().listFor(USER, 20)).rejects.toThrow('timeout');
    await expect(store().draftingFor(USER)).rejects.toThrow('timeout');
    await expect(store().listHeld(100)).rejects.toThrow('timeout');
  });

  it('says a draft is already running when the table refuses a second', async () => {
    database.answer = {
      data: null,
      error: { message: 'duplicate key value violates unique constraint', code: '23505' },
    };

    await expect(store().create(NEW_WILL)).rejects.toBeInstanceOf(DraftInProgressError);
  });

  it('still says the person has no account when that is what the table refused', async () => {
    database.answer = { data: null, error: { message: 'violates foreign key', code: '23503' } };

    await expect(store().create(NEW_WILL)).rejects.toBeInstanceOf(UnknownOwnerError);
  });

  it('gives back the row it wrote', async () => {
    database.answer = { data: ROW, error: null };

    expect(await store().create(NEW_WILL)).toMatchObject({ id: ROW.id, status: 'drafting' });
  });
});
