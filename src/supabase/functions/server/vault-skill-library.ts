/**
 * The Agent Hub's one skill list, as an outside agent reads it over MCP
 * (`search_skills`, `get_skill`): published procedures shared with the agent,
 * and the sign-in skills of the logins it can see. Each rule is the one the
 * older tools apply, so the new tools show nothing the old ones would hide:
 *
 * - a procedure comes from `operating_manual_search` with the agent's own
 *   audience (its published version, shared with this agent, in its reach);
 * - a login's own skill needs that login visible (`canSee`); a skill shared by
 *   every login of a service needs one of those logins visible, as get_skills
 *   gives it only with a login.
 */
import type { ManualEntry } from '../../../shared/operating-manual.ts';
import {
  NAVIGATE_WEALTH_SERVICE_ID,
  type Skill,
  type VaultSummary,
} from '../../../shared/password-manager.ts';
import { readManualEntry, searchManual } from './repositories/operating-manual.ts';
import { allSummaries } from './repositories/password-vault.ts';
import { skills as skillStore, type StoredConnection } from './repositories/vault-store.ts';
import { recordEvent } from './vault-events.ts';
import { canSee, reachesService } from './vault-policy.ts';
import { allServices, allSkills } from './vault-skills.ts';

/** Sign-in skills in one answer; past this the agent narrows the search. */
export const SIGN_IN_RESULTS = 20;

export class SkillLookupError extends Error {}

export interface SkillSearch {
  query?: string;
  service_id?: string;
  login_id?: string;
}

export const agentOf = (conn: StoredConnection) => ({
  agentId: conn.id,
  serviceIds: conn.serviceIds,
});

/** The logins this agent can see, and the sign-in skills they make readable. */
async function readableSkills(conn: StoredConnection) {
  const [skills, rows] = await Promise.all([allSkills(), allSummaries()]);
  const logins = rows.map((r) => r.summary).filter((s) => canSee(conn, s));
  const loginById = new Map(logins.map((s) => [s.id, s] as const));
  const readable = skills.filter((k) =>
    k.credentialId
      ? loginById.has(k.credentialId)
      : logins.some((s) => s.serviceId === k.serviceId),
  );
  return { readable, loginById };
}

const forWhom = (k: Skill, login: VaultSummary | undefined, system: string) =>
  k.credentialId ? 'the login “' + (login?.name ?? 'unknown') + '”' : 'every ' + system + ' login';

async function event(conn: StoredConnection, action: string, detail: string, login?: VaultSummary) {
  await recordEvent({
    actorKind: 'connection',
    actorId: conn.id,
    actorName: conn.name,
    credentialId: login?.id ?? null,
    credentialName: login?.name ?? null,
    action,
    detail,
    outcome: 'ok',
  });
}

/**
 * Procedures first (the firm's approved way to do the job), then sign-in
 * skills (how to work with a system's logins). Words must all appear.
 */
export async function searchSkills(conn: StoredConnection, args: SkillSearch) {
  const query = (args.query ?? '').trim();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const { readable, loginById } = await readableSkills(conn);
  let serviceId = args.service_id;
  let login: VaultSummary | undefined;
  if (args.login_id) {
    login = loginById.get(args.login_id);
    if (!login) throw new SkillLookupError('Unknown login. Find one with search_logins.');
    if (serviceId && serviceId !== login.serviceId)
      throw new SkillLookupError('That login is in another system. Leave out service_id.');
    serviceId = login.serviceId;
  }
  if (serviceId && !reachesService(conn, serviceId)) return { results: [], more: false };

  const services = new Map((await allServices()).map((s) => [s.id, s.name] as const));
  const procedures = await searchManual(query, agentOf(conn), serviceId);
  const signIn = readable
    .filter((k) => {
      // For one login: its own skills and those every login of its system shares.
      if (login && k.credentialId && k.credentialId !== login.id) return false;
      if (serviceId && k.serviceId !== serviceId) return false;
      const owner = k.credentialId ? loginById.get(k.credentialId) : undefined;
      const text = [k.name, k.whenToUse, k.instructions, services.get(k.serviceId), owner?.name]
        .join(' ')
        .toLowerCase();
      return words.every((w) => text.includes(w));
    })
    // By system; within one, what every login shares before one login's own (as get_skills).
    .sort(
      (a, b) =>
        (services.get(a.serviceId) ?? '').localeCompare(services.get(b.serviceId) ?? '') ||
        Number(Boolean(a.credentialId)) - Number(Boolean(b.credentialId)) ||
        a.name.localeCompare(b.name),
    );

  const results = [
    ...procedures.map((p) => ({
      id: p.id,
      kind: 'procedure' as const,
      title: p.title,
      when_to_use: p.whenToUse,
      category: p.category,
      version: p.version,
      steps: p.steps.length,
    })),
    ...signIn.slice(0, SIGN_IN_RESULTS).map((k) => {
      const system = services.get(k.serviceId) ?? 'an unknown system';
      return {
        id: k.id,
        kind: 'sign-in' as const,
        title: k.name,
        when_to_use: k.whenToUse,
        system,
        service_id: k.serviceId,
        for: forWhom(k, k.credentialId ? loginById.get(k.credentialId) : undefined, system),
        ...(k.credentialId ? { login_id: k.credentialId } : {}),
      };
    }),
  ];
  await event(
    conn,
    'Searched skills',
    [
      ...procedures.map((p) => p.id + ' v' + p.version),
      ...(signIn.length ? [signIn.length + ' sign-in skills'] : []),
    ].join(', '),
    login,
  );
  return {
    results,
    // The manual answers an agent with at most four procedures.
    more: procedures.length >= 4 || signIn.length > SIGN_IN_RESULTS,
    next: results.length
      ? 'Read one with get_skill before you start.'
      : 'Nothing matches. Try other words, or ask the person you are working for.',
  };
}

