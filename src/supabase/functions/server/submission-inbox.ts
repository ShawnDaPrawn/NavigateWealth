/**
 * The Submissions inbox, read in one go: who has each submission's task, and
 * which client each one is from.
 */
import type { BoardAgent } from '../../../shared/task-agents.ts';
import type { ClientAccessCaller } from './client-access.ts';
import { clientFinder } from './client-match.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { signedInClientId, submissionRows } from './repositories/submissions-repository.ts';
import { currentLinks } from './repositories/task-activity.ts';
import { boardAgents } from './repositories/task-agents.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { senderOf } from './submission-client.ts';
import {
  isSignUp,
  openSubmission,
  tasksOf,
  type FollowedSubmission,
  type FollowedTask,
} from './submission-tasks.ts';
import { clientBook, label, openFrom } from './task-client.ts';

const log = createModuleLogger('submission-inbox');

interface NamedTask extends FollowedTask {
  owner?: string;
  reviewer?: string;
  maker?: string;
  /** The agent that has it, or did it. */
  agent?: BoardAgent;
}
export type InboxSubmission = Omit<FollowedSubmission, 'task'> & { task?: NamedTask };

/** Who made each task and who has it, by name. The inbox still loads without them. */
export async function nameTasks(rows: FollowedSubmission[]): Promise<InboxSubmission[]> {
  if (!rows.some(({ task }) => task)) return rows;
  const orNone = async <T>(what: string, read: () => Promise<T>) => {
    try {
      return await read();
    } catch {
      log.warn('The inbox was read without its ' + what);
      return null;
    }
  };
  const [staff, agents] = await Promise.all([
    orNone('staff names', () => personnelProfiles.listAll('Name the staff on submission tasks')),
    orNone('agents', boardAgents),
  ]);
  const names = new Map(
    (staff ?? []).flatMap((person) => {
      const name = [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim();
      return name ? [[person.id, name] as const] : [];
    }),
  );
  const nameOf = (id?: string) => (id ? names.get(id) : undefined);
  return rows.map(({ task, ...row }) => {
    if (!task) return row;
    const held = agents?.get(task.id);
    return {
      ...row,
      task: {
        ...task,
        owner: nameOf(task.ownerId),
        reviewer: nameOf(task.reviewerId),
        maker: task.madeByAgent ? task.madeByAgent + ' (agent)' : nameOf(task.madeBy),
        // A task made again under the same ID is not the agent's.
        ...(held &&
          held.created === task.madeAt && {
            agent: { name: held.name, state: held.state, since: held.since },
          }),
      },
    };
  });
}

/** One submission, as the list gives it. */
export async function readSubmission(id: string): Promise<InboxSubmission | null> {
  const row = await openSubmission(id);
  return row ? (await nameTasks([row]))[0] : null;
}

/** The client of one row in the inbox. `submission-client.ts` says the same, and why, on its page. */
export interface InboxClient {
  client: ReturnType<typeof label>;
  /** Someone is linked, but this member of staff may not open their record. */
  unavailable: boolean;
  /** How many clients it may be, when that is not certain. */
  possible: number;
}

/** Which client each submission is from, by the submission's ID. */
export async function readInboxClients(
  caller: ClientAccessCaller,
): Promise<Record<string, InboxClient>> {
  const rows = (await submissionRows.listAll('Clients in the Submissions inbox')).filter(
    (row) => row?.id && !isSignUp(row),
  );
  const tasks = await tasksOf(rows);
  const [links, book] = await Promise.all([currentLinks([...tasks.values()]), clientBook()]);
  const find = clientFinder(book);
  const found = rows.map((row) => {
    const known = (id: string | null) => ({ row, id, possible: [] as string[] });
    const signedIn = signedInClientId(row);
    if (signedIn) return known(signedIn);
    if (row.taskId && tasks.has(row.taskId)) return known(links.get(row.taskId) ?? null);
    if (row.clientId !== undefined) return known(row.clientId);
    const { client, possible } = find(senderOf(row));
    return { row, id: client?.id ?? null, possible: possible.map((choice) => choice.client.id) };
  });
  const open = await openFrom(
    book,
    found.flatMap(({ id, possible }) => (id ? [id] : possible)),
    caller,
  );
  return Object.fromEntries(
    found.map(({ row, id, possible }) => {
      const record = id ? open.get(id) : undefined;
      const client = record ? label(record, record.profile?.clientNumber) : null;
      return [
        row.id,
        {
          client,
          unavailable: !!id && !client,
          possible: possible.filter((choice) => open.has(choice)).length,
        },
      ];
    }),
  );
}
