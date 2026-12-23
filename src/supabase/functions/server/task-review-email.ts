/**
 * The email that says a To-Do card is ready for review.
 *
 * One goes out each time a card moves to Review, to the person who reviews it,
 * whether a colleague sent it (`tasks-routes.ts`) or an agent did
 * (`vault-task-tools.ts`). Nobody is emailed about a card they sent themselves.
 *
 * The card is already in Review by then, so nothing here can fail the move. A
 * send that fails is in the delivery log, and the card stays in the reviewer's
 * To-Do alerts either way.
 */
import { formatEmailDate } from '../../../shared/email/emailLayout.ts';
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import { carriesSecret, withoutNumbers } from './agent-text.ts';
import { createEmailTemplate, getFooterSettings, sendEmail } from './email-core.ts';
import { keepAlive } from './keep-alive.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { taskChecklists } from './repositories/task-checklist-repository.ts';
import { taskFiles } from './repositories/task-files.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { escapeHtml, normalizeWhitespace } from './shared-validation-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getTaskDirectory } from './task-directory.ts';
import { normaliseTask } from './task-normalisation.ts';
import type { RawKvTask } from './tasks-types.ts';

const log = createModuleLogger('task-review-email');

const TITLE_MAX = 120;
const NOTE_MAX = 280;

/** A web or email address, or any "name.ending" that a mail app may turn into a link by itself. */
const LINK =
  /(?:[a-z][a-z\d+.-]*:\/\/|www\.|[^\s@]+@)\S+|(?:[\p{L}\d-]+\.)+(?:\p{L}{2,}|xn--[a-z\d-]+)(?![\p{L}\d-])\S*/giu;
/** The same shape, but a document: none of these is a web ending. */
const FILE_NAME = /^[\p{L}\d.-]+\.(?:pdf|docx?|xlsx?|pptx?|csv|txt|png|jpe?g)[^\p{L}\d]*$/iu;

const withoutLinks = (text: string) =>
  text.replace(LINK, (found) => (FILE_NAME.test(found) ? found : '[link removed]'));

/**
 * What a person or an agent typed, fit to leave with the firm's name on it: no
 * client numbers, no link to follow, and nothing at all if it holds a password.
 */
function fit(typed: string | null | undefined, max: number): string {
  if (!typed || carriesSecret(typed)) return '';
  const text = normalizeWhitespace(withoutLinks(withoutNumbers(typed)));
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

/** "11:06 on 23 December 2026", in South African time. */
function moment(at: Date): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Johannesburg',
  }).format(at);
  return `${time} on ${formatEmailDate(at)}`;
}

const MUTED = 'padding:3px 16px 3px 0;color:#5e6676;white-space:nowrap;vertical-align:top;';
const row = ([label, value]: string[]) =>
  `<tr><td style="${MUTED}">${label}</td><td style="padding:3px 0;color:#0d1626;">${escapeHtml(value)}</td></tr>`;

/** The card at a glance: what it is, who did it, what is on it. */
function panel(title: string, facts: string[][], note: string): string {
  const quote = note
    ? `<p style="margin:14px 0 0;padding:14px 0 0;border-top:1px solid #e2ddd3;">${escapeHtml(note)}</p>`
    : '';
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:0 0 12px;border-collapse:separate;"><tr>' +
    '<td style="padding:18px 20px;background-color:#fbfaf7;border:1px solid #e2ddd3;border-radius:4px;font-size:14px;line-height:22px;">' +
    `<p style="margin:0 0 10px;font-size:16px;line-height:23px;font-weight:600;color:#0d1626;">${escapeHtml(title)}</p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;line-height:20px;">${facts.map(row).join('')}</table>` +
    `${quote}</td></tr></table>`
  );
}

interface Sender {
  id: string;
  /** An agent's name. A colleague's is read from the To-Do directory. */
  name?: string;
}

async function send(taskId: string, sender: Sender): Promise<void> {
  const stored = await tasks.get(taskId);
  if (!stored) return;
  const task = normaliseTask(stored as RawKvTask);
  if (task.status !== 'awaiting_approval' || task.reviewer_id === sender.id) return;

  const { people } = await getTaskDirectory(sender.id);
  const reviewer = people.find((p) => p.id === task.reviewer_id && p.canReview !== false);
  const email = reviewer && (await personnelProfiles.get(reviewer.id))?.email;
  if (!email) {
    log.warn('A task is in review with nobody to email', { taskId });
    return;
  }

  const [steps, files, footerSettings] = await Promise.all([
    taskChecklists.read(taskId),
    taskFiles.list(taskId),
    getFooterSettings(),
  ]);
  const doneBy = sender.name ?? people.find((p) => p.id === sender.id)?.name ?? 'A colleague';
  const title = fit(task.title, TITLE_MAX) || 'A To-Do task';
  const typed = fit(task.waiting_reason, NOTE_MAX);
  const note = typed && `“${typed}”`;
  const due = new Date(task.due_date ?? '');
  const facts = [
    ['Done by', `${doneBy}, at ${moment(new Date(task.updated_at))}`],
    ...(steps.length
      ? [['Checklist', `${steps.filter((s) => s.completed).length} of ${steps.length} ticked`]]
      : []),
    ...(files.length ? [['Files', `${files.length} on the card`]] : []),
    ...(Number.isNaN(due.getTime()) ? [] : [['Due', formatEmailDate(due)]]),
  ];
  const greeting = `Hi ${reviewer.name.split(' ')[0]},`;
  const opening = `${doneBy} has sent you a task for review. It stays in Review until you approve it or send it back.`;
  const closing =
    'The client’s details stay in Navigate Wealth. Sign in to see them. You receive this because you review tasks in To-Do.';
  const button = {
    buttonUrl: `${SITE_ORIGIN}/admin?module=tasks&task=${taskId}`,
    buttonLabel: 'Open the review',
  };

  const accepted = await sendEmail({
    kind: 'task_review',
    to: email,
    subject: `Ready for your review: ${title}`,
    html: createEmailTemplate(`<p>${escapeHtml(opening)}</p>${panel(title, facts, note)}`, {
      title: 'Ready for your review',
      eyebrow: 'To-Do',
      preheader: `${doneBy}: ${title}`,
      greeting: escapeHtml(greeting),
      ...button,
      footerNote: closing,
      footerSettings,
    }),
    text: [
      greeting,
      '',
      opening,
      '',
      title,
      ...facts.map(([label, value]) => `${label}: ${value}`),
      ...(note ? ['', note] : []),
      '',
      `${button.buttonLabel}: ${button.buttonUrl}`,
      '',
      closing,
    ].join('\n'),
    timeoutMs: 15_000,
  });
  if (!accepted) log.warn('The review email was not accepted', { taskId });
}

/** Tell the reviewer. Call it once the card is in Review; it never throws. */
export function emailReviewer(taskId: string, sender: Sender): Promise<void> {
  return keepAlive(
    send(taskId, sender).catch((error) =>
      log.error('The review email failed', { taskId, error: getErrMsg(error) }),
    ),
  );
}
