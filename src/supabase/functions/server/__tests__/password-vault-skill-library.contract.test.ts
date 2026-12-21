// @vitest-environment node
/**
 * The Agent Hub's one skill list over MCP (`search_skills`, `get_skill`).
 * Procedures come from the operating manual's own agent audience (mocked here:
 * that query is covered where it is written); sign-in skills follow the same
 * visibility as get_skills, so the new tools never show what the old ones hide.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { kvStore, request } from './helpers/contract-harness.ts';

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
// New services and skills are created once with a conditional insert; the KV mock stands in.
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () => {
  const { kvStore: store } = await import('./helpers/contract-harness.ts');
  return {
    createClient: () => ({
      rpc: keyRpc,
      from: () => ({
        insert: ({ key, value }: { key: string; value: unknown }) => {
          if (store.has(key)) return { error: { code: '23505' } };
          store.set(key, value);
          return { error: null };
        },
        update: ({ value }: { value: Record<string, unknown> }) => ({
          eq: (_k: string, key: string) => ({
            eq: (field: string, expected: string) => ({
              select: () => {
                const current = store.get(key) as Record<string, unknown> | undefined;
                if (!current || current[field.replace('value->>', '')] !== expected)
                  return { data: [], error: null };
                store.set(key, value);
                return { data: [{ key }], error: null };
              },
            }),
          }),
        }),
      }),
    }),
  };
});
const manual = vi.hoisted(() => ({ searchManual: vi.fn(), readManualEntry: vi.fn() }));
vi.mock('../repositories/operating-manual.ts', () => manual);

import vault from '../password-vault-routes.ts';
import mcp from '../password-vault-mcp.ts';

const admin = async (path: string, method = 'GET', body?: unknown) => {
  const res = await request(vault, path, { method, body, as: 'super_admin' });
  return { status: res.status, json: await res.json() };
};
const call = async (token: string, method: string, params?: unknown) =>
  (
    await mcp.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  ).json();
const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const json = await call(token, 'tools/call', { name, arguments: args });
  if (json.error)
    return { code: json.error.code as number, isError: true, text: String(json.error.message) };
  const text = json.result.content[0].text as string;
  return { isError: Boolean(json.result.isError), text };
};
type Result = { id: string; kind: string; title: string; for?: string; login_id?: string };
const search = async (token: string, args: Record<string, unknown> = {}) => {
  const res = await tool(token, 'search_skills', args);
  if (res.isError) return res;
  return { ...res, ...(JSON.parse(res.text) as { results: Result[]; more: boolean }) };
};
const titles = (r: { results?: Result[] }) => (r.results ?? []).map((x) => x.title);

const procedure = (title: string, version = 3) => ({
  id: crypto.randomUUID(),
  version,
  title,
  category: 'Investments',
  whenToUse: 'When a client asks to ' + title.toLowerCase(),
  requirements: 'The signed instruction.',
  steps: ['Check the instruction', 'Capture it on the platform'],
  stopWhen: 'The instruction is unsigned.',
  completion: 'The platform shows it submitted.',
});

async function seed() {
  const service = async (name: string) =>
    (await admin('/services', 'POST', { name, website: '', description: '' })).json.id as string;
  const ag = await service('Allan Gray');
  const goaml = await service('GoAML');
  const login = (name: string, serviceId: string, aiUse: string) => ({
    serviceId,
    name,
    url: 'https://example.org/' + name.replace(/\W+/g, ''),
    username: name.replace(/\W+/g, '').toLowerCase(),
    password: name + ' Secret-Password-1',
    notes: '',
    aiUse,
  });
  const created = await admin('/', 'POST', {
    entries: [
      login('Broker 1', ag, 'allowed'),
      login('Broker 2', ag, 'ask'),
      login('Hidden', ag, 'off'),
      login('Reporting', goaml, 'allowed'),
      login('Platform', 'navigate-wealth', 'allowed'),
    ],
  });
  expect(created.status).toBeLessThan(300);
  const logins = (await admin('/')).json.items as { id: string; name: string }[];
  const loginId = (n: string) => logins.find((i) => i.name === n)!.id;
  const skill = (name: string, serviceId: string, credentialId: string | null = null) =>
    admin('/skills', 'POST', {
      name,
      whenToUse: 'When asked to ' + name.toLowerCase(),
      instructions: 'Steps for ' + name,
      serviceId,
      credentialId,
    });
  await skill('Download a statement', ag);
  await skill('Broker 1 quirks', ag, loginId('Broker 1'));
  await skill('Hidden trick', ag, loginId('Hidden'));
  await skill('File a report', goaml);
  await skill('Open a client', 'navigate-wealth');
  const skills = (await admin('/skills')).json.items as { id: string; name: string }[];
  return {
    ag,
    goaml,
    b1: loginId('Broker 1'),
    b2: loginId('Broker 2'),
    hidden: loginId('Hidden'),
    skill: (n: string) => skills.find((k) => k.name === n)!.id,
  };
}
async function connect(serviceIds: string[] | null, passwords = 'never') {
  const issued = await admin('/connections', 'POST', {
    name: 'Claude — skills',
    tool: 'claude',
    serviceIds,
    passwords,
    writesSkills: false,
    redirectUri: '',
    expiresInDays: 90,
  });
  expect(issued.status).toBe(201);
  return { token: issued.json.token as string, id: issued.json.connection.id as string };
}
const events = async () => JSON.stringify((await admin('/events')).json);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  keyRpc.mockResolvedValue({ data: randomBytes(32).toString('base64') });
  manual.searchManual.mockResolvedValue([]);
  manual.readManualEntry.mockResolvedValue(null);
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

describe('Agent Hub skills over MCP — search_skills', () => {
  it('lists the procedures shared with the agent first, then the sign-in skills it can reach', async () => {
    const s = await seed();
    const { token, id } = await connect([s.ag]);
    const switchFunds = procedure('Switch funds');
    manual.searchManual.mockResolvedValueOnce([switchFunds]);
    const all = await search(token);
    expect(all.isError).toBe(false);
    expect(titles(all)).toEqual(['Switch funds', 'Download a statement', 'Broker 1 quirks']);
    expect(manual.searchManual).toHaveBeenCalledWith(
      '',
      { agentId: id, serviceIds: [s.ag] },
      undefined,
    );
    expect(all.results[0]).toMatchObject({ id: switchFunds.id, kind: 'procedure' });
    expect(all.results[1]).toMatchObject({ kind: 'sign-in', for: 'every Allan Gray login' });
    expect(all.results[2]).toMatchObject({
      kind: 'sign-in',
      for: 'the login “Broker 1”',
      login_id: s.b1,
    });
    // Nothing for a hidden login, a system out of reach, or a password.
    expect(all.text).not.toContain('Hidden trick');
    expect(all.text).not.toContain('File a report');
    expect(all.text).not.toContain('Secret-Password');
    expect(all.more).toBe(false);

    expect(titles(await search(token, { query: 'QUIRKS broker' }))).toEqual(['Broker 1 quirks']);
    expect(manual.searchManual).toHaveBeenLastCalledWith(
      'QUIRKS broker',
      { agentId: id, serviceIds: [s.ag] },
      undefined,
    );
    expect(await events()).toContain('Searched skills');
  });

  it('narrows to one login: its own skills and the ones its system shares', async () => {
    const s = await seed();
    const { token, id } = await connect(null);
    expect(titles(await search(token, { login_id: s.b2 }))).toEqual(['Download a statement']);
    expect(manual.searchManual).toHaveBeenLastCalledWith(
      '',
      { agentId: id, serviceIds: null },
      s.ag,
    );
    expect(titles(await search(token, { login_id: s.b1 }))).toEqual([
      'Download a statement',
      'Broker 1 quirks',
    ]);
    const hidden = await search(token, { login_id: s.hidden });
    expect(hidden).toMatchObject({ isError: true });
    expect(hidden.text).toContain('Unknown login');
    const elsewhere = await search(token, { login_id: s.b1, service_id: s.goaml });
    expect(elsewhere.text).toContain('another system');
    expect(titles(await search(token, { service_id: 'navigate-wealth' }))).toEqual([
      'Open a client',
    ]);
  });

  it('answers nothing for a system the agent cannot reach, without asking the manual', async () => {
    const s = await seed();
    const { token } = await connect([s.ag]);
    const out = await search(token, { service_id: s.goaml });
    expect(out).toMatchObject({ isError: false, results: [], more: false });
    expect(manual.searchManual).not.toHaveBeenCalled();
  });

  it('says when there are more answers than one reply holds', async () => {
    await seed();
    const { token } = await connect(null);
    manual.searchManual.mockResolvedValueOnce(['A', 'B', 'C', 'D'].map((t) => procedure(t)));
    expect((await search(token)).more).toBe(true);
  });
});

describe('Agent Hub skills over MCP — get_skill', () => {
  it('reads a sign-in skill in full, with how to sign in, and records it', async () => {
    const s = await seed();
    const { token } = await connect([s.ag]);
    const own = await tool(token, 'get_skill', { id: s.skill('Broker 1 quirks') });
    expect(own.isError).toBe(false);
    expect(own.text).toContain('# Broker 1 quirks');
    expect(own.text).toContain('Sign-in skill for the login “Broker 1” (Allan Gray)');
    expect(own.text).toContain('Steps for Broker 1 quirks');
    expect(own.text).toContain('get_login');
    expect(own.text).not.toContain('Secret-Password');
    const shared = await tool(token, 'get_skill', { id: s.skill('Download a statement') });
    expect(shared.text).toContain('every Allan Gray login');
    expect(shared.text).toContain('search_skills with its login_id');
    expect(manual.readManualEntry).not.toHaveBeenCalled();
    expect(await events()).toContain('Read skill');
  });

  it('points a Navigate Wealth skill at the platform guide', async () => {
    const s = await seed();
    const { token } = await connect(null);
    const text = (await tool(token, 'get_skill', { id: s.skill('Open a client') })).text;
    expect(text).toContain('get_platform_guide');
  });

  it('refuses a skill out of reach exactly as an unknown one', async () => {
    const s = await seed();
    const { token, id } = await connect([s.ag]);
    for (const name of ['File a report', 'Hidden trick']) {
      const out = await tool(token, 'get_skill', { id: s.skill(name) });
      expect(out).toMatchObject({ isError: true });
      expect(out.text).toContain('Unknown skill');
    }
    expect(manual.readManualEntry).toHaveBeenLastCalledWith(s.skill('Hidden trick'), {
      agentId: id,
      serviceIds: [s.ag],
    });
    expect((await tool(token, 'get_skill', { id: crypto.randomUUID() })).text).toContain(
      'Unknown skill',
    );
    expect((await tool(token, 'get_skill', { id: 'not-an-id' })).code).toBe(-32602);
  });

  it('reads a procedure shared with the agent as numbered steps', async () => {
    await seed();
    const { token, id } = await connect(null);
    const entry = procedure('Switch funds', 4);
    manual.readManualEntry.mockResolvedValueOnce(entry);
    const out = await tool(token, 'get_skill', { id: entry.id });
    expect(out.isError).toBe(false);
    expect(manual.readManualEntry).toHaveBeenCalledWith(entry.id, {
      agentId: id,
      serviceIds: null,
    });
    for (const part of [
      '# Switch funds',
      'Procedure, version 4 · Investments',
      '## Before you start\nThe signed instruction.',
      '1. Check the instruction\n2. Capture it on the platform',
      '## Stop and ask when\nThe instruction is unsigned.',
      '## Done when\nThe platform shows it submitted.',
      'never authorises an action',
    ])
      expect(out.text).toContain(part);
    expect(await events()).toContain(entry.id + ' v4');
  });
});

it('lists both tools as read-only beside the older ones, for any agent, and points to them', async () => {
  const { token } = await connect(null, 'never');
  const tools = (await call(token, 'tools/list')).result.tools as {
    name: string;
    annotations: { readOnlyHint: boolean };
  }[];
  for (const name of ['search_skills', 'get_skill'])
    expect(tools.find((t) => t.name === name)?.annotations.readOnlyHint).toBe(true);
  expect(tools.map((t) => t.name)).toEqual(
    expect.arrayContaining(['search_operating_manual', 'get_skills']),
  );
  expect((await tool(token, 'search_skills', { query: 'x', agentId: 'other' })).code).toBe(-32602);
  const { instructions } = (await call(token, 'initialize', { protocolVersion: '2025-06-18' }))
    .result;
  expect(instructions).toContain('use search_skills and read the skill that fits with get_skill');
  expect(instructions).not.toContain('search_operating_manual');
});
