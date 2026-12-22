// @vitest-environment node
/**
 * Skills agents suggest (MCP `suggest_skill`, and the older `save_skill`). A
 * suggestion waits under Agent Hub → Skills: no agent reads it until a super
 * admin publishes it, which writes the skill; discarding it removes it.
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
vi.mock('../repositories/operating-manual.ts', () => ({
  searchManual: async () => [],
  readManualEntry: async () => null,
}));

import type { Skill, SkillSuggestion } from '../../../../shared/password-manager.ts';
import { MAX_WAITING } from '../vault-suggestions.ts';
import { stableId } from '../vault-skills.ts';
import { admin, connect, events, seed, tool } from './helpers/vault-agents.ts';

const suggest = async (token: string, login_id: string, title: string, more = {}) => {
  const out = await tool(token, 'suggest_skill', {
    login_id,
    title,
    when_to_use: 'When asked for a monthly statement',
    instructions: 'Open Statements, pick the month, download the PDF.',
    ...more,
  });
  return { ...out, value: out.isError ? null : JSON.parse(out.text) };
};
const discard = (s: SkillSuggestion) =>
  admin('/suggestions/' + s.id + '?revision=' + encodeURIComponent(s.revision), 'DELETE');
const waiting = async () => (await admin('/suggestions')).json.items as SkillSuggestion[];
const skillsOf = async (login: string) =>
  ((await admin('/skills')).json.items as Skill[]).filter((k) => k.credentialId === login);
const publish = (s: SkillSuggestion, edits = {}, skillRevision: string | null = null) =>
  admin('/suggestions/' + s.id + '/publish', 'POST', {
    revision: s.revision,
    skillRevision,
    skill: {
      name: s.name,
      whenToUse: s.whenToUse,
      instructions: s.instructions,
      serviceId: s.serviceId,
      credentialId: s.credentialId,
      ...edits,
    },
  });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  keyRpc.mockResolvedValue({ data: randomBytes(32).toString('base64') });
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

describe('Agent Hub — skills agents suggest', () => {
  it('keeps a suggestion from every agent until a super admin publishes it', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    const out = await suggest(token, s.b2, 'Find the October statement', {
      note: 'The menu moved under Documents.',
    });
    expect(out.value).toMatchObject({
      status: 'suggested',
      skill: 'Find the October statement',
      login: 'Broker 2',
      changes: null,
    });
    expect(await skillsOf(s.b2)).toHaveLength(0);
    expect((await tool(token, 'get_skills', { login_id: s.b2 })).text).not.toContain(
      'pick the month',
    );
    expect((await tool(token, 'search_skills', { login_id: s.b2 })).text).not.toContain('October');

    const [row] = await waiting();
    expect(row).toMatchObject({
      name: 'Find the October statement',
      serviceId: s.ag,
      credentialId: s.b2,
      replaces: null,
      note: 'The menu moved under Documents.',
      connectionName: 'Claude — skills',
    });
    const published = await publish(row, { instructions: 'Documents > Statements > Download.' });
    expect(published.status).toBe(200);
    expect(published.json).toMatchObject({
      name: 'Find the October statement',
      credentialId: s.b2,
      instructions: 'Documents > Statements > Download.',
      updatedBy: 'AI agent · Claude — skills, approved by Super admin',
    });
    expect(await waiting()).toEqual([]);
    expect((await tool(token, 'get_skill', { id: (published.json as Skill).id })).text).toContain(
      'Documents > Statements > Download.',
    );
    const log = await events();
    expect(log).toContain('Suggested skill');
    expect(log).toContain('Published suggestion');
  });

  it('suggests a change to the login’s skill of the same title, and publishes it only over what the reviewer saw', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    const [quirks] = await skillsOf(s.b1);
    const first = await suggest(token, s.b1, ' broker 1 QUIRKS', { instructions: 'First' });
    expect(first.value.changes).toBe('Broker 1 quirks');
    const [before] = await waiting();
    expect(before.replaces).toBe(quirks.id);
    // The same agent again: still one suggestion, with its newer text.
    await suggest(token, s.b1, 'Broker 1 quirks', { instructions: 'Second' });
    const [after] = await waiting();
    expect(after).toMatchObject({ id: before.id, instructions: 'Second' });
    expect((await publish(before, {}, quirks.revision)).status).toBe(409);

    const edited = await admin('/skills/' + quirks.id, 'PUT', {
      revision: quirks.revision,
      skill: { ...quirks, instructions: 'A person changed it' },
    });
    expect(edited.status).toBe(200);
    expect((await publish(after, {}, quirks.revision)).status).toBe(409);
    const done = await publish(after, {}, (edited.json as Skill).revision);
    expect(done.status).toBe(200);
    expect(await skillsOf(s.b1)).toEqual([
      expect.objectContaining({ id: quirks.id, instructions: 'Second' }),
    ]);
    expect((await publish(after, {}, null)).status).toBe(404);
  });

  it('discards a suggestion, and drops those for a login that is deleted', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    await suggest(token, s.b2, 'Not needed');
    const [seen] = await waiting();
    // The agent sends newer text: the reviewer's discard leaves it for review.
    await suggest(token, s.b2, 'Not needed', { instructions: 'Newer' });
    expect((await discard(seen)).status).toBe(409);
    const [row] = await waiting();
    expect(row.instructions).toBe('Newer');
    expect((await admin('/suggestions/' + row.id, 'DELETE')).status).toBe(400);
    expect((await discard(row)).status).toBe(200);
    expect(await waiting()).toEqual([]);
    expect((await discard(row)).status).toBe(404);
    expect((await publish(row)).status).toBe(404);
    expect(await events()).toContain('Discarded suggestion');

    await suggest(token, s.b2, 'For a login about to go');
    expect(await waiting()).toHaveLength(1);
    expect((await admin('/' + s.b2, 'DELETE')).status).toBe(200);
    expect(await waiting()).toEqual([]);
  });

  it('publishes a suggestion once, and leaves a claimed one alone until its claim lapses', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    await suggest(token, s.b2, 'Once only');
    const [row] = await waiting();
    const [a, b] = await Promise.all([publish(row), publish(row)]);
    // One wins; the other finds it claimed (409) or already gone (404).
    const [won, lost] = [a.status, b.status].sort();
    expect(won).toBe(200);
    expect([404, 409]).toContain(lost);
    expect(await skillsOf(s.b2)).toHaveLength(1);

    // A request that died mid-publish leaves its claim behind.
    await suggest(token, s.b2, 'Stuck');
    const [stuck] = await waiting();
    const key = [...kvStore.keys()].find((k) => k.endsWith(stuck.id))!;
    const claimed = { ...stuck, revision: 'claim:' + Date.now() + ':x' };
    kvStore.set(key, claimed);
    expect((await suggest(token, s.b2, 'Stuck')).text).toContain('reviewing this suggestion');
    expect((await publish(claimed)).status).toBe(409);
    expect((await discard(claimed)).status).toBe(409);
    const lapsed = { ...stuck, revision: 'claim:' + (Date.now() - 6 * 60_000) + ':x' };
    kvStore.set(key, lapsed);
    expect((await publish(lapsed)).status).toBe(200);
  });

  it('turns a new skill into a change when one of its title is published first', async () => {
    const s = await seed();
    const first = await connect(null, 'never', true);
    const second = await connect(null, 'never', true);
    await suggest(first.token, s.b2, 'Download statements', { instructions: 'One way' });
    await suggest(second.token, s.b2, 'download statements', { instructions: 'Another way' });
    // By text, not order: both can be saved in the same millisecond.
    const both = await waiting();
    const [later, earlier] = ['Another way', 'One way'].map((text) =>
      both.find((row) => row.instructions === text)!,
    );
    expect([later.replaces, earlier.replaces]).toEqual([null, null]);
    expect((await publish(earlier)).status).toBe(200);
    const [published] = await skillsOf(s.b2);

    const again = await publish(later);
    expect(again.status).toBe(409);
    expect(again.json.error).toContain('now changes that skill');
    const [now] = await waiting();
    expect(now).toMatchObject({ id: later.id, replaces: published.id });
    expect(now.revision).not.toBe(later.revision);
    expect((await publish(now, {}, published.revision)).status).toBe(200);
    expect(await skillsOf(s.b2)).toEqual([
      expect.objectContaining({ id: published.id, instructions: 'Another way' }),
    ]);

    // A title the reviewer typed that another skill of the login already has.
    await suggest(first.token, s.b2, 'Something else');
    const [other] = await waiting();
    const clash = await publish(other, { name: 'Download statements' });
    expect(clash.status).toBe(409);
    expect(clash.json.error).toContain('already has another skill');
    expect((await waiting())[0].revision).toBe(other.revision);
  });

  it('answers save_skill, the older name, with a suggestion too', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    const out = await tool(token, 'save_skill', {
      login_id: s.b2,
      title: 'Older name',
      when_to_use: '',
      instructions: 'Steps',
    });
    expect(JSON.parse(out.text)).toMatchObject({ status: 'suggested', login: 'Broker 2' });
    expect(await skillsOf(s.b2)).toHaveLength(0);
    expect(await waiting()).toHaveLength(1);
  });

  it('refuses a login out of reach, a password, empty steps and an agent not allowed to suggest', async () => {
    const s = await seed();
    // Passwords allowed: this agent may receive Reporting's, so checking its text
    // against the password tells it nothing new.
    const { token } = await connect([s.goaml], 'allowed', true);
    for (const login of [s.b1, s.hidden])
      expect((await suggest(token, login, 'Steps')).text).toBe('Unknown login.');
    const leak = await suggest(token, s.reporting, 'Steps', {
      instructions: 'Sign in with Reporting Secret-Password-1 then file',
    });
    expect(leak).toMatchObject({ isError: true });
    expect(leak.text).toContain('password');
    expect((await suggest(token, s.reporting, 'Steps', { instructions: '  ' })).isError).toBe(true);
    const reader = await connect(null, 'never', false);
    expect((await suggest(reader.token, s.b2, 'Steps')).code).toBe(-32602);
    expect(await waiting()).toEqual([]);
  });

  it('gives an agent that may not receive the password no secret-dependent answer', async () => {
    // Codex review on #573 (P1): refusing text that contains the password would
    // let an agent test guesses, bypassing its password access.
    const s = await seed();
    const { token } = await connect([s.goaml], 'never', true);
    const guess = await suggest(token, s.reporting, 'Guess', {
      instructions: 'Reporting Secret-Password-1',
    });
    const plain = await suggest(token, s.reporting, 'Plain', { instructions: 'Nothing secret' });
    expect([guess.isError, plain.isError]).toEqual([false, false]);
    expect(guess.value.status).toBe(plain.value.status);
  });

  it('stops an agent at the suggestions it has waiting', async () => {
    const s = await seed();
    const { token } = await connect(null, 'never', true);
    for (let i = 0; i < MAX_WAITING; i++) await suggest(token, s.b2, 'Skill ' + i);
    // Other agents' suggestions fill pages ahead of this one's; they still count.
    const others = await connect(null, 'never', true);
    for (let i = 0; i < 3; i++) await suggest(others.token, s.b2, 'Other ' + i);
    const over = await suggest(token, s.b2, 'One more');
    expect(over.text).toContain(MAX_WAITING + ' suggestions waiting');
    // A newer version of one already waiting is still taken.
    expect((await suggest(token, s.b2, 'Skill 3', { instructions: 'Newer' })).isError).toBe(false);
    expect(await waiting()).toHaveLength(MAX_WAITING + 3);
  });

  it('gives the same parts one id, shaped as a UUID', async () => {
    const id = await stableId('suggestion', 'agent', 'login', 'find the statement');
    expect(await stableId('suggestion', 'agent', 'login', 'find the statement')).toBe(id);
    expect(await stableId('suggestion', 'other', 'login', 'find the statement')).not.toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
