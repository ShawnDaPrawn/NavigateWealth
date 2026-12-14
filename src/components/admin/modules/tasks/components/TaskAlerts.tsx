import { useState } from 'react';
import { Bell, X } from 'lucide-react';
import { DsButton } from '../../../layout/page';
import { Popover, PopoverContent, PopoverTrigger } from '../../../../ui/popover';
import { tasksForScope } from '../taskOwnership';
import type { Task } from '../types';

interface Props {
  tasks: Task[];
  selfId: string;
  onOpen: (task: Task) => void;
}

const timeZone = 'Africa/Johannesburg';
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone });
const dayLabel = new Intl.DateTimeFormat('en-ZA', { timeZone, day: 'numeric', month: 'short' });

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

  const now = Date.now();
  const today = calendar.format(now);
  const upcoming = calendar.format(now + 7 * 86400000);
  const alerts = tasksForScope(tasks, 'mine', selfId)
    .filter((t) => !t.is_template && (t.status === 'new' || t.status === 'in_progress'))
    .map((task) => {
      const time = Date.parse(task.due_date ?? '');
      const due = Number.isFinite(time) ? calendar.format(time) : '';
      // A deadline can move into a new stage without an edit to the task.
      const stage = !due || due > upcoming ? 0 : due < today ? 1 : due === today ? 2 : 3;
      const deadline =
        stage === 3 ? 'Due ' + dayLabel.format(time) : ['', 'Overdue', 'Due today'][stage];
      const role =
        task.assignee_id === selfId
          ? 'Assigned to you'
          : task.reviewer_id === selfId
            ? 'Review requested'
            : 'Collaborating';
      const revision = task.updated_at + '/' + stage;
      const previous = seen.get(task.id);
      const updated = typeof previous === 'string' && !previous.startsWith(task.updated_at + '/');
      return { task, revision, deadline, due, role, updated };
    })
    .filter(({ task, revision }) => seen.get(task.id) !== revision)
    .sort(
      (a, b) =>
        (a.due || '9999').localeCompare(b.due || '9999') ||
        b.task.updated_at.localeCompare(a.task.updated_at),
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
              <span className="block text-xs">
                {[alert.deadline, alert.updated && 'Updated', alert.role]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {alert.task.title}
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
