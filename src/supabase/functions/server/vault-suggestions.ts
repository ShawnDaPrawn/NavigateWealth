/**
 * Sign-in skills that agents suggest (MCP `suggest_skill`, and the older
 * `save_skill`, which now does the same). A suggestion is for super admins
 * only: no agent reads it until one of them publishes it under Agent Hub →
 * Skills, which writes the skill and removes the suggestion. Discarding it
 * removes it too, so the store holds only what is waiting (GUIDELINES §21.1).
 *
 * Each agent has one suggestion per login and title: suggesting the same
 * title again replaces its earlier one. An agent may have MAX_WAITING
 * suggestions waiting at once, so a loop cannot fill the review list.
 *
 * A publish or discard first claims the suggestion: it swaps the revision the
 * reviewer saw for a claim, in one conditional write. Only one request can do
 * that, and an agent's newer text (a new revision) makes it fail instead of
 * being removed unseen. Agents write only over the revision they read, so
 * nothing changes a claimed suggestion; a claim left by a request that died
 * lapses after CLAIM_TTL_MS. (Codex review on #876.) Procedures agents
 * suggest (`vault-procedure-suggestions.ts`) wait the same way, with the
 * helpers exported here.
 */
import type {
  Skill,
  SkillInput,
  SkillSuggestion,
  SuggestionPublish,
} from '../../../shared/password-manager.ts';
import { entries, revealSecret, summary } from './repositories/password-vault.ts';
import type { KvRepository } from './repositories/kv-repository.ts';
import {
  procedureSuggestions,
  skills,
  suggestions,
  type StoredConnection,
} from './repositories/vault-store.ts';
import { recordEvent } from './vault-events.ts';
import { canSee, passwordMode } from './vault-policy.ts';
import { allSkills, createSkill, skillInput, stableId, updateSkill } from './vault-skills.ts';

/** A login's own skills, past which an agent suggests a change instead of another. */
export const MAX_LOGIN_SKILLS = 30;
/** Suggestions one agent may have waiting for review. */
export const MAX_WAITING = 20;
/** The review list reads this many at most (§21.3); MAX_WAITING keeps it far below. */
const LIST_LIMIT = 200;
/** Whole-store reads stop here (§21.3): agents × MAX_WAITING stays well under it. */
const MAX_PAGES = 10;
const CLAIM = 'claim:';
const CLAIM_TTL_MS = 5 * 60_000;

export class SuggestionError extends Error {}

const claimOf = () => CLAIM + Date.now() + ':' + crypto.randomUUID();
/** A publish or discard of this suggestion is under way. */
export const isClaimed = (row: { revision: string }, now = Date.now()) =>
  row.revision.startsWith(CLAIM) &&
  now - Number(row.revision.slice(CLAIM.length).split(':')[0]) < CLAIM_TTL_MS;

/** Every suggestion in one store, a page at a time. */
async function everyIn<T>(store: KvRepository<T>) {
  const all: T[] = [];
  let startAfter: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { items, nextCursor } = await store.list({ limit: LIST_LIMIT, startAfter });
    all.push(...items);
    if (!nextCursor) break;
    startAfter = nextCursor;
  }
  return all;
}

/** The first page of a store's suggestions for the review list, newest first. */
export async function listIn<T extends { suggestedAt: string }>(store: KvRepository<T>) {
  const page = await store.list({ limit: LIST_LIMIT });
  return {
    items: page.items.sort((a, b) => b.suggestedAt.localeCompare(a.suggestedAt)),
    more: page.nextCursor !== null,
  };
}

const BUSY =
  'A super admin is reviewing this suggestion right now. Suggest it again in a few minutes.';

/**
 * Checks an agent may add or replace the suggestion `prior` names: not while
 * a reviewer holds it, and a new one only below MAX_WAITING, counting its
 * sign-in skills and procedures together.
 */
