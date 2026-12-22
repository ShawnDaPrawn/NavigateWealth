// @vitest-environment node
/**
 * Procedures agents suggest (MCP `suggest_procedure`): a change to one shared
 * with the agent, or a new one. It waits under Agent Hub → Skills until a
 * super admin publishes it through the operating manual's editor, saves it as
 * a draft or discards it; then it is removed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const h = await import('./helpers/contract-harness.ts');
  return {
    requireSuperAdmin: h.makeRoleGate(['super_admin'], 'FORBIDDEN', 'client'),
    requireAuth: h.makeRoleGate(['super_admin', 'admin', 'adviser'], 'FORBIDDEN', 'adviser'),
  };
});
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../vault-unlock.ts', () => ({
  requireUnlocked: (_c: unknown, next: () => Promise<void>) => next(),
  lockState: async () => ({ unlocked: true }),
}));
const keyRpc = vi.hoisted(() => vi.fn());
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () =>
  (await import('./helpers/vault-db-mock.ts')).makeVaultDbMock(keyRpc),
);
const manual = vi.hoisted(() => ({ searchManual: vi.fn(), readManualEntry: vi.fn() }));
vi.mock('../repositories/operating-manual.ts', () => manual);

import type { ProcedureSuggestion } from '../../../../shared/password-manager.ts';
import { MAX_WAITING } from '../vault-suggestions.ts';
import { admin, connect, events, seed, tool } from './helpers/vault-agents.ts';

const PROCEDURE = '3f0c1a52-6a8e-4c1b-9d7e-2b4f6a8c0e11';
const published = {
  id: PROCEDURE,
  version: 4,
  title: 'Reconcile a statement',
  category: 'Investments',
  whenToUse: 'Monthly',
  requirements: '',
  steps: ['Open it', 'Compare'],
  stopWhen: '',
  completion: 'Balances match',
};
const suggest = async (token: string, more: Record<string, unknown> = {}) => {
  const out = await tool(token, 'suggest_procedure', {
    title: 'Reconcile a statement',
    when_to_use: 'Every month, when the statement arrives',
    steps: ['Download the statement', 'Compare it with the ledger', 'Note any difference'],
    completion: 'Every difference is noted on the task',
    ...more,
  });
  return { ...out, value: out.isError ? null : JSON.parse(out.text) };
};
const waiting = async () =>
  (await admin('/procedure-suggestions')).json.items as ProcedureSuggestion[];
const settle = (s: ProcedureSuggestion, outcome: string, revision = s.revision) =>
  admin('/procedure-suggestions/' + s.id + '/settled', 'POST', { revision, outcome });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  keyRpc.mockResolvedValue({ data: randomBytes(32).toString('base64') });
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  // The agent reads the procedure only when it is published and shared with it.
  manual.readManualEntry.mockImplementation(async (id: string) =>
    id === PROCEDURE ? published : null,
  );
});

describe('Agent Hub — procedures agents suggest', () => {
  it('keeps a change to a shared procedure for review, and removes it once published', async () => {
    await seed();
    const { token, id } = await connect(null, 'never', true);
    const out = await suggest(token, {
      procedure_id: PROCEDURE,
      note: 'The ledger export moved.',
    });
    expect(out.value).toMatchObject({
      status: 'suggested',
      procedure: 'Reconcile a statement',
      changes: 'Reconcile a statement',
    });
    expect(manual.readManualEntry).toHaveBeenCalledWith(PROCEDURE, {
      agentId: id,
      serviceIds: null,
    });

    const [row] = await waiting();
    expect(row).toMatchObject({
      procedureId: PROCEDURE,
      baseVersion: 4,
      baseTitle: 'Reconcile a statement',
      // The agent gave no category: the procedure keeps its own.
      category: 'Investments',
      steps: ['Download the statement', 'Compare it with the ledger', 'Note any difference'],
      stopWhen: '',
      note: 'The ledger export moved.',
      connectionName: 'Claude — skills',
    });
    expect(row).not.toHaveProperty('agentIds');

    expect((await settle(row, 'published')).status).toBe(200);
    expect(await waiting()).toEqual([]);
    expect((await settle(row, 'published')).status).toBe(404);
    const log = await events();
    expect(log).toContain('Suggested procedure');
    expect(log).toContain('Published suggestion');
  });

  it('keeps one suggestion per new title, and leaves newer text waiting', async () => {
    await seed();
    const { token } = await connect(null, 'never', true);
    await suggest(token, { title: 'Open a new client file' });
    const [seen] = await waiting();
    expect(seen.procedureId).toBeNull();
    await suggest(token, { title: 'open a new client FILE', steps: ['Newer'] });
    const [newer] = await waiting();
    expect(newer).toMatchObject({ id: seen.id, steps: ['Newer'] });
    // The reviewer published what they saw; the agent's newer text stays.
    expect((await settle(seen, 'published')).status).toBe(409);
    expect(await waiting()).toHaveLength(1);
    expect((await settle(newer, 'draft')).status).toBe(200);
    expect(await events()).toContain('Saved suggestion as a draft');

    await suggest(token, { title: 'Not needed' });
    const [other] = await waiting();
    expect((await settle(other, 'discarded')).status).toBe(200);
    expect(await events()).toContain('Discarded suggestion');
    expect((await settle(other, 'kept')).status).toBe(400);
  });

  it('refuses a procedure it cannot read, login details, missing parts and an agent not allowed', async () => {
    await seed();
    const { token } = await connect(null, 'never', true);
    const unshared = await suggest(token, { procedure_id: '9b2e4c61-3d5f-4a7b-8c9d-0e1f2a3b4c5d' });
    expect(unshared.text).toContain('Unknown procedure');
    const leak = await suggest(token, { steps: ['Sign in with password: hunter22'] });
    expect(leak.text).toContain('steps: Remove login details');
    expect((await suggest(token, { when_to_use: 'x'.repeat(601) })).isError).toBe(true);
    expect((await suggest(token, { steps: ['  '] })).text).toContain('when_to_use, steps');
    expect((await suggest(token, { steps: [] })).code).toBe(-32602);
    const reader = await connect(null, 'never', false);
    expect((await suggest(reader.token)).code).toBe(-32602);
    expect(await waiting()).toEqual([]);
  });

  it('counts sign-in skills and procedures together towards what an agent may have waiting', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    for (let i = 0; i < MAX_WAITING - 1; i++)
      await tool(token, 'suggest_skill', {
        login_id: s.b2,
        title: 'Skill ' + i,
        when_to_use: '',
        instructions: 'Steps',
      });
    expect((await suggest(token, { title: 'The last one' })).isError).toBe(false);
    expect((await suggest(token, { title: 'One more' })).text).toContain(
      MAX_WAITING + ' suggestions waiting',
    );
    const skill = await tool(token, 'suggest_skill', {
      login_id: s.b2,
      title: 'Another skill',
      when_to_use: '',
      instructions: 'Steps',
    });
    expect(skill.text).toContain(MAX_WAITING + ' suggestions waiting');
  });

  it('leaves a suggestion a reviewer is settling alone', async () => {
    await seed();
    const { token } = await connect(null, 'never', true);
    await suggest(token);
    const [row] = await waiting();
    const key = [...kvStore.keys()].find((k) => k.endsWith(row.id))!;
    kvStore.set(key, { ...row, revision: 'claim:' + Date.now() + ':x' });
    expect((await suggest(token, { steps: ['Again'] })).text).toContain(
      'reviewing this suggestion',
    );
  });
});
