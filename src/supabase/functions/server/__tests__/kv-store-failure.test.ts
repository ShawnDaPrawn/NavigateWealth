// @vitest-environment node
/**
 * What `kv_store.tsx` says when the database does not do what it was asked.
 *
 * Most routes hand the message of an error on to the screen, and until December
 * 2026 that was Postgres's own: "duplicate key value violates unique constraint
 * "kv_store_…"", with the key in its details. A key can hold somebody's email
 * address, and nobody can do anything with the words. So the person gets a
 * sentence, and the log what an engineer needs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const THE_DATABASE = {
  message: 'duplicate key value violates unique constraint "kv_store_91ed8379_pkey"',
  code: '23505',
  details: 'Key (key)=(newsletter:someone@example.test) already exists.',
  hint: 'a hint',
};

vi.mock('../supabase-sdk.ts', () => {
  const chain: unknown = new Proxy(() => undefined, {
    get: (_target, name) =>
      name === 'then'
        ? (done: (answer: unknown) => unknown) =>
            Promise.resolve({ data: null, error: THE_DATABASE }).then(done)
        : () => chain,
  });
  return { createClient: () => chain };
});

const kv = await import('../kv_store.tsx');

const written: string[] = [];

beforeEach(() => {
  written.length = 0;
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.spyOn(console, 'error').mockImplementation((line: string) => void written.push(line));
});

const READ = 'The data could not be read just now. Please try again in a moment.';
const WRITE = 'The change could not be saved. Please try again in a moment.';

const everyRequest: [name: string, words: string, ask: () => Promise<unknown>][] = [
  ['get', READ, () => kv.get('a')],
  ['mget', READ, () => kv.mget(['a', 'b'])],
  ['getByPrefix', READ, () => kv.getByPrefix('a:')],
  ['listByPrefix', READ, () => kv.listByPrefix('a:')],
  ['getByPrefixWhereFieldEquals', READ, () => kv.getByPrefixWhereFieldEquals('a:', 'f', '1')],
  ['set', WRITE, () => kv.set('a', {})],
  ['mset', WRITE, () => kv.mset(['a'], [{}])],
  ['setIfAbsent', WRITE, () => kv.setIfAbsent('a', {})],
  ['setIfFieldEquals', WRITE, () => kv.setIfFieldEquals('a', {}, 'f', '1')],
  ['del', WRITE, () => kv.del('a')],
  ['mdel', WRITE, () => kv.mdel(['a'])],
  ['delIfFieldEquals', WRITE, () => kv.delIfFieldEquals('a', 'f', '1')],
  ['mdelUnlessFieldEquals', WRITE, () => kv.mdelUnlessFieldEquals(['a'], 'f', '1')],
  ['mdelUnchanged', WRITE, () => kv.mdelUnchanged([{ key: 'a', value: {} }])],
  ['takeFromLimits', WRITE, () => kv.takeFromLimits([{ key: 'a', most: 1, windowMs: 60_000 }])],
];

describe('a request the database did not answer', () => {
  it('is tried here for every function the store has', () => {
    const functions = Object.entries(kv).filter(([, value]) => typeof value === 'function');
    expect(everyRequest.map(([name]) => name).sort()).toEqual(functions.map(([n]) => n).sort());
  });

  it.each(everyRequest)('%s fails in words for a person', async (_name, words, ask) => {
    const error = await ask().then(
      () => null,
      (reason: Error) => reason,
    );
    expect(error?.message).toBe(words);
    // Nothing of the database's hangs on the error either: a caller that writes
    // the whole of it into an answer or a log would pass it on.
    expect(JSON.stringify({ ...error }) + String(error?.cause)).not.toContain('kv_store');
  });

  it.each(everyRequest)('%s says why in the log, without the row', async (_name, _words, ask) => {
    await ask().catch(() => undefined);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('violates unique constraint');
    expect(written[0]).toContain('23505');
    expect(written[0]).not.toContain('someone@example.test');
  });
});
