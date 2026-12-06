/**
 * "Ask my adviser to look at this" — a client hands one of Vasco's answers to
 * a person.
 *
 * Vasco itself only reads. This is the one place Ask Vasco writes, and it does
 * so because a client pressed a button, never because the model decided to: no
 * tool reaches this file.
 *
 * One request becomes:
 *
 *   - a task on the To-Do board, assigned to the client's adviser when they
 *     have one, with the question, Vasco's answer and the client's note;
 *   - an email to that adviser, or to the practice mailbox when nobody is
 *     assigned, so it is seen without anyone opening the board.
 *
 * WHAT IS QUOTED
 * The answer is taken from the stored conversation, not from the request: the
 * browser says which answer, and the server quotes its own copy. A client
 * cannot put words in Vasco's mouth on an adviser's desk.
 *
 * WHAT THE EMAIL SAYS
 * A mailbox is read on phones and forwarded, so the email carries the client's
 * name, their question and their note: the client's own words to their
 * adviser. Vasco's answer, which has their figures in it, stays in the task
 * and in the client's record, both of which check who is reading.
 */

import {
  ADVISER_REQUESTS_PER_DAY,
  ADVISER_TEAM_LABEL,
  answerDigest,
  normaliseAnswer,
  type AdviserRequestSummary,
} from '../../../shared/vasco-adviser-request.ts';
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import { getClientName, loadAdvisorSessionMessages } from './ai-advisor-store.ts';
import { ADMIN_EMAIL } from './constants.ts';
import {
  createEmailTemplate,
  getFooterSettings,
  isEmailConfigured,
  sendEmail,
} from './email-service.ts';
import { resolveClientAdviserUserId } from './fna-intake-adviser-resolver.ts';
import {
  clientProfileId,
  clientProfiles,
  personnelProfiles,
} from './repositories/client-adviser-repository.ts';
import { tasks } from './repositories/tasks-repository.ts';
import {
  adviserRequests,
  type AdviserRequestRecord,
} from './repositories/vasco-adviser-request-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { escapeHtml } from './shared-validation-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type { KvTask } from './tasks-types.ts';

const log = createModuleLogger('vasco-adviser-request');

/** `created_by` on every task raised here. */
export const ADVISER_REQUEST_TASK_AUTHOR = 'ask-vasco';
export const ADVISER_REQUEST_TASK_TAGS = ['ask-vasco', 'client-request'];

/** The task's description field holds 5,000 characters. */
const DESCRIPTION_MAX = 5000;
const TITLE_QUESTION_MAX = 140;
const STORED_QUESTION_MAX = 500;
const EMAIL_QUESTION_MAX = 300;
/** Working days the adviser has before the task shows as overdue. */
const WORKING_DAYS_TO_REPLY = 2;
const DAY_MS = 86_400_000;
/** South Africa keeps UTC+2 all year. */
const SAST_OFFSET_MS = 2 * 3_600_000;

const SHORTENED = '\n[…shortened: the full answer is in their record]';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type AdviserRequestOutcome =
  | { ok: true; request: AdviserRequestSummary; alreadySent: boolean }
  | { ok: false; reason: 'answer-not-found' | 'daily-limit' };

export interface AdviserRequestInput {
  clientId: string;
  /** The client's sign-in address: replies to the email go to them. */
  clientEmail?: string | null;
  sessionId: string;
  /** The answer as the browser shows it, used only to find the stored one. */
  answer: string;
  note?: string | null;
  now?: Date;
}

const summaryOf = (record: AdviserRequestRecord): AdviserRequestSummary => ({
  id: record.id,
  sessionId: record.sessionId,
  answerDigest: record.answerDigest,
  createdAt: record.createdAt,
  sentTo: record.sentTo,
});

const shorten = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('') || null;

