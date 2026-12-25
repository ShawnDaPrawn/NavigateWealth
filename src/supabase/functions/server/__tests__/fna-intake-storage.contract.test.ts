import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, makeKvMock } from './helpers/contract-harness.ts';
import type { FnaIntakeSession } from '../fna-intake-types.ts';

// Keep the same KV harness when resetting the modules that read storage flags.
vi.mock('../kv_store.tsx', () => makeKvMock());
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
const sql = vi.hoisted(() => {
  const chain = () => vi.fn().mockReturnThis();
  return {
    from: chain(),
    select: chain(),
    eq: chain(),
    in: chain(),
    order: chain(),
    limit: chain(),
    update: chain(),
    maybeSingle: vi.fn(),
    upsert: vi.fn(),
  };
});
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => sql }));

const session: FnaIntakeSession = {
  id: 'session',
  clientId: 'client',
  domain: 'medical',
  inputs: { age: 41 },
  progressPercent: 90,
  status: 'submitted',
  intakeSource: 'client',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
};
const key = 'fna-intake:session:session';
const pointer = 'fna-intake:client:client:medical:active';
const admin = { id: 'staff', email: 'staff@example.org' };
const offline = new Error('unavailable');

// Configuration is read at module load. Import fresh for each storage mode.
async function load(source: 'kv' | 'postgres', dual = false) {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://db.example.org',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic',
    FNA_INTAKE_DUAL_WRITE: String(dual),
    FNA_INTAKE_READ_FROM: source,
  };
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
  const storage = await import('../fna-intake-storage.ts');
  const { fnaIntakePgRepo: repo, sessionToRow } = await import('../fna-intake-postgres-repo.ts');
  return { storage, repo, row: sessionToRow(session) };
}
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  kvStore.clear();
  sql.upsert.mockResolvedValue({ error: null });
  sql.maybeSingle.mockResolvedValue({ data: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('intake migration', () => {
  it('deduplicates submitted markers and legacy index entries, dropping accepted and missing sessions', async () => {
    const { storage } = await load('kv');
    await storage.storageSaveSession(session, { activePointer: true });
    kvStore.set('fna-intake:session:old', { ...session, id: 'old', status: 'accepted' });
    kvStore.set('fna-intake:submitted', ['old', 'absent']);
    kvStore.set('fna-intake:submitted:broken', {});
    await storage.storageMarkSubmitted(session.id, session.updatedAt);
    await storage.storageMarkSubmitted(session.id, session.updatedAt);
    expect(await storage.storageListSubmittedSessions()).toEqual([session]);
    expect(kvStore.get('fna-intake:submitted')).toEqual(['session', 'old', 'absent']);
    expect(sql.from).not.toHaveBeenCalled();
  });

  it('preserves the canonical KV copy when a shadow write fails', async () => {
    const { storage, repo, row } = await load('kv', true);
    sql.upsert.mockResolvedValueOnce({ error: offline });
    await storage.storageSaveSession(session, { activePointer: true });
    expect(sql.upsert).toHaveBeenCalledWith(row, { onConflict: 'id' });
    expect(await storage.storageGetActiveSession('client', 'medical')).toEqual(session);
    expect(await repo.getSessionById('session')).toBeNull();
    expect(await repo.getActiveSession('client', 'medical')).toBeNull();
    expect(await repo.listSubmittedSessions()).toEqual([]);
    expect(sql.select).not.toHaveBeenCalled();
  });

  it('falls back to KV for missing dual-read rows and prefers Postgres once populated', async () => {
    const { storage, row } = await load('postgres', true);
    await storage.storageSaveSession(session, { activePointer: true });
    await storage.storageMarkSubmitted(session.id, session.updatedAt);
    sql.order.mockResolvedValueOnce({ data: [] });
    expect(await storage.storageListSubmittedSessions()).toEqual([session]);
    expect(await storage.storageGetActiveSession('client', 'medical')).toEqual(session);
    sql.maybeSingle.mockResolvedValueOnce({ data: { ...row, progress_percent: 99 } });
    expect(await storage.storageGetSession('session')).toMatchObject({ progressPercent: 99 });
    await storage.storageSaveSession(
      { ...session, status: 'accepted' },
      { clearActivePointer: true },
    );
    expect(kvStore.has(pointer)).toBe(false);
  });

  it('queries only active sessions for this client and domain and orders the review queue by submission', async () => {
    const { storage, row } = await load('postgres');
    sql.maybeSingle.mockResolvedValueOnce({ data: row });
    expect(await storage.storageGetActiveSession('client', 'medical')).toMatchObject(session);
    expect(sql.from).toHaveBeenCalledWith('fna_intake_sessions');
    expect(sql.eq.mock.calls).toEqual([
      ['client_id', 'client'],
      ['domain', 'medical'],
    ]);
    expect(sql.in).toHaveBeenCalledWith('status', ['client_draft', 'submitted']);
    expect(sql.order).toHaveBeenCalledWith('updated_at', { ascending: false });
    expect(sql.limit).toHaveBeenCalledWith(1);
    sql.order.mockResolvedValueOnce({ data: [{ ...row, inputs: null, progress_percent: null }] });
    expect(await storage.storageListSubmittedSessions()).toMatchObject([
      { id: 'session', inputs: {}, progressPercent: 0 },
    ]);
    expect(sql.eq).toHaveBeenCalledWith('status', 'submitted');
    expect(sql.order).toHaveBeenLastCalledWith('submitted_at', {
      ascending: false,
      nullsFirst: false,
    });
  });

  it('never resurrects a stale KV record or masks database errors after cutover', async () => {
    const { storage } = await load('postgres');
    kvStore.set(key, session);
    kvStore.set(pointer, 'session');
    expect(await storage.storageGetSession('session')).toBeNull();
    expect(await storage.storageGetActiveSession('client', 'medical')).toBeNull();
    sql.order.mockResolvedValueOnce({ data: null });
    expect(await storage.storageListSubmittedSessions()).toEqual([]);
    sql.upsert.mockResolvedValueOnce({ error: offline });
    await expect(storage.storageSaveSession(session)).rejects.toThrow('unavailable');
    sql.maybeSingle.mockResolvedValue({ error: offline });
    await expect(storage.storageGetSession('session')).rejects.toThrow('unavailable');
    await expect(storage.storageGetActiveSession('client', 'medical')).rejects.toThrow(
      'unavailable',
    );
    sql.order.mockResolvedValueOnce({ error: offline });
    await expect(storage.storageListSubmittedSessions()).rejects.toThrow('unavailable');
    await storage.storageSaveSession(
      { ...session, status: 'accepted' },
      { clearActivePointer: true },
    );
    await storage.storageMarkSubmitted('session', session.updatedAt);
    await storage.storageUnmarkSubmitted('session');
    expect([...kvStore.entries()]).toEqual([
      [key, session],
      [pointer, 'session'],
    ]);
  });
});

describe('conditional acceptance in Postgres', () => {
  it('claims a submitted session and links the draft only on accepted records', async () => {
    const { repo, row } = await load('postgres');
    const pending = 'pending:claim';
    const accepted = { ...row, status: 'accepted', linked_fna_id: pending };
    sql.maybeSingle.mockResolvedValueOnce({ data: row }).mockResolvedValueOnce({ data: accepted });
    const claim = await repo.claimSessionForAccept('session', admin, pending);
    expect(claim).toMatchObject({ kind: 'claimed', session: { linkedFnaId: pending } });
    expect(sql.update).toHaveBeenCalledWith(
      expect.objectContaining({ accepted_by: admin, status: 'accepted', linked_fna_id: pending }),
    );
    expect(sql.eq.mock.calls.slice(-2)).toEqual([
      ['id', 'session'],
      ['status', 'submitted'],
    ]);
    sql.maybeSingle.mockResolvedValueOnce({ data: { ...accepted, linked_fna_id: 'draft' } });
    expect(await repo.finalizeAccept('session', 'draft')).toMatchObject({ linkedFnaId: 'draft' });
    expect(sql.eq.mock.calls.slice(-2)).toEqual([
      ['id', 'session'],
      ['status', 'accepted'],
    ]);
  });

  it('returns the existing link when another adviser wins the conditional update', async () => {
    const { repo, row } = await load('postgres');
    const accepted = { ...row, status: 'accepted', linked_fna_id: 'winner' };
    const claim = () => repo.claimSessionForAccept('session', admin, 'pending:second');
    sql.maybeSingle
      .mockResolvedValueOnce({ data: row })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValue({ data: accepted });
    const result = await claim();
    expect(result).toMatchObject({ kind: 'already_accepted', session: { linkedFnaId: 'winner' } });
    expect(await claim()).toEqual(result);
    expect(sql.update).toHaveBeenCalledTimes(1);
  });

  it('surfaces failed claims and final writes without treating them as a missing session', async () => {
    const { repo, row } = await load('postgres');
    sql.maybeSingle.mockResolvedValueOnce({ data: row }).mockResolvedValueOnce({ error: offline });
    await expect(repo.claimSessionForAccept('session', admin, 'pending:first')).rejects.toThrow(
      'unavailable',
    );
    sql.maybeSingle.mockResolvedValueOnce({ error: offline });
    await expect(repo.finalizeAccept('session', 'draft')).rejects.toThrow('unavailable');
    expect(await repo.finalizeAccept('absent', 'draft')).toBeNull();
  });

  it('does not claim absent, pending or draft records', async () => {
    const { repo, row } = await load('postgres');
    const pending = { ...row, status: 'accepted', linked_fna_id: 'pending:first' };
    for (const data of [null, pending, { ...row, status: 'client_draft' }]) {
      sql.maybeSingle.mockResolvedValueOnce({ data });
      expect(await repo.claimSessionForAccept('session', admin, 'pending:next')).toBeNull();
    }
    expect(sql.update).not.toHaveBeenCalled();
  });
});
