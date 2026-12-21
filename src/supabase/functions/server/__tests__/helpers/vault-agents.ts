/**
 * The Agent Hub driven as a super admin (its REST routes) and as an agent (its
 * MCP), with a small vault to work on. Import it after the suite's `vi.mock`
 * calls for the KV store, auth, the unlock gate and the Supabase client (see
 * `password-vault-suggestions.contract.test.ts`).
 */
import { expect } from 'vitest';
import { request } from './contract-harness.ts';
import vault from '../../password-vault-routes.ts';
import mcp from '../../password-vault-mcp.ts';

export const admin = async (path: string, method = 'GET', body?: unknown) => {
  const res = await request(vault, path, { method, body, as: 'super_admin' });
  return { status: res.status, json: await res.json() };
};

export const call = async (token: string, method: string, params?: unknown) =>
  (
    await mcp.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  ).json();

/** A tool's answer: its text, whether it was refused, and a JSON-RPC error code if any. */
export const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const json = await call(token, 'tools/call', { name, arguments: args });
  if (json.error)
    return { code: json.error.code as number, isError: true, text: String(json.error.message) };
  const text = json.result.content[0].text as string;
  return { isError: Boolean(json.result.isError), text };
};

export const events = async () => JSON.stringify((await admin('/events')).json);

/**
 * Two systems and five logins: Broker 1 (passwords allowed), Broker 2 (ask),
 * Hidden (hidden from AI) under Allan Gray, Reporting under GoAML and Platform
 * under Navigate Wealth; and a skill shared by each system, plus one of
 * Broker 1's and one of Hidden's own.
 */
export async function seed() {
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
    reporting: loginId('Reporting'),
    skill: (n: string) => skills.find((k) => k.name === n)!.id,
  };
}

/** Connects an agent named "Claude — skills" and returns its bearer token. */
export async function connect(
  serviceIds: string[] | null,
  passwords = 'never',
  writesSkills = false,
) {
  const issued = await admin('/connections', 'POST', {
    name: 'Claude — skills',
    tool: 'claude',
    serviceIds,
    passwords,
    writesSkills,
    redirectUri: '',
    expiresInDays: 90,
  });
  expect(issued.status).toBe(201);
  return { token: issued.json.token as string, id: issued.json.connection.id as string };
}
