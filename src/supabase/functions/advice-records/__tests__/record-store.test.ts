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

it('opens a record from before the assistant listed amounts to check', async () => {
  const { toCheck: _later, ...content } = sampleRecord().content;
  const store = createSupabaseRecordStore(tableWith({ id: 'r1', content }));
  expect((await store.get('r1'))?.content).toEqual({ ...content, toCheck: [] });
});
