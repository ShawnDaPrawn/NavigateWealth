import { describe, expect, it } from 'vitest';
import type { LibraryRecord } from '../../../../../shared/operating-manual';
import type {
  ServiceSummary,
  Skill,
  ProcedureSuggestion,
  SkillSuggestion,
  VaultConnection,
  VaultSummary,
} from '../../../../../shared/password-manager';
import { procedureStatus, skillRows } from '../skillRows';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const agent = (over: Partial<VaultConnection>): VaultConnection => ({
  id: 'a1',
  name: 'Claude',
  tool: 'claude',
  serviceIds: null,
  passwords: 'ask',
  redirectUri: '',
  status: 'active',
  createdAt: '',
  expiresAt: '2027-01-01T00:00:00Z',
  lastUsed: null,
  ...over,
});
const procedure = (over: Partial<LibraryRecord>): LibraryRecord => ({
  id: 'p1',
  title: 'Reconcile',
  category: '',
  whenToUse: '',
  requirements: '',
  steps: ['One'],
  stopWhen: '',
  completion: 'Done',
  serviceId: null,
  agentIds: [],
  vasco: false,
  state: 'published',
  version: 1,
  publishedVersion: 1,
  updatedAt: '',
  ...over,
});
const skill = (over: Partial<Skill>): Skill => ({
  id: 's1',
  revision: 'r',
  name: 'Sign in',
  whenToUse: '',
  instructions: 'Steps',
  serviceId: 'ag',
  credentialId: null,
  updatedAt: '',
  updatedBy: 'admin@firm',
  ...over,
});
const login = (over: Partial<VaultSummary>) =>
  ({ id: 'l1', name: 'Broker', serviceId: 'ag', aiUse: 'ask', ...over }) as VaultSummary;
const services = [{ id: 'ag', name: 'Allan Gray' } as ServiceSummary];

const rows = (over: Partial<Parameters<typeof skillRows>[0]>) =>
  skillRows({
    procedures: [],
    skills: [],
    services,
    logins: [login({})],
    agents: [],
    now: NOW,
    ...over,
  });

