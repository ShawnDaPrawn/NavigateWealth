/**
 * repositories/form-requests-repository.ts — the only code that touches
 * `public.form_requests`.
 *
 * Pinned here:
 *   1. An id that is not a UUID is never looked up.
 *   2. A submission is ONE update that only matches a link still `sent` and
 *      not past its date, so two tabs cannot both store answers and an
 *      expired link stores none.
 *   3. Nothing deletes a row, and the migration keeps it that way.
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
  let result: { data: unknown; error: unknown } = { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const name of ['from', 'insert', 'update', 'select', 'eq', 'gt', 'single', 'maybeSingle']) {
    builder[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return {
    calls,
    builder,
    answer(next: { data: unknown; error: unknown }) {
      result = next;
    },
  };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => db.builder }));
vi.mock('../repositories/kv-repository.ts', () => ({
  createKvRepository: () => ({ get: vi.fn(async () => null) }),
}));

import {
  findFormRequest,
  insertFormRequest,
  isFormRequestId,
  submitFormRequest,
} from '../repositories/form-requests-repository.ts';

const ID = '7d1f2a4e-0b3c-4d5e-8f60-123456789abc';

beforeEach(() => {
  db.calls.length = 0;
  db.answer({ data: null, error: null });
});

describe('form requests repository', () => {
  it('never looks up an id that is not a UUID', async () => {
    expect(isFormRequestId(ID)).toBe(true);
    expect(isFormRequestId('req_1')).toBe(false);
    expect(isFormRequestId(`${ID}' or 1=1`)).toBe(false);
    expect(await findFormRequest('../../etc')).toBeNull();
    expect(db.calls).toEqual([]);
  });

  it('reads one row by id', async () => {
    db.answer({ data: { id: ID }, error: null });
    expect(await findFormRequest(ID)).toEqual({ id: ID });
    expect(db.calls).toEqual([
      ['from', 'form_requests'],
      ['select', '*'],
      ['eq', 'id', ID],
      ['maybeSingle'],
    ]);
  });

  it('stores answers with one update that matches only an open link', async () => {
    db.answer({ data: [{ id: ID }], error: null });
    const at = '2026-12-16T10:00:00.000Z';
    expect(await submitFormRequest(ID, { a: 'x' }, at)).toBe(true);
    expect(db.calls).toEqual([
      ['from', 'form_requests'],
      ['update', { status: 'submitted', answers: { a: 'x' }, submitted_at: at }],
      ['eq', 'id', ID],
      ['eq', 'status', 'sent'],
      ['gt', 'expires_at', at],
      ['select', 'id'],
    ]);
    db.answer({ data: [], error: null });
    expect(await submitFormRequest(ID, { a: 'x' }, at)).toBe(false);
  });

  it('throws rather than reporting a failed write as done', async () => {
    db.answer({ data: null, error: { message: 'boom' } });
    await expect(submitFormRequest(ID, {}, 'now')).rejects.toThrow('Could not save the answers');
    await expect(findFormRequest(ID)).rejects.toThrow('Could not read the form request');
    await expect(
      insertFormRequest({
        resource_id: 'f',
        form_name: 'F',
        blocks: [],
        client_id: null,
        recipient_name: 'A',
        recipient_email: null,
        created_by: 'u',
        expires_at: 'later',
      }),
    ).rejects.toThrow('Could not save the form request');
  });

  it('has no delete, and the migration grants none', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(join(here, '../repositories/form-requests-repository.ts'), 'utf8');
    expect(source).not.toMatch(/\.delete\(/);
    const folder = join(here, '../../../../../supabase/migrations');
    const file = readdirSync(folder).find((name) => name.endsWith('_form_requests.sql'));
    const sql = readFileSync(join(folder, file!), 'utf8');
    expect(sql).toContain('grant select, insert, update on public.form_requests to service_role;');
    expect(sql).toContain(
      'revoke all on public.form_requests from public, anon, authenticated, service_role;',
    );
    expect(sql).toContain('alter table public.form_requests enable row level security;');
    expect(sql).toMatch(/raise exception 'form request % is %, and cannot change'/);
  });
});
