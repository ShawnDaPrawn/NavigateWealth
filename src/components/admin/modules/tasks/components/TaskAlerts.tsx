import { useState } from 'react';
import { taskDay, useTaskToday } from '../hooks/useTaskToday';
import { Bell, X } from 'lucide-react';
import { DsButton } from '../../../layout/page';
import { Popover, PopoverContent, PopoverTrigger } from '../../../../ui/popover';
import { STATUS_DISPLAY_LABELS } from '../constants';
import { tasksForScope } from '../taskOwnership';
import { isWaiting, type Task } from '../types';

interface Props {
  tasks: Task[];
  selfId: string;
  onOpen: (task: Task) => void;
}

const timeZone = 'Africa/Johannesburg';
const dayLabel = new Intl.DateTimeFormat('en-ZA', { timeZone, day: 'numeric', month: 'short' });

// Keep the original deadline's stage numbers so existing read markers still work.
function reminder(
  value: string | null | undefined,
  today: string,
  upcoming: string,
  followUp = false,
) {
  const time = Date.parse(value ?? '');
  const day = Number.isFinite(time) ? taskDay(time) : '';
  if (!day || day > upcoming) return { day, stage: 0, label: '' };
  if (day < today) return { day, stage: 1, label: followUp ? 'Follow-up overdue' : 'Overdue' };
  if (day === today)
    return { day, stage: 2, label: followUp ? 'Follow-up due today' : 'Due today' };
  return { day, stage: 3, label: (followUp ? 'Follow up ' : 'Due ') + dayLabel.format(time) };
}

export function TaskAlerts(props: Props) {
  return props.selfId ? <PersonalAlerts key={props.selfId} {...props} /> : null;
}

function PersonalAlerts({ tasks, selfId, onOpen }: Props) {
  const storageKey = 'nw:task-alerts:v1:' + selfId;
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => {
    try {
      return new Map<string, string>(JSON.parse(localStorage.getItem(storageKey) ?? '[]'));
    } catch {
      return new Map<string, string>();
    }
  });

  const today = useTaskToday();
  const upcoming = taskDay(Date.parse(today) + 7 * 86400000);
  const alerts = tasksForScope(tasks, 'mine', selfId)
    .filter((t) => !t.is_template && t.status !== 'completed' && t.status !== 'archived')
    .map((task) => {
      const waiting = isWaiting(task.status);
      const approval = task.status === 'awaiting_approval' && task.reviewer_id === selfId;
      const help = !waiting && task.agent?.state === 'help';
      const deadline = reminder(task.due_date, today, upcoming);
      const followUp = reminder(waiting ? task.follow_up_date : null, today, upcoming, true);
      const role =
        task.assignee_id === selfId
          ? 'Assigned to you'
          : task.reviewer_id === selfId
            ? 'Reviewer'
            : 'Collaborating';
      // Each date rolls over independently, even without a server update.
      const stamp = task.last_update_at
        ? task.updated_at + ':' + task.last_update_at
        : task.updated_at;
      const revision = stamp + '/' + deadline.stage + (waiting ? '/' + followUp.stage : '');
      const previous = seen.get(task.id);
      const updated = typeof previous === 'string' && !previous.startsWith(stamp + '/');
      const summary = [
        followUp.label,
        waiting && deadline.label
          ? 'Task ' + deadline.label[0].toLowerCase() + deadline.label.slice(1)
          : deadline.label,
        waiting && !approval && STATUS_DISPLAY_LABELS[task.status],
        help && `${task.agent?.name} needs help`,
        updated && 'Updated',
        approval ? 'Your approval needed' : role,
      ]
        .filter(Boolean)
        .join(' · ');
      const urgent = approval || help || task.status === 'blocked';
      const due =
        [deadline.day, followUp.day, urgent ? today : ''].filter(Boolean).sort()[0] || '9999';
      return { task, revision, summary, due, reason: waiting && task.waiting_reason };
    })
    .filter(({ task, revision }) => seen.get(task.id) !== revision)
    .sort(
      (a, b) => a.due.localeCompare(b.due) || b.task.updated_at.localeCompare(a.task.updated_at),
    );

  function dismiss(items: typeof alerts) {
    const next = new Map(seen);
    for (const { task, revision } of items) {
      next.delete(task.id);
      next.set(task.id, revision);
    }
    setSeen(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...next].slice(-1000)));
    } catch {
      // Private browsing can restrict storage. Keep this session's dismissals.
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <DsButton>
          <Bell aria-hidden="true" />
          Alerts ({alerts.length})
        </DsButton>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Task alerts"
        className="max-h-[min(70dvh,var(--radix-popover-content-available-height))] max-w-[calc(100vw-1rem)] overflow-y-auto p-2"
      >
        {alerts.length ? (
          <div className="flex items-center justify-between pl-2 text-sm font-medium">
            Task alerts
            <DsButton variant="ghost" size="sm" onClick={() => dismiss(alerts)}>
              Mark all read
            </DsButton>
          </div>
        ) : (
          <p className="p-2 text-sm">No unread task alerts</p>
        )}
        {alerts.map((alert) => (
          <div key={alert.task.id} className="flex items-center gap-1 border-t py-1">
            <button
              type="button"
              className="min-w-0 flex-1 rounded p-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-nw-violet-50"
              onClick={() => {
                dismiss([alert]);
                setOpen(false);
                onOpen(alert.task);
              }}
            >
              <span className="block text-xs">{alert.summary}</span>
              {alert.task.title}
              {alert.reason && <span className="line-clamp-2 text-xs">{alert.reason}</span>}
            </button>
            <DsButton
              size="sm"
              variant="ghost"
              aria-label={'Dismiss ' + alert.task.title}
              onClick={() => dismiss([alert])}
            >
              <X aria-hidden="true" />
            </DsButton>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