describe('Agent Hub skill rows', () => {
  it('names staff, Vasco and only live chosen agents for a published procedure', () => {
    const [row] = rows({
      procedures: [procedure({ vasco: true, agentIds: ['a1', 'a2', 'a3'] })],
      agents: [
        agent({}),
        agent({ id: 'a2', name: 'Expired', expiresAt: '2026-12-01T00:00:00Z' }),
        agent({ id: 'a3', name: 'Paused', status: 'paused' }),
      ],
    });
    expect(row.audience).toEqual(['Staff', 'Vasco', 'Claude']);
    expect(row.uses).toBe('Any system');
  });

  it('says a new draft or a suspended procedure reaches nobody, but a draft of a published one does', () => {
    const [draft, suspended, edited] = rows({
      procedures: [
        procedure({ id: 'a', title: 'A', state: 'draft', publishedVersion: null }),
        procedure({ id: 'b', title: 'B', state: 'suspended', publishedVersion: null }),
        procedure({ id: 'c', title: 'C', state: 'draft', version: 3, publishedVersion: 2 }),
      ],
    });
    expect(draft.audience).toEqual([]);
    expect(suspended.audience).toEqual([]);
    expect(edited.audience).toEqual(['Staff']);
    expect([draft, suspended, edited].map((r) => r.status.label)).toEqual([
      'Draft',
      'Suspended',
      'Published v2, draft v3',
    ]);
    expect(edited.draft).toBe(true);
  });

  it('names who the published version reaches while a newer draft waits, not who the draft names', () => {
    const [shared, unshared] = rows({
      procedures: [
        procedure({
          id: 'a',
          title: 'A',
          state: 'draft',
          version: 3,
          publishedVersion: 2,
          vasco: false,
          agentIds: [],
          live: { serviceId: null, agentIds: ['a1'], vasco: true },
        }),
        procedure({
          id: 'b',
          title: 'B',
          state: 'draft',
          version: 2,
          publishedVersion: 1,
          vasco: true,
          agentIds: ['a1'],
          live: { serviceId: null, agentIds: [], vasco: false },
        }),
      ],
      agents: [agent({})],
    });
    expect(shared.audience).toEqual(['Staff', 'Vasco', 'Claude']);
    expect(unshared.audience).toEqual(['Staff']);
  });

  it('leaves out a chosen agent whose connection does not reach the procedure’s system', () => {
    const agents = [
      agent({ serviceIds: ['ag'] }),
      agent({ id: 'a2', name: 'Elsewhere', serviceIds: ['other'] }),
      agent({ id: 'a3', name: 'Everywhere', serviceIds: null }),
    ];
    const agentIds = ['a1', 'a2', 'a3'];
    expect(
      rows({ procedures: [procedure({ serviceId: 'ag', agentIds })], agents })[0].audience,
    ).toEqual(['Staff', 'Claude', 'Everywhere']);
    expect(rows({ procedures: [procedure({ agentIds })], agents })[0].audience).toEqual([
      'Staff',
      'Claude',
      'Elsewhere',
      'Everywhere',
    ]);
  });

  it('gives a sign-in skill to the agents that reach its system, unless its logins are hidden from AI', () => {
    const agents = [
      agent({ serviceIds: ['ag'] }),
      agent({ id: 'a2', name: 'Elsewhere', serviceIds: ['other'] }),
    ];
    expect(rows({ skills: [skill({})], agents })[0].audience).toEqual(['Claude']);
    expect(
      rows({ skills: [skill({})], agents, logins: [login({ aiUse: 'off' })] })[0].audience,
    ).toEqual([]);
    const own = rows({ skills: [skill({ credentialId: 'l1' })], agents })[0];
    expect(own.uses).toBe('Broker');
    expect(rows({ skills: [skill({ credentialId: 'gone' })], agents })[0]).toMatchObject({
      uses: 'A removed login',
      audience: [],
    });
  });

  it('marks an agent author and sorts both kinds by title', () => {
    const list = rows({
      procedures: [procedure({ title: 'beta' })],
      skills: [skill({ name: 'Alpha', updatedBy: 'AI agent · Claude' })],
    });
    expect(list.map((r) => [r.title, r.kind, r.byAgent])).toEqual([
      ['Alpha', 'signin', 'AI agent · Claude'],
      ['beta', 'procedure', null],
    ]);
  });

  it('puts suggestions first, newest first, waiting and in use by nobody', () => {
    const suggestion = (over: Partial<SkillSuggestion>): SkillSuggestion => ({
      ...skill({}),
      id: 'g1',
      replaces: null,
      note: '',
      connectionId: 'a1',
      connectionName: 'Claude',
      suggestedAt: '2026-12-21T09:00:00Z',
      ...over,
    });
    const list = rows({
      procedures: [procedure({ title: 'Alpha' })],
      skills: [skill({})],
      agents: [agent({ serviceIds: ['ag'] })],
      suggestions: [
        suggestion({ name: 'Older' }),
        suggestion({
          id: 'g2',
          name: 'Newer',
          replaces: 's1',
          credentialId: 'l1',
          connectionName: 'ChatGPT',
          suggestedAt: '2026-12-21T09:30:00Z',
        }),
      ],
    });
    expect(list.map((r) => [r.title, r.waiting])).toEqual([
      ['Newer', true],
      ['Older', true],
      ['Alpha', false],
      ['Sign in', false],
    ]);
    expect(list[0]).toMatchObject({
      detail: 'Sign-in skill · suggested by ChatGPT · a change',
      uses: 'Broker',
      audience: [],
      status: { label: 'Waiting for you', tone: 'warn' },
      byAgent: 'ChatGPT',
    });
    expect(list[1].detail).toBe('Sign-in skill · suggested by Claude');
  });

  it('lists suggested procedures among what waits, in the system of the procedure they change', () => {
    const suggested = (over: Partial<ProcedureSuggestion>): ProcedureSuggestion => ({
      id: 'q1',
      revision: 'r',
      procedureId: null,
      baseVersion: null,
      baseTitle: null,
      title: 'New one',
      category: '',
      whenToUse: '',
      requirements: '',
      steps: ['One'],
      stopWhen: '',
      completion: 'Done',
      note: '',
      connectionId: 'a1',
      connectionName: 'Claude',
      suggestedAt: '2026-12-21T09:15:00Z',
      ...over,
    });
    const list = rows({
      procedures: [procedure({ serviceId: 'ag' })],
      procedureSuggestions: [
        suggested({}),
        suggested({
          id: 'q2',
          procedureId: 'p1',
          title: 'Reconcile',
          suggestedAt: '2026-12-21T09:45:00Z',
        }),
      ],
    });
    expect(list.slice(0, 2).map((r) => [r.id, r.kind, r.waiting, r.serviceId, r.uses])).toEqual([
      ['q2', 'procedure', true, 'ag', 'Allan Gray'],
      ['q1', 'procedure', true, null, 'Any system'],
    ]);
    expect(list[0].detail).toBe('Procedure · suggested by Claude · a change');
    expect(list[1].detail).toBe('Procedure · suggested by Claude');
    expect(list[2]).toMatchObject({ id: 'p1', waiting: false });
  });

  it('labels a published procedure with its version', () => {
    expect(procedureStatus(procedure({ version: 4, publishedVersion: 4 }))).toEqual({
      label: 'Published v4',
      tone: 'ok',
    });
  });
});