/** YYYY-MM-DD, in South African time, `days` working days after `from`. */
export function workingDaysAfter(from: Date, days: number): string {
  let at = from.getTime() + SAST_OFFSET_MS;
  let left = days;
  while (left > 0) {
    at += DAY_MS;
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return new Date(at).toISOString().slice(0, 10);
}

/** "5 December 2026 at 14:32", in South African time. */
function sastDateTime(at: Date): string {
  const local = new Date(at.getTime() + SAST_OFFSET_MS);
  const date = local.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const time = local.toISOString().slice(11, 16);
  return `${date} at ${time}`;
}

export const clientRecordUrl = (clientId: string) =>
  `${SITE_ORIGIN}/admin?${new URLSearchParams({ module: 'clients', clientId }).toString()}`;
export const taskUrl = (taskId: string) =>
  `${SITE_ORIGIN}/admin?${new URLSearchParams({ module: 'tasks', task: taskId }).toString()}`;

interface Recipient {
  /** Staff id the task is assigned to; null when it goes to the practice. */
  id: string | null;
  name: string;
  email: string;
  /** Whether this person can open the To-Do board (admins can; an adviser role cannot). */
  seesTasks: boolean;
}

const PRACTICE: Recipient = { id: null, name: '', email: ADMIN_EMAIL, seesTasks: true };

/** The client's adviser, when one is assigned, active and has an address. */
async function recipientFor(clientId: string): Promise<Recipient> {
  const adviserId = await resolveClientAdviserUserId(clientId);
  if (!adviserId) return PRACTICE;
  const profile = await personnelProfiles.get(adviserId);
  const email = (profile?.email ?? '').trim().toLowerCase();
  if (!profile || profile.status !== 'active' || !EMAIL_RE.test(email)) return PRACTICE;
  const name = [profile.firstName, profile.lastName]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return {
    id: profile.id || adviserId,
    name,
    email,
    seesTasks: profile.role === 'admin' || profile.role === 'super_admin',
  };
}

async function clientNameOf(clientId: string): Promise<string> {
  const name = getClientName(await clientProfiles.get(clientProfileId(clientId)));
  return name === 'the client' ? 'A client' : name;
}

interface Exchange {
  question: string;
  answer: string;
  answerAt: string;
}

/** The stored answer the browser means, and the question that led to it. */
async function findExchange(
  clientId: string,
  sessionId: string,
  answer: string,
): Promise<Exchange | null> {
  const messages = await loadAdvisorSessionMessages(clientId, sessionId);
  const wanted = normaliseAnswer(answer);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== 'assistant' || normaliseAnswer(message.content) !== wanted) continue;
    const asked = messages
      .slice(0, index)
      .reverse()
      .find((earlier) => earlier.role === 'user');
    return {
      question: asked?.content.trim() ?? '',
      answer: message.content.trim(),
      answerAt: message.timestamp,
    };
  }
  return null;
}

/** The task description: plain text, and never longer than the field holds. */
export function describeRequest(input: {
  clientName: string;
  clientId: string;
  at: Date;
  question: string;
  answer: string;
  note: string | null;
  assigned: boolean;
}): string {
  const head = [
    `${input.clientName} pressed "Ask my adviser to look at this" on one of Vasco's answers in the client portal, on ${sastDateTime(input.at)}. They have been told a person will come back to them.`,
    ...(input.assigned
      ? []
      : ['No adviser is assigned to this client, so this task is unassigned.']),
    ...(input.note ? ['', 'THEIR NOTE TO YOU', input.note] : []),
    '',
    'WHAT THEY ASKED VASCO',
    shorten(input.question || '(No question was stored with this answer.)', 1000),
    '',
    'WHAT VASCO ANSWERED',
  ].join('\n');
  const tail = [
    '',
    `Client record: ${clientRecordUrl(input.clientId)}`,
    'The whole conversation is in the Ask Vasco tab of their record.',
    'Vasco explains what is on record and does not give advice.',
  ].join('\n');
  const room = DESCRIPTION_MAX - head.length - tail.length - 2;
  const answer =
    input.answer.length > room
      ? `${input.answer.slice(0, Math.max(0, room - SHORTENED.length)).trimEnd()}${SHORTENED}`
      : input.answer;
  return `${head}\n${answer}\n${tail}`;
}