export async function mayWrite(conn: StoredConnection, prior: { revision: string } | null) {
  if (prior && isClaimed(prior)) throw new SuggestionError(BUSY);
  if (prior) return;
  const [a, b] = await Promise.all([everyIn(suggestions), everyIn(procedureSuggestions)]);
  if ([...a, ...b].filter((s) => s.connectionId === conn.id).length >= MAX_WAITING)
    throw new SuggestionError(
      'You have ' +
        MAX_WAITING +
        ' suggestions waiting for a super admin. Ask the person you are working for to review them before you suggest more.',
    );
}

/** Writes over exactly what the agent read, so a reviewer's claim is never overwritten. */
export async function writeOver<T>(
  store: KvRepository<T>,
  id: string,
  row: T,
  prior: { revision: string } | null,
) {
  const written = prior
    ? await store.putIf(id, row, 'revision', prior.revision)
    : await store.putIfAbsent(id, row);
  if (!written) throw new SuggestionError(BUSY);
}

/** Takes the suggestion the reviewer saw, so no other request can. */
export async function claimIn<T extends { revision: string }>(
  store: KvRepository<T>,
  id: string,
  revision: string,
) {
  const row = await store.get(id);
  if (!row) return { ok: false as const, reason: 'gone' as const };
  if (isClaimed(row)) return { ok: false as const, reason: 'busy' as const };
  const held = claimOf();
  if (
    row.revision !== revision ||
    !(await store.putIf(id, { ...row, revision: held }, 'revision', revision))
  )
    return { ok: false as const, reason: 'changed' as const };
  // Puts it back as `next` (by default as it was) after a refusal.
  const release = (next: T = row) => store.putIf(id, next, 'revision', held);
  return { ok: true as const, row, release };
}

export interface SuggestArgs {
  login_id: string;
  title: string;
  when_to_use: string;
  instructions: string;
  note?: string;
}

/** Sign-in skills waiting for review, newest first. */
export const listSuggestions = () => listIn(suggestions);

/** An agent's suggestion for one login it can see. Nothing is published. */
export async function suggestSkill(conn: StoredConnection, args: SuggestArgs) {
  if (conn.writesSkills !== true) throw new SuggestionError('You may not suggest skills.');
  const entry = await entries.get(args.login_id);
  const item = entry && (await summary(entry));
  if (!entry || !item || !canSee(conn, item)) throw new SuggestionError('Unknown login.');
  const parsed = skillInput.safeParse({
    name: args.title,
    whenToUse: args.when_to_use,
    instructions: args.instructions,
    serviceId: item.serviceId,
    credentialId: item.id,
  });
  if (!parsed.success)
    throw new SuggestionError(
      parsed.error.issues[0]?.message ?? 'Give the skill a title and instructions.',
    );
  const input = parsed.data;
  // Once published, every agent reads the skill, so a password in it would be
  // handed to all of them. But the check answers "is this text the password?",
  // so it runs only for an agent that already holds the current password (may
  // receive it freely, or has received it since it last changed). For any other
  // agent it would be a guessing oracle that bypasses passwordMode (Codex
  // review on #573, P1).
  const holdsPassword =
    passwordMode(conn, item) === 'go' ||
    (entry.exposure ?? []).some((e) => e.connectionId === conn.id);
  if (holdsPassword) {
    const { password } = await revealSecret(entry);
    const text = input.name + '\n' + input.whenToUse + '\n' + input.instructions;
    if (password.length >= 4 && text.includes(password))
      throw new SuggestionError(
        'Remove the password from the skill. Skills must never contain one.',
      );
  }

  const own = (await allSkills()).filter((k) => k.credentialId === item.id);
  const same = own.find((k) => k.name.trim().toLowerCase() === input.name.toLowerCase());
  if (!same && own.length >= MAX_LOGIN_SKILLS)
    throw new SuggestionError(
      'This login already has ' +
        MAX_LOGIN_SKILLS +
        ' skills of its own. Suggest a change to one of them (use its exact title) instead of adding another.',
    );
  const id = await stableId('suggestion', conn.id, item.id, input.name.toLowerCase());
  const prior = await suggestions.get(id);
  await mayWrite(conn, prior);
  const row: SkillSuggestion = {
    ...input,
    id,
    revision: crypto.randomUUID(),
    replaces: same?.id ?? null,
    note: (args.note ?? '').trim(),
    connectionId: conn.id,
    connectionName: conn.name,
    suggestedAt: new Date().toISOString(),
  };
  await writeOver(suggestions, id, row, prior);
  await recordEvent({
    actorKind: 'connection',
    actorId: conn.id,
    actorName: conn.name,
    credentialId: item.id,
    credentialName: item.name,
    action: 'Suggested skill',
    detail: row.name + (same ? ' (a change to the published skill)' : ''),
    outcome: 'ok',
  });
  return {
    status: 'suggested',
    skill: row.name,
    login: item.name,
    changes: same ? same.name : null,
    next: 'A super admin reviews it under Agent Hub → Skills. No agent follows it until it is published.',
  };
}

