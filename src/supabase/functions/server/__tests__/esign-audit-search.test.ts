import { beforeEach, expect, it, vi } from 'vitest';
import { searchAuditEvents } from '../esign-audit-search-service.ts';
import { EsignKeys } from '../esign-keys.ts';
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
  expect(await searchAuditEvents({ firmId: 'two', limit: 1 })).toMatchObject({
    hits: [{ id: '2' }],
    truncated: true,
  });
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
