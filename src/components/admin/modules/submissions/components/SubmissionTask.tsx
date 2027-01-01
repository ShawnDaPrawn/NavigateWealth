/** The right side of a submission's page: the task that handles it, and when it is handled. */
import type { ReactNode } from 'react';
import { format, isValid, parseISO } from 'date-fns';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import { DsCard, DsCardBody, DsCardHead, DsPill, type DsTone } from '../../../layout/page';
import {
  AgentAvatar,
  agentLine,
  COLUMN_LABELS,
  columnOf,
  PersonAvatar,
  taskAddress,
  type useTaskGlance,
} from '../../tasks/shell';
import type { Submission, SubmissionTask as Task } from '../types';
import { Fact } from './Fact';

const TONE: Record<string, DsTone> = { working: 'info', help: 'warn' };
const small = 'text-sm text-nw-text-3';

const day = (at: string | null | undefined) => {
  const date = parseISO(at ?? '');
  return isValid(date) ? format(date, 'd MMM yyyy') : '';
};
const on = (at?: string) => (day(at) ? ' on ' + day(at) : '');

function withoutTask({ status, completedAt }: Submission, mayMakeOne: boolean): string {
  if (status === 'completed') return `Handled without a task${on(completedAt)}.`;
  if (status === 'archived') return 'Archived without a task.';
  return mayMakeOne
    ? 'No task yet. When you make one, it goes into To do with your name on it.'
    : 'No task yet.';
}

function ending({ status }: Submission, { completedAt, reviewer }: Task): string {
  if (status === 'completed') return `Handled${on(completedAt)}, when its task was completed.`;
  if (status === 'archived') return 'Its task was archived before it was completed.';
  return `When ${reviewer ?? 'its reviewer'} approves the task in Review, this moves to Handled by itself. If the task is sent back, it stays open.`;
}

function Holder({ avatar, children }: { avatar: ReactNode; children: string }) {
  return (
    <span className="flex items-start gap-2">
      {avatar}
      <span className="min-w-0 pt-0.5">{children}</span>
    </span>
  );
}

function ChecklistFact({ done, total }: { done: number; total: number }) {
  const said = `${done} of ${total} ticked`;
  return (
    <Fact label="Checklist">
      {said}
      <span
        aria-hidden="true"
        className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-nw-line-2"
      >
        <span className="block h-full bg-nw-ink" style={{ width: `${(done / total) * 100}%` }} />
      </span>
    </Fact>
  );
}

export function SubmissionTask({
  submission,
  mayMakeOne,
  glance,
}: {
  submission: Submission;
  mayMakeOne: boolean;
  glance: ReturnType<typeof useTaskGlance>;
}) {
  const { task } = submission;
  if (!task)
    return (
      <DsCard>
        <DsCardHead title="Task" />
        <DsCardBody>
          <p className="text-sm text-nw-text-2">{withoutTask(submission, mayMakeOne)}</p>
        </DsCardBody>
      </DsCard>
    );

  const column = columnOf(task.status);
  const held = column === 'todo' ? agentLine(task.agent) : undefined;
  const card = glance?.data;
  return (
    <DsCard>
      <DsCardHead
        title="Task"
        actions={held && <DsPill tone={TONE[task.agent!.state]}>{held}</DsPill>}
      />
      <DsCardBody className="grid gap-3.5">
        {card && (
          <a
            href={'?' + taskAddress(task.id)}
            className="text-[15px] leading-[22px] font-semibold text-nw-ink [overflow-wrap:anywhere] hover:text-nw-violet"
          >
            {card.title}
          </a>
        )}
        {glance?.isPending && <Skeleton className="h-11" aria-label="Loading the task" />}
        {glance?.isError && (
          <div role="alert" className="text-sm">
            Could not load the task.{' '}
            <Button size="sm" variant="outline" onClick={() => void glance.refetch()}>
              Try again
            </Button>
          </div>
        )}
        <dl className="m-0 grid gap-2.5">
          <Fact label="Column">{column ? COLUMN_LABELS[column] : 'Archived'}</Fact>
          <Fact label="Assigned to">
            {held ? (
              <Holder avatar={<AgentAvatar />}>{task.agent!.name}</Holder>
            ) : task.owner ? (
              <Holder avatar={<PersonAvatar name={task.owner} aria-hidden="true" />}>
                {task.owner}
              </Holder>
            ) : (
              // An owner who has left has no name to show.
              !task.ownerId && 'Unassigned'
            )}
          </Fact>
          {task.reviewer && <Fact label="Reviewer">{task.reviewer}</Fact>}
          {day(card?.due) && <Fact label="Due">{day(card?.due)}</Fact>}
          {!!card?.checklist.total && <ChecklistFact {...card.checklist} />}
        </dl>
      </DsCardBody>
      <div className="grid gap-1.5 rounded-b-lg border-t border-nw-line-2 bg-nw-paper-3 px-[14px] py-3 sm:px-[20px]">
        <p className={small}>{ending(submission, task)}</p>
        {held && (
          <p className={small}>
            Agents never contact a client. When the work is done, a person replies.
          </p>
        )}
      </div>
    </DsCard>
  );
}
