// @vitest-environment node
import { expect, it } from 'vitest';
import { createSupabaseRecordStore } from '../record-store.ts';
import { sampleRecord } from '../../../../shared/advice-records/__tests__/sampleRecord.ts';

/** Answers every question to the table with this row. */
const tableWith = (row: object) => {
  const question: Record<string, unknown> = { maybeSingle: async () => ({ data: row }) };
  question.select = question.eq = () => question;
  return (() => ({ from: () => question })) as unknown as Parameters<
    typeof createSupabaseRecordStore
  >[0];
};

it('gives a record its envelope only in place of the one it was seen with', async () => {
  const asked: unknown[][] = [];
  const change: Record<string, unknown> = {
    select: async () => ({ data: asked.length > 2 ? [{ id: 'r1' }] : [] }),
  };
  change.eq = (...what: unknown[]) => (asked.push(['eq', ...what]), change);
  change.is = (...what: unknown[]) => (asked.push(['is', ...what]), change);
  const store = createSupabaseRecordStore((() => ({
    from: () => ({ update: () => change }),
  })) as unknown as Parameters<typeof createSupabaseRecordStore>[0]);
  expect(await store.sentIn('r1', 'new', null)).toBe(false);
  expect(await store.sentIn('r1', 'new', 'old')).toBe(true);
  expect(asked).toEqual([
    ...[
      ['eq', 'id', 'r1'],
      ['is', 'envelope_id', null],
    ],
    ...[
      ['eq', 'id', 'r1'],
      ['eq', 'envelope_id', 'old'],
    ],
  ]);
});

it('says whether there was a draft to delete', async () => {
  const answers = [[{ id: 'r1' }], []];
  const gone: Record<string, unknown> = { select: async () => ({ data: answers.shift() }) };
  const asked: unknown[][] = [];
  gone.eq = (...what: unknown[]) => (asked.push(what), gone);
  const store = createSupabaseRecordStore((() => ({
    from: () => ({ delete: () => gone }),
  })) as unknown as Parameters<typeof createSupabaseRecordStore>[0]);
  expect(await store.remove('r1')).toBe(true);
  expect(await store.remove('r1')).toBe(false);
  expect(asked.slice(0, 2)).toEqual([
    ['id', 'r1'],
    ['status', 'draft'],
  ]);
});

it('opens a record from before the assistant listed amounts to check', async () => {
  const { toCheck: _later, ...content } = sampleRecord().content;
  const store = createSupabaseRecordStore(tableWith({ id: 'r1', content }));
  expect((await store.get('r1'))?.content).toEqual({ ...content, toCheck: [] });
});
