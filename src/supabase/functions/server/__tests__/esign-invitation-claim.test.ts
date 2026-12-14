import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { EsignKeys } from '../esign-keys.ts';
import { claimInvitation, INVITE_LEASE_MS } from '../repositories/esign-documents-repository.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

const key = EsignKeys.envelope('one');
const fields = {
  signing_mode: 'sequential',
  consent_version: '1',
  sent_at: '2026-01-01T00:00:00.000Z',
  expires_at: '2026-01-11T00:00:00.000Z',
} as const;
beforeEach(() => {
  vi.useFakeTimers();
  kvStore.clear();
  kvStore.set(key, { status: 'draft', title: 'Keep me' });
});
afterEach(() => {
  vi.useRealTimers();
});

it('isolates different drafts and only commits one transition to sent', async () => {
  const claim = (await claimInvitation('one'))!;
  expect(await claimInvitation('one')).toBeNull();
  expect(await claimInvitation('two')).not.toBeNull();
  const attempts = await Promise.all([claim.markSent(fields), claim.markSent(fields)]);
  expect(attempts.sort()).toEqual([false, true]);
  expect(kvStore.get(key)).toMatchObject({ ...fields, status: 'sent', title: 'Keep me' });
});

it('recovers an abandoned draft once and protects the new owner from late cleanup', async () => {
  const stale = (await claimInvitation('one'))!;
  vi.advanceTimersByTime(INVITE_LEASE_MS);
  const attempts = await Promise.all([claimInvitation('one'), claimInvitation('one')]);
  const winners = attempts.filter(Boolean);
  expect(winners).toHaveLength(1);
  expect(await stale.markSent(fields)).toBe(false);
  await stale.release();
  expect(await claimInvitation('one')).toBeNull();
  await winners[0]!.release();
  expect(await claimInvitation('one')).not.toBeNull();
});

it('refuses to send after a release or a change of status', async () => {
  const old = (await claimInvitation('one'))!;
  await old.release();
  const next = (await claimInvitation('one'))!;
  expect(await old.markSent(fields)).toBe(false);
  kvStore.set(key, { status: 'voided' });
  expect(await next.markSent(fields)).toBe(false);
  expect(kvStore.get(key)).toEqual({ status: 'voided' });
});
