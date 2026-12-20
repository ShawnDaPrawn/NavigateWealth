/**
 * repositories/form-packs-repository.ts — the only code that touches
 * `public.form_packs`.
 *
 * Pinned here:
 *   1. The list is one bounded read by name, and says when it stopped short.
 *   2. A name another pack has comes back as FormPackNameTaken, not a 500.
 *   3. An id that is not a UUID is never changed or deleted, and a failed
 *      write throws.
 *   4. A change replaces the name and forms, stamps who made it and when, and
 *      reports a pack that is not there as null.
 *   5. The migration keeps the table to the Edge Function, RLS on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const db = vi.hoisted(() => {
  const calls: Array<[string, ...unknown[]]> = [];
  let result: { data: unknown; error: unknown; count?: number | null } = {
    data: null,
    error: null,
  };
  const builder: Record<string, unknown> = {};
  for (const name of [
    'from',
    'insert',
    'update',
    'delete',
    'select',
    'eq',
    'order',
    'limit',
    'single',
  ]) {
    builder[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return {
    calls,
    builder,
    answer(next: { data: unknown; error: unknown; count?: number | null }) {
      result = next;
    },
  };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => db.builder }));

import {
  countFormPacks,
  deleteFormPack,
  FORM_PACKS_LIMIT,
  FormPackNameTaken,
  insertFormPack,
  isFormPackId,
  listFormPacks,
  updateFormPack,
} from '../repositories/form-packs-repository.ts';

const ID = '5e2f3a4b-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const NEW = { name: 'New business', form_ids: ['a', 'b'], created_by: 'u', updated_by: 'u' };

beforeEach(() => {
  db.calls.length = 0;
  db.answer({ data: null, error: null });
});

describe('form packs repository', () => {
  it('reads the packs by name, one more than it returns', async () => {
    db.answer({ data: [{ id: ID }], error: null });
    expect(await listFormPacks()).toEqual({ packs: [{ id: ID }], truncated: false });
    expect(db.calls).toEqual([
      ['from', 'form_packs'],
      ['select', '*'],
      ['order', 'name', { ascending: true }],
      ['limit', FORM_PACKS_LIMIT + 1],
    ]);
    const many = Array.from({ length: FORM_PACKS_LIMIT + 1 }, (_, i) => ({ id: String(i) }));
    db.answer({ data: many, error: null });
    const read = await listFormPacks();
    expect(read.truncated).toBe(true);
    expect(read.packs).toHaveLength(FORM_PACKS_LIMIT);
  });

  it('counts the packs without reading them', async () => {
    db.answer({ data: null, error: null, count: 12 });
    expect(await countFormPacks()).toBe(12);
    expect(db.calls).toEqual([
      ['from', 'form_packs'],
      ['select', 'id', { count: 'exact', head: true }],
    ]);
    db.answer({ data: null, error: { message: 'boom' }, count: null });
    await expect(countFormPacks()).rejects.toThrow('Could not count the packs');
  });

  it('says when another pack has the name', async () => {
    db.answer({ data: null, error: { code: '23505', message: 'duplicate key' } });
    await expect(insertFormPack(NEW)).rejects.toBeInstanceOf(FormPackNameTaken);
    db.answer({ data: null, error: { code: '23514', message: 'check' } });
    await expect(insertFormPack(NEW)).rejects.toThrow('Could not save the pack');
  });

  it('changes a pack by id only, and says whether there was one', async () => {
    const change = { name: 'Renamed', form_ids: ['b', 'a'], updated_by: 'v' };
    expect(await updateFormPack('pack-1', change)).toBeNull();
    expect(db.calls).toEqual([]);

    vi.useFakeTimers({ now: new Date('2026-12-21T07:30:00Z') });
    try {
      db.answer({ data: [{ id: ID, name: 'Renamed' }], error: null });
      expect(await updateFormPack(ID, change)).toEqual({ id: ID, name: 'Renamed' });
    } finally {
      vi.useRealTimers();
    }
    expect(db.calls).toEqual([
      ['from', 'form_packs'],
      ['update', { ...change, updated_at: '2026-12-21T07:30:00.000Z' }],
      ['eq', 'id', ID],
      ['select', '*'],
    ]);
    db.answer({ data: [], error: null });
    expect(await updateFormPack(ID, change)).toBeNull();
    db.answer({ data: null, error: { code: '23505', message: 'duplicate key' } });
    await expect(updateFormPack(ID, change)).rejects.toBeInstanceOf(FormPackNameTaken);
    db.answer({ data: null, error: { message: 'boom' } });
    await expect(updateFormPack(ID, change)).rejects.toThrow('Could not save the pack');
  });

  it('deletes by id only, and says whether there was a pack', async () => {
    expect(isFormPackId(ID)).toBe(true);
    expect(isFormPackId(`${ID}' or 1=1`)).toBe(false);
    expect(await deleteFormPack('pack-1')).toBe(false);
    expect(db.calls).toEqual([]);

    db.answer({ data: [{ id: ID }], error: null });
    expect(await deleteFormPack(ID)).toBe(true);
    expect(db.calls).toEqual([
      ['from', 'form_packs'],
      ['delete'],
      ['eq', 'id', ID],
      ['select', 'id'],
    ]);
    db.answer({ data: [], error: null });
    expect(await deleteFormPack(ID)).toBe(false);
  });

  it('throws rather than reporting a failed read or delete as done', async () => {
    db.answer({ data: null, error: { message: 'boom' } });
    await expect(listFormPacks()).rejects.toThrow('Could not read the packs');
    await expect(deleteFormPack(ID)).rejects.toThrow('Could not delete the pack');
  });

  it('keeps the table to the Edge Function, RLS on, one name per pack', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const folder = join(here, '../../../../../supabase/migrations');
    const file = readdirSync(folder).find((name) => name.endsWith('_form_packs.sql'));
    const sql = readFileSync(join(folder, file!), 'utf8');
    expect(sql).toContain('alter table public.form_packs enable row level security;');
    expect(sql).toContain(
      'revoke all on public.form_packs from public, anon, authenticated, service_role;',
    );
    expect(sql).toContain(
      'grant select, insert, update, delete on public.form_packs to service_role;',
    );
    expect(sql).toContain('on public.form_packs (lower(name))');
    expect(sql).not.toMatch(/create policy/i);
  });
});