const paragraph = (line: string) => `<p style="margin:0 0 14px 0;">${escapeHtml(line)}</p>`;
const quoted = (line: string) =>
  `<p style="margin:0 0 14px 0;padding:10px 14px;border-left:3px solid #6d28d9;background:#f5f3ff;">${escapeHtml(line)}</p>`;

async function emailRequest(input: {
  recipient: Recipient;
  clientName: string;
  clientId: string;
  clientEmail: string | null;
  question: string;
  note: string | null;
  taskId: string;
}): Promise<boolean> {
  if (!isEmailConfigured()) return false;
  const { recipient, clientName, question, note } = input;
  const asked = shorten(question || 'a question in Ask Vasco', EMAIL_QUESTION_MAX);
  const opening = `${clientName} was talking to Vasco in the client portal and pressed "Ask my adviser to look at this".`;
  const closing = [
    !recipient.id
      ? "No adviser is assigned to this client, so this came to the practice mailbox and the task is unassigned. Vasco's answer is in the task, and the whole conversation is in the Ask Vasco tab of their record."
      : recipient.seesTasks
        ? "Vasco's answer is in the task raised for you, and the whole conversation is in the Ask Vasco tab of their record."
        : "Vasco's answer and the rest of the conversation are in the Ask Vasco tab of their record. A task has also been raised on the To-Do board.",
    'They have been told a person will come back to them.',
  ];
  const buttonUrl = recipient.seesTasks ? taskUrl(input.taskId) : clientRecordUrl(input.clientId);
  const buttonLabel = recipient.seesTasks ? 'Open the task' : 'Open their record';
  const html = createEmailTemplate(
    paragraph(opening) +
      paragraph('They asked:') +
      quoted(asked) +
      (note ? paragraph('Their note to you:') + quoted(note) : '') +
      closing.map(paragraph).join(''),
    {
      title: 'A client has asked for you',
      greeting: recipient.name ? `Hi ${escapeHtml(recipient.name.split(' ')[0]!)},` : 'Hi,',
      buttonUrl,
      buttonLabel,
      footerSettings: await getFooterSettings(),
    },
  );
  const text = [
    opening,
    '',
    `They asked: ${asked}`,
    ...(note ? ['', `Their note to you: ${note}`] : []),
    '',
    ...closing,
    '',
    `${buttonLabel}: ${buttonUrl}`,
  ].join('\n');
  return sendEmail({
    kind: 'adviser_request_alert',
    to: recipient.email,
    subject: `${clientName} has asked you to look at something`,
    html,
    text,
    ...(input.clientEmail && EMAIL_RE.test(input.clientEmail)
      ? { replyTo: { email: input.clientEmail, name: clientName } }
      : {}),
    // No `clientId`: that files an email under "sent to this client" in their
    // history, and this one goes to staff.
    timeoutMs: 15_000,
  });
}

/** The requests a client has already sent, for the portal to mark answers as sent. */
export async function listAdviserRequests(
  clientId: string,
  sessionId?: string | null,
): Promise<AdviserRequestSummary[]> {
  return (await adviserRequests.list(clientId, sessionId)).map(summaryOf);
}

/**
 * Send one of Vasco's answers to the client's adviser.
 *
 * Sending the same answer twice returns the first request rather than raising
 * a second task, including when the two arrive at the same moment. A failed email does not fail the request: the task is the
 * record, and it is on the board either way.
 */
