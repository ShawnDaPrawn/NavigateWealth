import { format, parseISO, isValid } from 'date-fns';
import { DsCard, DsCardHead, DsCount, DsPill } from '../../../layout/page';
import { STATUS_DISPLAY_LABELS } from '../constants';
import type { Task } from '../types';

function followUpLabel(day: string | null | undefined, today: string) {
  if (!day || !isValid(parseISO(day))) return 'No follow-up date';
  const when = day < today ? 'Overdue' : day === today ? 'Today' : 'Follow up';
  return `${when} · ${format(parseISO(day), 'dd MMM yyyy')}`;
}

export function WaitingTasks({
  tasks,
  owners,
  today,
  onOpen,
}: {
  tasks: Task[];
  owners: ReadonlyMap<string, { name: string }>;
  today: string;
  onOpen: (task: Task) => void;
}) {
  return (
    <DsCard aria-label="Waiting and review">
      <DsCardHead title="Waiting and review" actions={<DsCount>{tasks.length}</DsCount>} />
      <div className="max-h-80 divide-y divide-nw-line overflow-y-auto">
        {tasks.map((task) => {
          const day = task.follow_up_date;
          const owner = task.assignee_id && owners.get(task.assignee_id)?.name;
          const reviewer =
            task.status === 'awaiting_approval' &&
            task.reviewer_id &&
            owners.get(task.reviewer_id)?.name;
          return (
            <button
              type="button"
              key={task.id}
              onClick={() => onOpen(task)}
              className="flex w-full flex-col gap-2 px-5 py-3 text-left text-sm [overflow-wrap:anywhere] hover:bg-nw-violet-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-nw-violet md:flex-row md:items-center md:gap-4"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-medium">{task.title}</span>
                <span className="ds-meta">
                  {owner || 'Unassigned'}
                  {reviewer && ` · Review by ${reviewer}`}
                </span>
                {task.waiting_reason && <span className="ds-meta">{task.waiting_reason}</span>}
              </span>
              <DsPill tone={task.status === 'blocked' ? 'bad' : 'info'}>
                {STATUS_DISPLAY_LABELS[task.status]}
              </DsPill>
              <time
                dateTime={day || undefined}
                className={day && day <= today ? 'font-semibold' : 'ds-meta'}
              >
                {followUpLabel(day, today)}
              </time>
            </button>
          );
        })}
      </div>
    </DsCard>
  );
}
