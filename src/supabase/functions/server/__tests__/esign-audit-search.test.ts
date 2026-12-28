import { beforeEach, expect, it, vi } from 'vitest';
import { searchAuditEvents } from '../esign-audit-search-service.ts';
import { EsignKeys } from '../esign-keys.ts';
import * as kv from '../kv_store.tsx';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

function event(
  id: string,
  envelopeId: string,
  action = 'signer_viewed',
  email = 'kim@example.org',
) {
  kvStore.set(EsignKeys.PREFIX_AUDIT + id, {
    id,
    envelope_id: envelopeId,
    action,
    email,
    at: '2026-01-0' + id + 'T00:00:00Z',
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  kvStore.set(EsignKeys.envelope('a'), { id: 'a', title: 'Contract', firm_id: 'one' });
  kvStore.set(EsignKeys.envelope('b'), { id: 'b', firm_id: 'two' });
  kvStore.set(EsignKeys.envelope('c'), { id: 'c', firm_id: 'one', deleted_at: '2026-01-05' });
  event('1', 'a');
  event('2', 'b');
  event('3', 'a');
  event('4', 'c');
  event('5', 'missing');
});

it('filters by firm and omits deleted and missing envelopes before limiting results', async () => {
  kvStore.set(EsignKeys.PREFIX_AUDIT + 'bad', { id: 'invalid' });
  expect(await searchAuditEvents({ firmId: 'one' })).toMatchObject({
    hits: [{ id: '3', envelope_title: 'Contract' }, { id: '1' }],
    total: 2,
    scanned: 5,
    truncated: false,
  });
  expect(await searchAuditEvents({ firmId: 'one', limit: 1 })).toMatchObject({
    hits: [{ id: '3' }],
    truncated: true,
  });
  // As many as asked for, and no more to find.
  expect(await searchAuditEvents({ firmId: 'one', limit: 2 })).toMatchObject({ truncated: false });
});

it('finds an event by the words staff read as well as by its code', async () => {
  event('6', 'a', 'viewed');
  event('7', 'a', 'soft_deleted');
  const found = async (action: string) =>
    (await searchAuditEvents({ firmId: 'one', action })).hits.map((hit) => hit.id);
  expect(await found('opened')).toEqual(['6']);
  expect(await found('Recovery bin')).toEqual(['7']);
  expect(await found('soft_deleted')).toEqual(['7']);
});

it('reads the documents of all events together, not one after another', async () => {
  await searchAuditEvents({ firmId: 'one' });
  expect(kv.get).not.toHaveBeenCalled();
  expect(kv.mget).toHaveBeenCalledOnce();
});

it('combines case-insensitive filters with an inclusive date interval', async () => {
  event('6', 'a', 'declined');
  event('7', 'a', 'signer_viewed', 'other@example.org');
  event('8', 'a');
  const filters = {
    firmId: 'one',
    envelopeId: 'a',
    signerEmail: ' KIM@example.org ',
    action: ' VIEWED ',
  };
  const results = await searchAuditEvents({ ...filters, from: '2026-01-03', to: '2026-01-03' });
  expect(results.hits.map((hit) => hit.id)).toEqual(['3']);
  expect((await searchAuditEvents({ ...filters, from: '2026-01-09' })).hits).toEqual([]);
});