export async function requestAdviserLook(
  input: AdviserRequestInput,
): Promise<AdviserRequestOutcome> {
  const now = input.now ?? new Date();
  const exchange = await findExchange(input.clientId, input.sessionId, input.answer);
  if (!exchange) return { ok: false, reason: 'answer-not-found' };

  const digest = answerDigest(exchange.answer);
  const same = await adviserRequests.find(input.clientId, input.sessionId, digest);
  if (same) return { ok: true, request: summaryOf(same), alreadySent: true };

  const [recipient, clientName] = await Promise.all([
    recipientFor(input.clientId),
    clientNameOf(input.clientId),
  ]);
  const note = input.note?.trim() || null;
  const at = now.toISOString();

  // Both checks are a single write each, never a read followed by a write.
  // Two tabs sending together would otherwise both read "not sent yet" and
  // "four so far today", and each raise its own task and email.
  //
  // The ceiling first: a request the day has no room for claims nothing.
  if (!(await adviserRequests.reserve(input.clientId, now, ADVISER_REQUESTS_PER_DAY))) {
    return { ok: false, reason: 'daily-limit' };
  }

  // Then the answer. Its key is the claim, so of two requests for it arriving
  // together one holds it and the other is answered as a repeat.
  const taskId = crypto.randomUUID();
  const record: AdviserRequestRecord = {
    id: crypto.randomUUID(),
    clientId: input.clientId,
    sessionId: input.sessionId,
    answerDigest: digest,
    answerAt: exchange.answerAt,
    question: shorten(exchange.question, STORED_QUESTION_MAX),
    note,
    taskId,
    adviserId: recipient.id,
    sentTo: (recipient.id && recipient.name.split(' ')[0]) || ADVISER_TEAM_LABEL,
    emailed: false,
    createdAt: at,
  };
  if (!(await adviserRequests.claim(record))) {
    const winner = await adviserRequests.find(input.clientId, input.sessionId, digest);
    return { ok: true, request: summaryOf(winner ?? record), alreadySent: true };
  }

  try {
    const board = await tasks.listAll('ask vasco adviser request: next task sort order');
    const sortOrder =
      board
        .filter((task) => task && task.status === 'new')
        .reduce((max, task) => Math.max(max, Number(task.sort_order ?? task.sortOrder ?? 0)), -1) +
      1;

    const task: KvTask = {
      id: taskId,
      title: exchange.question
        ? `${clientName} would like you to look at: ${shorten(exchange.question, TITLE_QUESTION_MAX)}`
        : `${clientName} would like you to look at an answer from Ask Vasco`,
      description: describeRequest({
        clientName,
        clientId: input.clientId,
        at: now,
        question: exchange.question,
        answer: exchange.answer,
        note,
        assigned: Boolean(recipient.id),
      }),
      status: 'new',
      priority: 'high',
      due_date: workingDaysAfter(now, WORKING_DAYS_TO_REPLY),
      is_template: false,
      assignee_initials: recipient.id ? initials(recipient.name) : null,
      assignee_id: recipient.id,
      created_by: ADVISER_REQUEST_TASK_AUTHOR,
      created_at: at,
      updated_at: at,
      completed_at: null,
      sort_order: sortOrder,
      reminder_frequency: null,
      last_reminder_sent: null,
      tags: [...ADVISER_REQUEST_TASK_TAGS],
      category: 'client',
    };
    await tasks.put(taskId, { ...task });
  } catch (error) {
    // No task was raised, so the answer must not stay marked as sent: the
    // client would be told a person is coming back to them and nobody would.
    await adviserRequests.release(record).catch((releaseError) =>
      log.error('Could not release an adviser request that raised nothing', {
        requestId: record.id,
        error: getErrMsg(releaseError),
      }),
    );
    throw error;
  }

  try {
    const emailed = await emailRequest({
      recipient,
      clientName,
      clientId: input.clientId,
      clientEmail: input.clientEmail?.trim() || null,
      question: exchange.question,
      note,
      taskId,
    });
    if (emailed) await adviserRequests.put({ ...record, emailed: true });
    else log.warn('Adviser request email was not sent', { requestId: record.id, taskId });
  } catch (error) {
    log.error('Adviser request email failed', { requestId: record.id, error: getErrMsg(error) });
  }

  log.info('Adviser request raised from Ask Vasco', {
    requestId: record.id,
    taskId,
    assigned: Boolean(recipient.id),
  });
  return { ok: true, request: summaryOf(record), alreadySent: false };
}
