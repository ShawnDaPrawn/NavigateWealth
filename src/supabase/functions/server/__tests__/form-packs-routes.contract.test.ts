/**
 * form-packs-routes.ts — named sets of forms that open and download together.
 *
 * Pinned here:
 *   1. Only an admin lists, makes or deletes a pack.
 *   2. A pack keeps its forms in the order given, each once, at least two of
 *      them, under a trimmed name; another pack's name is refused with 409.
 *   3. Deleting reports a pack that is not there.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const store = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  truncated: false,
}));

vi.mock('../repositories/form-packs-repository.ts', () => {
  class FormPackNameTaken extends Error {
    readonly code = 'NAME_TAKEN';
  }
  return {
    FormPackNameTaken,
    listFormPacks: vi.fn(async () => ({ packs: store.rows, truncated: store.truncated })),
    insertFormPack: vi.fn(async (row: Record<string, unknown>) => {
      const name = String(row.name).toLowerCase();
      if (store.rows.some((r) => String(r.name).toLowerCase() === name)) {
        throw new FormPackNameTaken('taken');
      }
      const saved = {
        ...row,
        id: '5e2f3a4b-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
        created_at: '2026-12-20T08:00:00Z',
        updated_at: '2026-12-20T08:00:00Z',
      };
      store.rows.push(saved);
      return saved;
    }),
    deleteFormPack: vi.fn(async (id: string) => {
      const before = store.rows.length;
      store.rows = store.rows.filter((r) => r.id !== id);
      return store.rows.length < before;
    }),
  };
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin'],
    'FORBIDDEN_ADMIN',
  ),
}));

import app, { MAX_PACK_FORMS } from '../form-packs-routes.ts';
import { insertFormPack } from '../repositories/form-packs-repository.ts';

const ID = '5e2f3a4b-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const admin = { Authorization: 'Bearer t', 'Content-Type': 'application/json' };

function make(body: unknown, headers: Record<string, string> = admin) {
  return app.request('/', { method: 'POST', headers, body: JSON.stringify(body) });
}

beforeEach(() => {
  store.rows = [];
  store.truncated = false;
  vi.clearAllMocks();
});

describe('form packs routes', () => {
  it('are for admins only', async () => {
    const anon = { 'Content-Type': 'application/json' };
    const client = { ...admin, 'x-test-role': 'client' };
    expect((await app.request('/', { headers: anon })).status).toBe(401);
    expect((await app.request('/', { headers: client })).status).toBe(403);
    expect((await make({ name: 'P', formIds: ['a', 'b'] }, anon)).status).toBe(401);
    expect((await make({ name: 'P', formIds: ['a', 'b'] }, client)).status).toBe(403);
    expect((await app.request(`/${ID}`, { method: 'DELETE', headers: client })).status).toBe(403);
    expect(insertFormPack).not.toHaveBeenCalled();
  });

  it('keeps the forms in the order given, each once, under a trimmed name', async () => {
    const res = await make({
      name: '  New business Allan Gray ',
      formIds: ['consent', 'disclosure', 'consent', 'allan-gray'],
    });
    expect(res.status).toBe(201);
    expect((await res.json()).pack).toEqual({
      id: ID,
      name: 'New business Allan Gray',
      formIds: ['consent', 'disclosure', 'allan-gray'],
      createdAt: '2026-12-20T08:00:00Z',
      updatedAt: '2026-12-20T08:00:00Z',
    });
    expect(insertFormPack).toHaveBeenCalledWith({
      name: 'New business Allan Gray',
      form_ids: ['consent', 'disclosure', 'allan-gray'],
      created_by: 'test-user',
      updated_by: 'test-user',
    });
  });

  it('refuses a pack of fewer than two forms, too many, or no name', async () => {
    for (const body of [
      { name: 'One', formIds: ['a'] },
      { name: 'Twice', formIds: ['a', 'a'] },
      { name: 'Many', formIds: Array.from({ length: MAX_PACK_FORMS + 1 }, (_, i) => `f${i}`) },
      { name: '   ', formIds: ['a', 'b'] },
      { name: 'Blank id', formIds: ['a', ' '] },
      { formIds: ['a', 'b'] },
      null,
    ]) {
      expect((await make(body)).status).toBe(400);
    }
    expect(insertFormPack).not.toHaveBeenCalled();
  });

  it('refuses a name another pack has, whatever its case', async () => {
    expect((await make({ name: 'New business', formIds: ['a', 'b'] })).status).toBe(201);
    const res = await make({ name: 'NEW BUSINESS', formIds: ['c', 'd'] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'NAME_TAKEN' });
    expect(store.rows).toHaveLength(1);
  });

  it('lists the packs and says when the list stops short', async () => {
    await make({ name: 'New business', formIds: ['a', 'b'] });
    store.truncated = true;
    const res = await app.request('/', { headers: admin });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.truncated).toBe(true);
    expect(body.packs).toEqual([
      expect.objectContaining({ name: 'New business', formIds: ['a', 'b'] }),
    ]);
    expect(body.packs[0]).not.toHaveProperty('created_by');
  });

  it('deletes a pack, and says when there is none', async () => {
    await make({ name: 'New business', formIds: ['a', 'b'] });
    expect((await app.request(`/${ID}`, { method: 'DELETE', headers: admin })).status).toBe(200);
    expect(store.rows).toHaveLength(0);
    expect((await app.request(`/${ID}`, { method: 'DELETE', headers: admin })).status).toBe(404);
  });
});
