/**
 * repositories/admin-audit-repository.ts — the only code that touches
 * `public.admin_audit_log`.
 *
 * Pinned here:
 *   1. Reads go through the database functions, with every filter passed as
 *      an argument and the page size bounded.
 *   2. NOTHING in the repository selects from, updates or deletes from the
 *      table directly. A direct select is the one query that could return a
 *      restricted entry; the table is append-only.
 *   3. The migration's three read functions each leave out restricted entries
 *      and entries made by clients, and the table refuses changes.
 *   4. Without SUPABASE_URL it is a silent no-op.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const envMap = vi.hoisted(() => new Map<string, string>());
vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => envMap.get(key) },
  };
});

const db = vi.hoisted(() => {
  const state = {
    insert: vi.fn(async (_row: unknown) => ({ error: null as unknown })),
    rpc: vi.fn(async (_fn: string, _args?: unknown) => ({
      data: [] as unknown[],
      error: null as unknown,
    })),
    tables: [] as string[],
  };
  return {
    state,
    client: {
      from: (table: string) => {
        state.tables.push(table);
        return { insert: state.insert };
      },
      rpc: state.rpc,
    },
  };
});
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => db.client }));

import {
  insertAuditRow,
  pageAuditRows,
  listAuditActors,
  __resetAdminAuditRepositoryForTests,
  type AuditInsertRow,
} from '../repositories/admin-audit-repository.ts';

const row: AuditInsertRow = {
  occurred_at: '2026-12-11T10:00:00.000Z',
  actor_id: 'u1',
  actor_type: 'staff',
  actor_role: 'admin',
  actor_name: 'Thandi Mokoena',
  category: 'security',
  action: 'x',
  summary: 'X',
  severity: 'info',
  entity_type: null,
  entity_id: null,
  metadata: null,
  route: null,
  request_id: null,
  restricted: true,
};

beforeEach(() => {
  envMap.clear();
  envMap.set('SUPABASE_URL', 'https://example.supabase.co');
  envMap.set('SUPABASE_SERVICE_ROLE_KEY', 'service-role');
  db.state.insert.mockClear();
  db.state.insert.mockResolvedValue({ error: null });
  db.state.rpc.mockClear();
  db.state.rpc.mockResolvedValue({ data: [], error: null });
  db.state.tables = [];
  __resetAdminAuditRepositoryForTests();
});

describe('writing', () => {
  it('inserts the row as given, restricted flag included', async () => {
    await insertAuditRow(row);
    expect(db.state.tables).toEqual(['admin_audit_log']);
    expect(db.state.insert).toHaveBeenCalledWith(row);
  });

  it('throws when the database refuses, so the service can log it', async () => {
    db.state.insert.mockResolvedValue({ error: { message: 'permission denied' } });
    await expect(insertAuditRow(row)).rejects.toThrow('permission denied');
  });

  it('is a no-op without a database to write to', async () => {
    envMap.clear();
    __resetAdminAuditRepositoryForTests();
    await insertAuditRow(row);
    expect(db.state.insert).not.toHaveBeenCalled();
    expect(await pageAuditRows({ limit: 50, offset: 0 })).toEqual({ rows: [], total: 0 });
    expect(await listAuditActors()).toEqual([]);
  });
});

describe('reading', () => {
  it('pages through admin_audit_page with every filter as an argument', async () => {
    db.state.rpc.mockResolvedValue({
      data: [{ id: 'r1', total_count: '1390' }],
      error: null,
    });
    const result = await pageAuditRows({
      search: '  100% _off  ',
      category: 'security',
      severity: 'warning',
      actorId: 'u1',
      entityType: 'article',
      entityId: 'art-1',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-12-01T00:00:00.000Z',
      limit: 50,
      offset: 100,
    });
    // The search is passed as text; the function escapes it. It is never
    // interpolated into a filter string here.
    expect(db.state.rpc).toHaveBeenCalledWith('admin_audit_page', {
      p_search: '100% _off',
      p_category: 'security',
      p_severity: 'warning',
      p_actor_id: 'u1',
      p_entity_type: 'article',
      p_entity_id: 'art-1',
      p_from: '2026-11-01T00:00:00.000Z',
      p_to: '2026-12-01T00:00:00.000Z',
      p_limit: 50,
      p_offset: 100,
    });
    expect(result.total).toBe(1390);
    expect(result.rows).toHaveLength(1);
    expect(db.state.tables).toEqual([]);
  });

  it('still says how many match when the page asked for is past the end', async () => {
    db.state.rpc
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [{ id: 'r1', total_count: 40 }], error: null });
    const result = await pageAuditRows({ category: 'security', limit: 50, offset: 50 });
    expect(result).toEqual({ rows: [], total: 40 });
    expect(db.state.rpc.mock.calls[1][1]).toMatchObject({
      p_category: 'security',
      p_limit: 1,
      p_offset: 0,
    });
  });

  it('does not ask twice when the first page is empty', async () => {
    db.state.rpc.mockResolvedValue({ data: [], error: null });
    expect(await pageAuditRows({ limit: 50, offset: 0 })).toEqual({ rows: [], total: 0 });
    expect(db.state.rpc).toHaveBeenCalledTimes(1);
  });

  it('bounds the page size and the offset', async () => {
    await pageAuditRows({ limit: 100_000, offset: -5 });
    expect(db.state.rpc.mock.calls[0][1]).toMatchObject({ p_limit: 500, p_offset: 0 });
    await pageAuditRows({ limit: 0, offset: 12.9 });
    expect(db.state.rpc.mock.calls[1][1]).toMatchObject({ p_limit: 1, p_offset: 12 });
  });

  it('sends nulls for filters that are not set, and a blank search as none', async () => {
    await pageAuditRows({ search: '   ', limit: 50, offset: 0 });
    expect(db.state.rpc.mock.calls[0][1]).toEqual({
      p_search: null,
      p_category: null,
      p_severity: null,
      p_actor_id: null,
      p_entity_type: null,
      p_entity_id: null,
      p_from: null,
      p_to: null,
      p_limit: 50,
      p_offset: 0,
    });
  });

  it('reports a failed read rather than answering an empty log', async () => {
    db.state.rpc.mockResolvedValue({ data: null, error: { message: 'statement timeout' } });
    await expect(pageAuditRows({ limit: 50, offset: 0 })).rejects.toThrow('statement timeout');
    await expect(listAuditActors()).rejects.toThrow('statement timeout');
  });
});

describe('the table cannot be read around, or changed', () => {
  const source = readFileSync(
    join(process.cwd(), 'src/supabase/functions/server/repositories/admin-audit-repository.ts'),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

  it('never selects from, updates or deletes from the table directly', () => {
    expect(source).not.toMatch(/\.select\(/);
    expect(source).not.toMatch(/\.update\(/);
    expect(source).not.toMatch(/\.delete\(/);
    expect(source).not.toMatch(/\.upsert\(/);
  });

  it('is the only server module that names the table', () => {
    const serverDir = join(process.cwd(), 'src/supabase/functions/server');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(full);
          continue;
        }
        if (!/\.tsx?$/.test(entry.name)) continue;
        if (full.endsWith('repositories/admin-audit-repository.ts')) continue;
        const text = readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        if (/['"`]admin_audit_log['"`]/.test(text)) offenders.push(full);
      }
    };
    walk(serverDir);
    expect(offenders).toEqual([]);
  });

  const migration = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261211232850_admin_audit_log.sql'),
    'utf8',
  );
  const functionBody = (name: string) => {
    const start = migration.indexOf(`create or replace function public.${name}(`);
    expect(start).toBeGreaterThan(-1);
    return migration.slice(start, migration.indexOf('$$;', start));
  };

  it.each(['admin_audit_page', 'admin_audit_actors', 'admin_audit_summary'])(
    '%s leaves out restricted entries and entries made by clients',
    (name) => {
      const body = functionBody(name);
      expect(body).toContain('l.restricted = false');
      expect(body).toContain("l.actor_type <> 'client'");
      expect(body).toContain("set search_path = ''");
    },
  );

  it('refuses update, delete and truncate, and grants service_role only select and insert', () => {
    expect(migration).toContain('before update or delete on public.admin_audit_log');
    expect(migration).toContain('before truncate on public.admin_audit_log');
    expect(migration).toContain(
      'grant select, insert on table public.admin_audit_log to service_role;',
    );
    expect(migration).toContain('alter table public.admin_audit_log enable row level security;');
    expect(migration).toContain(
      'revoke all on table public.admin_audit_log from public, anon, authenticated;',
    );
  });
});
