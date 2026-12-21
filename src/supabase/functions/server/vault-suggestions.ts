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
 */
import type {
  Skill,
  SkillInput,
  SkillSuggestion,
  SuggestionPublish,
} from '../../../shared/password-manager.ts';
import { entries, revealSecret, summary } from './repositories/password-vault.ts';
import { skills, suggestions, type StoredConnection } from './repositories/vault-store.ts';
import { recordEvent } from './vault-events.ts';
import { canSee, passwordMode } from './vault-policy.ts';
import { allSkills, createSkill, skillInput, stableId, updateSkill } from './vault-skills.ts';

/** A login's own skills, past which an agent suggests a change instead of another. */
export const MAX_LOGIN_SKILLS = 30;
/** Suggestions one agent may have waiting for review. */
export const MAX_WAITING = 20;
/** The review list reads this many at most (§21.3); MAX_WAITING keeps it far below. */
const LIST_LIMIT = 200;

export class SuggestionError extends Error {}

export interface SuggestArgs {
  login_id: string;
  title: string;
  when_to_use: string;
  instructions: string;
  note?: string;
}

/** Everything waiting for review, newest first. */
export async function listSuggestions() {
  const page = await suggestions.list({ limit: LIST_LIMIT });
  return {
    items: page.items.sort((a, b) => b.suggestedAt.localeCompare(a.suggestedAt)),
    more: page.nextCursor !== null,
  };
}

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
  if (!(await suggestions.get(id))) {
    const waiting = (await suggestions.list({ limit: LIST_LIMIT })).items.filter(
      (s) => s.connectionId === conn.id,
    );
    if (waiting.length >= MAX_WAITING)
      throw new SuggestionError(
        'You have ' +
          MAX_WAITING +
          ' suggestions waiting for a super admin. Ask the person you are working for to review them before you suggest more.',
      );
  }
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
  await suggestions.put(id, row);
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

export type PublishOutcome =
  | { ok: true; skill: Skill; suggestion: SkillSuggestion }
  | { ok: false; reason: 'gone' | 'changed' | 'skill-changed' };

/**
 * Publishes a suggestion as the reviewer edited it (`input` already placed
 * under its login's service). It replaces the skill it named if that is still
 * there, unless someone changed it after the reviewer looked.
 */
export async function publishSuggestion(
  id: string,
  edit: Omit<SuggestionPublish, 'skill'>,
  input: SkillInput,
  reviewer: string,
): Promise<PublishOutcome> {
  const suggestion = await suggestions.get(id);
  if (!suggestion) return { ok: false, reason: 'gone' };
  if (suggestion.revision !== edit.revision) return { ok: false, reason: 'changed' };
  const by = 'AI agent · ' + suggestion.connectionName + ', approved by ' + reviewer;
  const current = suggestion.replaces ? await skills.get(suggestion.replaces) : null;
  const skill = current
    ? await updateSkill(current, input, edit.skillRevision ?? '', by)
    : await createSkill(input, by);
  if (!skill) return { ok: false, reason: 'skill-changed' };
  await suggestions.remove(id);
  return { ok: true, skill, suggestion };
}

/** Removes the suggestions for a login that no longer exists. */
export async function dropSuggestionsFor(credentialId: string) {
  const { items } = await suggestions.list({ limit: LIST_LIMIT });
  const gone = items.filter((s) => s.credentialId === credentialId).map((s) => s.id);
  if (gone.length) await suggestions.removeMany(gone);
}
