/**
 * One submission in the inbox: who it is from, what came in, where its task is
 * and the next step. A table row where there is room, and a card where there is not.
 */
import type { ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { cn } from '../../../../ui/utils';
import { moduleSearchParams } from '../../../layout/moduleSearchParams';
import { useCurrentUserPermissions } from '../../personnel/shell';
import {
  AgentAvatar,
  agentLine,
  clientLabel,
  COLUMN_LABELS,
  columnOf,
  PersonAvatar,
  taskAddress,
} from '../../tasks/shell';
import { SOURCE_CHANNEL_LABELS } from '../constants';
import { isOpen, isSignUp, receivedAt } from '../submissionInbox';
import { submissionSummary } from '../submissionSummary';
import type { InboxClient, Submission, SubmissionStatus, SubmissionTask } from '../types';

export interface SubmissionActions {
  onView: (submission: Submission) => void;
  /** Left out for somebody who may not make a task. */
  onMakeTask?: (id: string) => void;
  onStatusChange: (id: string, status: SubmissionStatus) => void;
  onDelete: (submission: Submission) => void;
}

const cell = 'block px-4 py-1 align-top @4xl:table-cell @4xl:py-3';
const small = 'text-sm text-nw-text-3';

/** "Client · NAV-ZA-0187", "2 possible clients: check" or "New lead". */
function FromLine({ submission, found }: { submission: Submission; found?: InboxClient }) {
  // Without the Clients permission, or while it loads, all there is to show is the address.
  const plain = (line?: string) =>
    line ? <p className={cn(small, '[overflow-wrap:anywhere]')}>{line}</p> : null;
  if (!found) return plain(submission.submitterEmail);
  const { client, unavailable, possible } = found;
  if (client) {
    const same = client.name.toLowerCase() === submission.submitterName?.trim().toLowerCase();
    return plain(
      ['Client', same ? client.reference : clientLabel(client)].filter(Boolean).join(' · '),
    );
  }
  if (unavailable) return plain('A client whose record you cannot open');
  if (possible)
    return (
      <p className="text-sm font-semibold text-amber-800">
        {possible === 1 ? '1 possible client: check' : `${possible} possible clients: check`}
      </p>
    );
  return plain('New lead');
}

/** Whose turn it is: the reviewer in Review, else the agent that has the card, else its owner. */
function holderOf({ status, reviewer, owner, ownerId, agent }: SubmissionTask) {
  const column = columnOf(status);
  if (column === 'review') return { who: reviewer, person: reviewer };
  const held = column === 'todo' ? agentLine(agent) : undefined;
  if (held) return { who: held, agent: true };
  return {
    who: owner ?? (column === 'todo' && !ownerId ? 'Unassigned' : undefined),
    person: owner,
  };
}

function TaskLine({ submission }: { submission: Submission }) {
  const mayOpenTasks = useCurrentUserPermissions().canDo('tasks', 'view');
  const { task, status } = submission;
  if (!task) {
    if (isSignUp(submission))
      return (
        <a
          href={'?' + moduleSearchParams('applications')}
          className="text-sm text-nw-ink hover:text-nw-violet hover:underline"
        >
          In Applications
        </a>
      );
    const line = { completed: 'Handled without a task', archived: 'Archived' }[status as string];
    return <p className={small}>{line ?? 'No task yet'}</p>;
  }
  const { who, person, agent } = holderOf(task);
  const column = columnOf(task.status);
  const line = [column ? COLUMN_LABELS[column] : 'Archived', who].filter(Boolean).join(' · ');
  const maker = task.maker
    ? 'Made by ' + task.maker
    : task.madeAt && !task.madeBy
      ? 'Made automatically'
      : null;
  return (
    <>
      <div className="flex items-start gap-1.5">
        {person && <PersonAvatar name={person} aria-hidden="true" />}
        {agent && <AgentAvatar />}
        {mayOpenTasks ? (
          <a
            href={'?' + taskAddress(task.id)}
            className="pt-0.5 text-sm text-nw-ink underline decoration-nw-line-heavy underline-offset-2 hover:text-nw-violet"
          >
            {line}
          </a>
        ) : (
          <span className="pt-0.5 text-sm text-nw-ink">{line}</span>
        )}
      </div>
      {maker && <p className={small}>{maker}</p>}
    </>
  );
}

function RowMenu({
  submission,
  onView,
  onStatusChange,
  onDelete,
}: { submission: Submission } & Omit<SubmissionActions, 'onMakeTask'>) {
  const { id, status } = submission;
  const move = (label: string, to: SubmissionStatus): ReactNode => (
    <DropdownMenuItem onSelect={() => onStatusChange(id, to)}>{label}</DropdownMenuItem>
  );
  // Its task says where it is, and Applications where a sign-up is.
  const byHand = !submission.task && !isSignUp(submission);
  const open = status === 'new' || status === 'pending';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label={`More actions for ${submission.submitterName || 'this submission'}`}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={() => onView(submission)}>Open</DropdownMenuItem>
        {byHand && open && move('Mark handled without a task', 'completed')}
        {byHand && !open && move('Reopen', 'new')}
        {byHand && status !== 'archived' && move('Archive', 'archived')}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => onDelete(submission)}
          className="text-red-600 focus:bg-red-50 focus:text-red-700"
        >
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SubmissionRow({
  submission,
  found,
  making,
  onView,
  onMakeTask,
  ...actions
}: {
  submission: Submission;
  found?: InboxClient;
  /** Its task is being made. */
  making: boolean;
} & SubmissionActions) {
  const { title, detail } = submissionSummary(submission);
  const name =
    submission.submitterName?.trim() ||
    found?.client?.name ||
    submission.submitterEmail ||
    'No name given';
  return (
    <tr
      className="block cursor-pointer border-b border-nw-line-2 py-3 last:border-0 hover:bg-nw-paper-3 @4xl:table-row @4xl:py-0"
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest('a, button, [role="menu"]')) onView(submission);
      }}
    >
      <th scope="row" className={cn(cell, 'text-left font-normal')}>
        <button
          type="button"
          onClick={() => onView(submission)}
          className="block text-left text-sm font-semibold text-nw-ink [overflow-wrap:anywhere] hover:text-nw-violet"
        >
          {name}
        </button>
        <FromLine submission={submission} found={found} />
      </th>
      <td className={cell}>
        <p className="text-sm text-nw-ink">{title}</p>
        {detail && <p className={cn(small, 'line-clamp-2 [overflow-wrap:anywhere]')}>{detail}</p>}
      </td>
      <td className={cn(cell, 'whitespace-nowrap')}>
        <p className="inline text-sm text-nw-text-2 @4xl:block">
          {receivedAt(submission.submittedAt)}
        </p>
        <p className={cn(small, 'ml-2 inline @4xl:ml-0 @4xl:block')}>
          {SOURCE_CHANNEL_LABELS[submission.sourceChannel] ?? submission.sourceChannel}
        </p>
      </td>
      <td className={cell}>
        <TaskLine submission={submission} />
      </td>
      <td className={cell}>
        <div className="flex items-center gap-1 pt-1 @4xl:justify-end @4xl:pt-0">
          {isOpen(submission) && !submission.task && onMakeTask ? (
            <Button
              variant="outline"
              size="sm"
              disabled={making}
              onClick={() => onMakeTask(submission.id)}
              aria-label={`${making ? 'Making the task' : 'Make a task'} for ${name}`}
            >
              {making ? 'Making the task' : 'Make a task'}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onView(submission)}
              aria-label={`Open ${title} from ${name}`}
            >
              Open
            </Button>
          )}
          <RowMenu submission={submission} onView={onView} {...actions} />
        </div>
      </td>
    </tr>
  );
}