export type Refusal = 'gone' | 'changed' | 'busy' | 'skill-changed' | 'now-a-change' | 'duplicate';
export type PublishOutcome =
  | { ok: true; skill: Skill; suggestion: SkillSuggestion }
  | { ok: false; reason: Refusal; title?: string };

const sameTitle = (k: Skill, input: SkillInput) =>
  k.credentialId === input.credentialId &&
  (input.credentialId !== null || k.serviceId === input.serviceId) &&
  k.name.trim().toLowerCase() === input.name.trim().toLowerCase();

/**
 * Publishes a suggestion as the reviewer edited it (`input` already placed
 * under its login's service). It replaces the skill it named if that is still
 * there, unless someone changed it after the reviewer looked. A skill of the
 * same title published since the agent suggested it turns the suggestion into
 * a change to that skill, for the reviewer to look at again.
 */
export async function publishSuggestion(
  id: string,
  edit: Omit<SuggestionPublish, 'skill'>,
  input: SkillInput,
  reviewer: string,
): Promise<PublishOutcome> {
  const held = await claimIn(suggestions, id, edit.revision);
  if (!held.ok) return held;
  const { row: suggestion, release } = held;
  try {
    const current = suggestion.replaces ? await skills.get(suggestion.replaces) : null;
    const twin = (await allSkills()).find((k) => k.id !== current?.id && sameTitle(k, input));
    if (twin) {
      const repoint = !current && sameTitle(twin, suggestion);
      await release(
        repoint ? { ...suggestion, replaces: twin.id, revision: crypto.randomUUID() } : suggestion,
      );
      return { ok: false, reason: repoint ? 'now-a-change' : 'duplicate', title: twin.name };
    }
    const by = 'AI agent · ' + suggestion.connectionName + ', approved by ' + reviewer;
    const skill = current
      ? await updateSkill(current, input, edit.skillRevision ?? '', by)
      : await createSkill(input, by);
    if (!skill) {
      await release();
      return { ok: false, reason: 'skill-changed' };
    }
    await suggestions.remove(id);
    return { ok: true, skill, suggestion };
  } catch (error) {
    await release();
    throw error;
  }
}

/** Removes the suggestion the reviewer saw, and nothing newer. */
export async function discardSuggestion(id: string, revision: string) {
  const held = await claimIn(suggestions, id, revision);
  if (!held.ok) return held;
  await suggestions.remove(id);
  return { ok: true as const, suggestion: held.row };
}

/** Removes the suggestions for a login that no longer exists. */
export async function dropSuggestionsFor(credentialId: string) {
  const gone = (await everyIn(suggestions))
    .filter((s) => s.credentialId === credentialId)
    .map((s) => s.id);
  if (gone.length) await suggestions.removeMany(gone);
}
