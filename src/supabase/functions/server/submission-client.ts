/**
 * The client a submission is from. In order:
 *
 *  1. they were signed in, so it is known;
 *  2. it has a task: the task's client is the submission's, and is changed there;
 *  3. a member of staff said who it is, or that it is nobody on the client list;
 *  4. what they typed matches one client's record.
 *
 * A match that is not certain links nobody: a person is offered who it may be.
 */
import type { ClientAccessCaller } from './client-access.ts';
import { recipientFor } from './client-adviser-recipient.ts';
import { matchClient, type ClientMatch, type Sender, type Shared } from './client-match.ts';
import {
  signedInClientId,
  submissionRows,
  type Submission,
} from './repositories/submissions-repository.ts';
import { currentLink } from './repositories/task-activity.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { submissionsService } from './submissions-service.ts';
import { clientBook, label, openClient } from './task-client.ts';

const log = createModuleLogger('submission-client');

type Named = NonNullable<ReturnType<typeof label>>;

export interface SubmissionClient {
  client: Named | null;
  /** Someone is linked, but this member of staff may not open their record. */
  unavailable: boolean;
  /** Who looks after them, when an active adviser does. */
  adviser?: string;
  /** Why this client: who said so. */
  from: 'session' | 'task' | 'staff' | 'match';
  shared: Shared[];
  possible: { client: Named; shared: Shared[] }[];
}

const typed = (payload: Record<string, unknown>, ...names: string[]) =>
  names.map((name) => payload[name]).find((value) => typeof value === 'string' && value) as
    string | undefined;

/** What they typed about themselves. */
export const senderOf = ({ submitterName, submitterEmail, payload }: Submission): Sender => ({
  name: submitterName,
  email: submitterEmail,
  phone: typed(payload, 'phone', 'cellphone', 'mobile'),
});

const match = async (submission: Submission): Promise<ClientMatch> =>
  matchClient(senderOf(submission), await clientBook());

/** Who a task made from this submission is about, or null when that is not certain. */
export async function submissionClientId(submission: Submission): Promise<string | null> {
  const signedIn = signedInClientId(submission);
  if (signedIn) return signedIn;
  if (submission.clientId !== undefined) return submission.clientId;
  return (await match(submission)).client?.id ?? null;
}

/** The client is still worth showing when their adviser cannot be read. */
async function adviserOf(clientId: string): Promise<string | undefined> {
  try {
    return (await recipientFor(clientId)).name || undefined;
  } catch (error) {
    log.warn("A submission's client was read without their adviser", {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

const hasTask = async ({ taskId }: Submission) => !!taskId && !!(await tasks.get(taskId));

/** The client as this member of staff may see them. */
export async function readSubmissionClient(
  submission: Submission,
  caller: ClientAccessCaller,
): Promise<SubmissionClient> {
  const named = async (id: string) => {
    const client = await openClient(caller, id);
    return client && label(client, client.profile?.clientNumber);
  };
  const known = async (id: string | null, from: SubmissionClient['from']) => {
    const client = id ? await named(id) : null;
    const adviser = client ? await adviserOf(client.id) : undefined;
    return {
      client,
      unavailable: !!id && !client,
      ...(adviser && { adviser }),
      from,
      shared: [],
      possible: [],
    };
  };

  const signedIn = signedInClientId(submission);
  if (signedIn) return known(signedIn, 'session');
  if (await hasTask(submission))
    return known((await currentLink(submission.taskId!))?.clientId ?? null, 'task');
  if (submission.clientId !== undefined) return known(submission.clientId, 'staff');

  const { client, shared, possible } = await match(submission);
  const choices = await Promise.all(
    possible.map(async (choice) => ({ ...choice, client: await named(choice.client.id) })),
  );
  return {
    ...(await known(client?.id ?? null, 'match')),
    shared,
    possible: choices.flatMap(({ client, shared }) => (client ? [{ client, shared }] : [])),
  };
}

export type ClientChoice = 'saved' | 'not-found' | 'signed-in' | 'has-task' | 'unavailable';

/** A member of staff says which client it is, or null for nobody on the client list. */
export async function chooseSubmissionClient(
  id: string,
  clientId: string | null,
  caller: ClientAccessCaller,
): Promise<ClientChoice> {
  const submission = await submissionRows.get(id);
  if (!submission) return 'not-found';
  if (signedInClientId(submission)) return 'signed-in';
  if (clientId && !(await openClient(caller, clientId))) return 'unavailable';
  // A task made meanwhile has its client already, so ask about the row being replaced.
  const saved = await submissionsService.change(id, caller.id, async (row) =>
    (await hasTask(row)) ? null : { clientId },
  );
  return saved ? 'saved' : 'has-task';
}
