/**
 * Reads that match more rows than the data API returns for one request.
 *
 * PostgREST cuts a response at the project's "Max rows" setting, 1,000 here,
 * with no error and nothing on the result to say so. Until December 2026 the
 * store asked once and believed the answer, so past the thousandth row the
 * nightly cleanup stopped seeing audit entries and the security statistics
 * stopped at events from March (docs/INCIDENTS.md, 2026-12-27). The stand-in
 * below cuts its answers the same way, so a read that forgets to page fails.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const MAX_ROWS = 1000;

type Row = { key: string; value: Record<string, unknown> };

const db = vi.hoisted(() => ({
  rows: [] as { key: string; value: Record<string, unknown> }[],
  requests: 0,
  /** Runs after each response, so a test can change the table between pages. */
  afterResponse: null as null | (() => void),
  failRequest: 0,
}));

vi.mock('../supabase-sdk.ts', () => {
  const query = () => {
    const filters: ((row: Row) => boolean)[] = [];
    let window: [number, number] = [0, Infinity];
    const chain = {
      select: () => chain,
      gte: (_: string, key: string) => (filters.push((row) => row.key >= key), chain),
      gt: (_: string, key: string) => (filters.push((row) => row.key > key), chain),
      lt: (_: string, key: string) => (filters.push((row) => row.key < key), chain),
      eq: (column: string, wanted: string) => {
        const field = column.replace('value->>', '');
        filters.push((row) => row.value[field] != null && String(row.value[field]) === wanted);
        return chain;
      },
      order: () => chain,
      range: (from: number, to: number) => ((window = [from, to]), chain),
      then: (resolve: (result: unknown) => unknown) => {
        db.requests++;
        if (db.requests === db.failRequest) {
          return Promise.resolve({ data: null, error: { message: 'statement timeout' } }).then(
            resolve,
          );
        }
        const matches = db.rows
          .filter((row) => filters.every((matches) => matches(row)))
          .sort((a, b) => (a.key < b.key ? -1 : 1));
        const data = matches.slice(window[0], window[1] + 1).slice(0, MAX_ROWS);
        db.afterResponse?.();
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return chain;
  };
  return { createClient: () => ({ from: query }) };
});

import { getByPrefix, getByPrefixWhereFieldEquals, listByPrefix } from '../kv_store.tsx';

const id = (n: number) => String(n).padStart(5, '0');
const seed = (count: number, value: (n: number) => Record<string, unknown> = (n) => ({ n })) => {
  db.rows = Array.from({ length: count }, (_, n) => ({ key: `log:${id(n)}`, value: value(n) }));
  // Neighbours on both sides, so a read that loses its bounds is caught too.
  db.rows.push({ key: 'lof:0', value: { n: -1 } }, { key: 'loh:0', value: { n: -1 } });
};
const numbers = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => ({ n: from + i }));

beforeEach(() => {
  Object.assign(db, { rows: [], requests: 0, afterResponse: null, failRequest: 0 });
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
});

describe('getByPrefix', () => {
  it.each([
    [0, 1],
    [999, 1],
    [1000, 2],
    [2500, 3],
  ])('returns all %i matches in key order, in %i requests', async (count, requests) => {
    seed(count);
    await expect(getByPrefix('log:')).resolves.toEqual(numbers(0, count));
    expect(db.requests).toBe(requests);
  });

  it('neither repeats nor skips a row when another is deleted between pages', async () => {
    seed(1500);
    db.afterResponse = () => {
      db.rows = db.rows.filter((row) => row.key !== `log:${id(0)}`);
    };
    // Row 0 was read before it went. Counting from the start would now miss 1000.
    await expect(getByPrefix('log:')).resolves.toEqual(numbers(0, 1500));
  });

  it('fails when a later page fails, so a partial answer never passes for a whole one', async () => {
    seed(1500);
    db.failRequest = 2;
    await expect(getByPrefix('log:')).rejects.toThrow('The data could not be read just now.');
  });
});

describe('getByPrefixWhereFieldEquals', () => {
  it('returns every match, however many rows it has to pass over', async () => {
    seed(3000, (n) => ({ n, status: n % 2 ? 'sent' : 'pending' }));
    const pending = await getByPrefixWhereFieldEquals('log:', 'status', 'pending');
    expect(pending).toHaveLength(1500);
    expect(pending.at(-1)).toEqual({ n: 2998, status: 'pending' });
  });
});

describe('listByPrefix', () => {
  it('meets a limit that takes more than one request, and stops there', async () => {
    seed(2500);
    const rows = await listByPrefix('log:', { limit: 1001 });
    expect(rows).toHaveLength(1001);
    expect(rows.at(-1)).toEqual({ key: `log:${id(1000)}`, value: { n: 1000 } });
  });

  it('returns every row for an infinite limit, from the offset or the key it is given', async () => {
    seed(2500);
    expect(await listByPrefix('log:', { limit: Infinity })).toHaveLength(2500);
    expect(await listByPrefix('log:', { limit: Infinity, offset: 1200 })).toHaveLength(1300);
    const after = await listByPrefix('log:', { limit: Infinity, startAfter: `log:${id(1199)}` });
    expect(after.map((row) => row.value)).toEqual(numbers(1200, 2500));
  });

  it('defaults to 100 rows', async () => {
    seed(300);
    expect(await listByPrefix('log:')).toHaveLength(100);
    expect(db.requests).toBe(1);
  });
});
