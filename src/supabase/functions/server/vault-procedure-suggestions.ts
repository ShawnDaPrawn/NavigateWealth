/**
 * Procedures that agents suggest (MCP `suggest_procedure`): a change to one
 * shared with the agent, or a new one. Like sign-in skill suggestions
 * (`vault-suggestions.ts`), each waits for a super admin under Agent Hub →
 * Skills and no one follows it until it is published. Publishing goes through
 * the operating manual's own editor and route, which keep versions and
 * sharing; the agent never chooses who a procedure reaches. Once the reviewer
 * has published it, saved it as a draft or discarded it, the suggestion is
 * removed here.
 *
 * Each agent has one suggestion per procedure (or per new title): suggesting
 * again replaces its earlier one.
 */
import type { ProcedureSuggestion } from '../../../shared/password-manager.ts';
import { readManualEntry } from './repositories/operating-manual.ts';
import { procedureSuggestions, type StoredConnection } from './repositories/vault-store.ts';
import { procedureText } from './manual-fields.ts';
import { recordEvent } from './vault-events.ts';
import { agentOf } from './vault-skill-library.ts';
import { stableId } from './vault-skills.ts';
import { claimIn, listIn, mayWrite, SuggestionError, writeOver } from './vault-suggestions.ts';

export interface ProcedureArgs {
  procedure_id?: string;
  title: string;
  category?: string;
  when_to_use: string;
  requirements?: string;
  steps: string[];
  stop_when?: string;
  completion: string;
  note?: string;
}

/** The argument each field of the procedure came from, to name it in a refusal. */
const ARG: Record<string, string> = {
  whenToUse: 'when_to_use',
  stopWhen: 'stop_when',
};

/** Procedures waiting for review, newest first. */
export const listProcedureSuggestions = () => listIn(procedureSuggestions);

/** An agent's suggestion for a procedure it can read, or a new one. Nothing is published. */
export async function suggestProcedure(conn: StoredConnection, args: ProcedureArgs) {
  if (conn.writesSkills !== true) throw new SuggestionError('You may not suggest skills.');
  const base = args.procedure_id ? await readManualEntry(args.procedure_id, agentOf(conn)) : null;
  if (args.procedure_id && !base)
    throw new SuggestionError('Unknown procedure. Use an id that search_skills gave you.');
  const parsed = procedureText.safeParse({
    title: args.title,
    category: args.category ?? base?.category ?? '',
    whenToUse: args.when_to_use,
    requirements: args.requirements ?? '',
    steps: args.steps.map((s) => s.trim()).filter(Boolean),
    stopWhen: args.stop_when ?? '',
    completion: args.completion,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const name = String(issue?.path[0] ?? 'procedure');
    throw new SuggestionError((ARG[name] ?? name) + ': ' + (issue?.message ?? 'Check it.'));
  }
  const text = parsed.data;
  if (!text.steps.length || !text.whenToUse || !text.completion)
    throw new SuggestionError('Give the procedure when_to_use, steps and completion.');

  const id = await stableId(
    'procedure-suggestion',
    conn.id,
    base ? base.id : 'new\n' + text.title.toLowerCase(),
  );
  const prior = await procedureSuggestions.get(id);
  await mayWrite(conn, prior);
  const row: ProcedureSuggestion = {
    ...text,
    id,
    revision: crypto.randomUUID(),
    procedureId: base?.id ?? null,
    baseVersion: base?.version ?? null,
    baseTitle: base?.title ?? null,
    note: (args.note ?? '').trim(),
    connectionId: conn.id,
    connectionName: conn.name,
    suggestedAt: new Date().toISOString(),
  };
  await writeOver(procedureSuggestions, id, row, prior);
  await recordEvent({
    actorKind: 'connection',
    actorId: conn.id,
    actorName: conn.name,
    credentialId: null,
    credentialName: null,
    action: 'Suggested procedure',
    detail: row.title + (base ? ' (a change to “' + base.title + '”)' : ''),
    outcome: 'ok',
  });
  return {
    status: 'suggested',
    procedure: row.title,
    changes: base?.title ?? null,
    next: 'A super admin reviews it under Agent Hub → Skills. No one follows it until it is published.',
  };
}

/**
 * Removes the suggestion the reviewer worked from once they have published
 * it, saved it as a draft or discarded it. Newer text the agent sent since
 * stays waiting.
 */
export async function settleProcedureSuggestion(id: string, revision: string) {
  const held = await claimIn(procedureSuggestions, id, revision);
  if (!held.ok) return held;
  await procedureSuggestions.remove(id);
  return { ok: true as const, suggestion: held.row };
}
