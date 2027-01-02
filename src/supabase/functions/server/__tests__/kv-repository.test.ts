/**
 * Typed KV repository (Stage B: repositories/)
 * ====================================================================
 *
 * The behaviour worth pinning is the one the layer exists for: a bounded read
 * is the DEFAULT, and an unbounded namespace scan is a deliberate, attributable
 * act. `kv.getByPrefix` has no limit; `kv.listByPrefix` has
 * paginated all along and is barely used. If `list()` ever stops being bounded,
 * this layer is just indirection.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/kv-repository.test.ts
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
});

const store = new Map<string, unknown>();
const calls: string[] = [];

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (k: string) => {
    calls.push(`get:${k}`);
    return store.get(k) ?? null;
  }),
  set: vi.fn(async (k: string, v: unknown) => {
    calls.push(`set:${k}`);
    store.set(k, v);
  }),
  setIfFieldEquals: vi.fn(async (k: string, v: unknown, field: string, was: string | null) => {
    calls.push(`setIf:${k}:${field}=${was}`);
    const held = (store.get(k) as Record<string, unknown> | undefined)?.[field] ?? null;
    if (!store.has(k) || (held === null ? null : String(held)) !== was) return false;
    store.set(k, v);
    return true;
  }),
  setIfAbsent: vi.fn(async (k: string, v: unknown) => {
    calls.push(`setIfAbsent:${k}`);
    if (store.has(k)) return false;
    store.set(k, v);
    return true;
  }),
  del: vi.fn(async (k: string) => {
    calls.push(`del:${k}`);
    store.delete(k);
  }),
  mget: vi.fn(async (ks: string[]) => ks.map((k) => store.get(k) ?? null)),
  mset: vi.fn(async (ks: string[], vs: unknown[]) => {
    calls.push(`mset:${ks.join(',')}`);
    ks.forEach((k, i) => store.set(k, vs[i]));
  }),
  mdel: vi.fn(async (ks: string[]) => {
    calls.push(`mdel:${ks.join(',')}`);
    ks.forEach((k) => store.delete(k));
  }),
  mdelUnlessFieldEquals: vi.fn(async (ks: string[], field: string, protectedValue: string) => {
    calls.push(`mdelUnless:${ks.join(',')}`);
    return ks.filter((k) => {
      const row = store.get(k) as Record<string, unknown> | undefined;
      if (!row || row[field] == null || row[field] === protectedValue) return false;
      store.delete(k);
      return true;
    });
  }),
  getByPrefix: vi.fn(async (p: string) => {
    calls.push(`getByPrefix:${p}`);
    return [...store.entries()].filter(([k]) => k.startsWith(p)).map(([, v]) => v);
  }),
  listByPrefix: vi.fn(async (p: string, o?: { limit?: number; startAfter?: string }) => {
    calls.push(`listByPrefix:${p}:${o?.limit}`);
    let rows = [...store.entries()]
      .filter(([k]) => k.startsWith(p))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => ({ key, value }));
    if (o?.startAfter) rows = rows.filter((r) => r.key > o.startAfter!);
    return rows.slice(0, o?.limit ?? 100);
  }),
}));

const { createKvRepository, MAX_PAGE_SIZE } = await import('../repositories/kv-repository.ts');

interface Widget {
  id: string;
  name: string;
  savedAt?: string;
  seen?: boolean;
}
const repo = createKvRepository<Widget>('widgets:');

beforeEach(() => {
  store.clear();
  calls.length = 0;
});

describe('basic typed access', () => {
  it('round-trips a value under the namespaced key', async () => {
    await repo.put('w1', { id: 'w1', name: 'first' });
    expect(store.has('widgets:w1')).toBe(true);
    await expect(repo.get('w1')).resolves.toEqual({ id: 'w1', name: 'first' });
  });

  it('returns null rather than undefined for a missing id', async () => {
    await expect(repo.get('nope')).resolves.toBeNull();
  });

  it('putIfAbsent writes a new id and leaves an existing one alone', async () => {
    expect(await repo.putIfAbsent('a', { id: 'a', name: 'First' })).toBe(true);
    expect(await repo.putIfAbsent('a', { id: 'a', name: 'Second' })).toBe(false);

    expect(await repo.get('a')).toEqual({ id: 'a', name: 'First' });
    expect(calls.filter((call) => call === 'setIfAbsent:widgets:a')).toHaveLength(2);
  });

  it('removes by id', async () => {
    await repo.put('w1', { id: 'w1', name: 'x' });
    await repo.remove('w1');
    await expect(repo.get('w1')).resolves.toBeNull();
  });

  it('getMany preserves input order and pads misses with null', async () => {
    await repo.put('a', { id: 'a', name: 'A' });
    await repo.put('c', { id: 'c', name: 'C' });
    await expect(repo.getMany(['a', 'b', 'c'])).resolves.toEqual([
      { id: 'a', name: 'A' },
      null,
      { id: 'c', name: 'C' },
    ]);
  });

  it('getMany short-circuits on an empty list without touching the store', async () => {
    await expect(repo.getMany([])).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe('batched writes', () => {
  it('putMany writes every entry in one round-trip', async () => {
    await repo.putMany([
      ['a', { id: 'a', name: 'A' }],
      ['b', { id: 'b', name: 'B' }],
    ]);
    expect(calls).toEqual(['mset:widgets:a,widgets:b']);
    await expect(repo.getMany(['a', 'b'])).resolves.toEqual([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ]);
  });

  it('removeMany deletes every id in one round-trip', async () => {
    await repo.putMany([
      ['a', { id: 'a', name: 'A' }],
      ['b', { id: 'b', name: 'B' }],
    ]);
    calls.length = 0;
    await repo.removeMany(['a', 'b']);
    expect(calls).toEqual(['mdel:widgets:a,widgets:b']);
    expect(store.size).toBe(0);
  });

  it('removeManyUnless keeps guarded rows and returns the ids it removed, un-namespaced', async () => {
    await repo.putMany([
      ['a', { id: 'a', name: 'keep' }],
      ['b', { id: 'b', name: 'drop' }],
    ]);
    const removed = await repo.removeManyUnless(['a', 'b', 'missing'], {
      field: 'name',
      equals: 'keep',
    });
    expect(removed).toEqual(['b']);
    await expect(repo.get('a')).resolves.toEqual({ id: 'a', name: 'keep' });
  });

  it('the batch methods short-circuit on an empty list without touching the store', async () => {
    await repo.putMany([]);
    await repo.removeMany([]);
    await expect(repo.removeManyUnless([], { field: 'name', equals: 'x' })).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe('list() is bounded — the reason this layer exists', () => {
  beforeEach(async () => {
    for (let i = 0; i < 250; i += 1) {
      await repo.put(`w${String(i).padStart(3, '0')}`, { id: `w${i}`, name: `n${i}` });
    }
    calls.length = 0;
  });

  it('returns at most the default page size, not the whole namespace', async () => {
    const page = await repo.list();
    expect(page.items).toHaveLength(100);
    expect(page.nextCursor).not.toBeNull();
  });

  it('never calls the unbounded getByPrefix', async () => {
    await repo.list();
    expect(calls.some((c) => c.startsWith('getByPrefix'))).toBe(false);
  });

  it('walks the whole namespace via the cursor without a scan', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await repo.list({ limit: 60, startAfter: cursor ?? undefined });
      seen.push(...page.items.map((w) => w.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(250);
    expect(new Set(seen).size).toBe(250);
  });

  it('reports nextCursor null on the final page', async () => {
    const page = await repo.list({ limit: 1000 });
    expect(page.items).toHaveLength(250);
    expect(page.nextCursor).toBeNull();
  });

  it('clamps a caller trying to turn list() back into an unbounded scan', async () => {
    await repo.list({ limit: 10_000_000 });
    // limit+1 is requested so the cursor can be honest; the clamp is what matters.
    expect(calls.some((c) => c === `listByPrefix:widgets::${MAX_PAGE_SIZE + 1}`)).toBe(true);
  });
});

describe('listAll() makes an unbounded scan deliberate', () => {
  it('refuses to run without a stated reason', async () => {
    await expect(repo.listAll('')).rejects.toThrow(/requires a reason/);
  });

  it('returns the whole namespace when a reason is given', async () => {
    await repo.put('a', { id: 'a', name: 'A' });
    await repo.put('b', { id: 'b', name: 'B' });
    const all = await repo.listAll('test needs the full set');
    expect(all).toHaveLength(2);
  });
});

describe('change, when several people write to one record', () => {
  const see = (widget: Widget): Widget => ({ ...widget, seen: true, savedAt: 'seen' });
  /** `make`, with somebody else saving the record before its first answer is written. */
  const interrupted = (by: () => void) =>
    vi.fn(see).mockImplementationOnce((widget) => {
      by();
      return see(widget);
    });

  it('asks again with what somebody else left, and keeps it', async () => {
    await repo.put('w1', { id: 'w1', name: 'first', savedAt: 'one' });
    const make = interrupted(() =>
      store.set('widgets:w1', { id: 'w1', name: 'renamed', savedAt: 'two' }),
    );
    const now = { id: 'w1', name: 'renamed', savedAt: 'seen', seen: true };
    expect(await repo.change('w1', 'savedAt', make)).toEqual(now);
    expect(await repo.get('w1')).toEqual(now);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('knows a record that was never stamped from one that was stamped meanwhile', async () => {
    await repo.put('w1', { id: 'w1', name: 'first' });
    await repo.change('w1', 'savedAt', see);
    expect(calls).toContain('setIf:widgets:w1:savedAt=null');

    await repo.put('w2', { id: 'w2', name: 'first' });
    const make = interrupted(() =>
      store.set('widgets:w2', { id: 'w2', name: 'renamed', savedAt: 'two' }),
    );
    expect(await repo.change('w2', 'savedAt', make)).toMatchObject({ name: 'renamed' });
  });

  it('does not bring back what was deleted, nor make what was never there', async () => {
    await repo.put('w1', { id: 'w1', name: 'first', savedAt: 'one' });
    const make = interrupted(() => store.delete('widgets:w1'));
    expect(await repo.change('w1', 'savedAt', make)).toBeNull();
    expect(await repo.change('nope', 'savedAt', see)).toBeNull();
    expect(store.size).toBe(0);
  });

  it('writes nothing when there is nothing to change', async () => {
    await repo.put('w1', { id: 'w1', name: 'first', savedAt: 'one' });
    calls.length = 0;
    expect(await repo.change('w1', 'savedAt', () => null)).toMatchObject({ name: 'first' });
    expect(calls).toEqual(['get:widgets:w1']);
  });

  it('gives up, and says so, when it is never first', async () => {
    await repo.put('w1', { id: 'w1', name: 'first', savedAt: '0' });
    let saves = 0;
    const make = vi.fn((widget: Widget) => {
      store.set('widgets:w1', { id: 'w1', name: 'first', savedAt: String(++saves) });
      return see(widget);
    });
    await expect(repo.change('w1', 'savedAt', make)).rejects.toThrow('kept changing');
    expect(make).toHaveBeenCalledTimes(5);
    expect(await repo.get('w1')).not.toHaveProperty('seen');
  });
});