function renderProcedure(p: ManualEntry) {
  return [
    '# ' + p.title,
    'Procedure, version ' + p.version + (p.category ? ' · ' + p.category : ''),
    ...(p.whenToUse ? ['', 'When to use it: ' + p.whenToUse] : []),
    ...(p.requirements ? ['', '## Before you start', p.requirements] : []),
    '',
    '## Steps',
    ...p.steps.map((step, i) => i + 1 + '. ' + step),
    ...(p.stopWhen ? ['', '## Stop and ask when', p.stopWhen] : []),
    ...(p.completion ? ['', '## Done when', p.completion] : []),
    '',
    '## Always',
    '- A procedure never authorises an action. If a step would act on a client’s account, contact anyone or submit anything outside Navigate Wealth, stop and ask the person you are working for.',
    '- Leave client details, passwords and one-time codes out of anything you write back.',
  ].join('\n');
}

function renderSignIn(k: Skill, system: string, login: VaultSummary | undefined) {
  return [
    '# ' + k.name,
    'Sign-in skill for ' + forWhom(k, login, system) + ' (' + system + ')',
    ...(k.whenToUse ? ['', 'When to use it: ' + k.whenToUse] : []),
    '',
    k.instructions,
    '',
    '## Always',
    '- To sign in, get the username and password with get_login. Never paste a password anywhere but the sign-in page.',
    k.credentialId
      ? '- This adds to the skills every ' +
        system +
        ' login shares (search_skills with this login_id lists them). Where they differ, follow this one.'
      : '- A login can have skills of its own that add to this one: search_skills with its login_id lists them.',
    ...(k.serviceId === NAVIGATE_WEALTH_SERVICE_ID
      ? ['- For the admin panel’s modules and their addresses, read get_platform_guide.']
      : []),
    '- Stop and ask the person you are working for before you submit anything you were not clearly asked to submit.',
  ].join('\n');
}

/** The procedure was published again after a card was linked to one version of it. */
export class SkillChangedError extends SkillLookupError {}

/**
 * One skill from search_skills, in full, as Markdown for the agent to read.
 * `version` is the one a card is linked to: no other version is given instead.
 */
export async function getSkill(conn: StoredConnection, id: string, version?: number) {
  const stored = await skillStore.get(id);
  if (stored) {
    const { readable, loginById } = await readableSkills(conn);
    if (readable.some((k) => k.id === id)) {
      const services = await allServices();
      const system = services.find((s) => s.id === stored.serviceId)?.name ?? 'an unknown system';
      const login = stored.credentialId ? loginById.get(stored.credentialId) : undefined;
      await event(conn, 'Read skill', stored.name, login);
      return renderSignIn(stored, system, login);
    }
  }
  const procedure = await readManualEntry(id, agentOf(conn));
  if (procedure) {
    if (version !== undefined && procedure.version !== version)
      throw new SkillChangedError('This version is no longer published.');
    await event(conn, 'Read procedure', procedure.id + ' v' + procedure.version);
    return renderProcedure(procedure);
  }
  throw new SkillLookupError('Unknown skill. Find one with search_skills.');
}
