import { useState } from 'react';
import { format } from 'date-fns';
import type { TaskRun, TaskRunChange } from '../../../../../shared/task-runs';
import { Textarea } from '../../../../ui/textarea';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta, Notice, useConfirm } from '../../../layout/page';
import { useTaskRun } from '../hooks/useOperatingManual';
import type { Task } from '../types';

const mcp =
  'In ChatGPT or Claude, ask the assigned agent to call list_assigned_tasks through the Password and Skills MCP. Staff review the result.';

function Activity({ run }: { run: TaskRun }) {
  return (
    <>
      <strong aria-live="polite">
        {run.agentName} · {run.state === 'review' ? 'Ready for review' : run.state}
      </strong>
      <p className="whitespace-pre-wrap">{run.brief}</p>
      <ol aria-label="Agent updates" className="grid min-w-0 gap-2">
        {run.events.map(({ at, actor, action, note }, index) => (
          <li key={index} className="border-l-2 border-nw-line pl-3">
            <DsMeta>
              {format(new Date(at), 'dd MMM yyyy HH:mm')} · {actor} · {action}
            </DsMeta>
            <p className="whitespace-pre-wrap">{note}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

interface Props {
  task: Task;
  linkId: string;
  manage: boolean;
  open: boolean;
  onRelease?: () => void;
  checklistReady: boolean;
}

export function TaskRunPanel({ task, linkId, manage, open, onRelease, checklistReady }: Props) {
  const { view, change } = useTaskRun(task.id, linkId);
  const { confirm, confirmDialog } = useConfirm();
  const [selected, select] = useState('');
  const [brief, setBrief] = useState('');
  const [automatic, setAutomatic] = useState(false);
  if (view.isError)
    return (
      <Notice
        kind="error"
        title="Could not load agent activity."
        action={
          <DsButton type="button" onClick={() => void view.refetch()}>
            Retry
          </DsButton>
        }
      />
    );
  if (!view.data) return <Skeleton className="h-16" aria-label="Loading agent activity" />;
  const { run, agents, vasco } = view.data;
  if (run && run.linkId !== linkId)
    return (
      <Notice kind="attention" title="The linked skill changed. Reopen the task to continue." />
    );
  const active = run && run.state !== 'completed' && run.state !== 'cancelled';
  const available = open && manage && !active;
  if (!run && !available) return null;
  const internal = selected === 'vasco' && vasco;
  const name = internal ? 'Vasco' : agents.find((a) => a.id === selected)?.name;
  const autoComplete = internal && automatic && checklistReady;
  async function send(action: TaskRunChange['action']) {
    if (!manage || change.isPending) return;
    if (action === 'start') {
      if (!available || !name || !brief.trim()) return;
      if (
        await confirm({
          title: 'Assign to ' + name + '?',
          description:
            'Share the brief and linked procedure for drafting only. ' +
            (autoComplete
              ? 'Vasco can mark this entire task complete when the draft is ready.'
              : 'Staff must review the result before completion.'),
          confirmLabel: 'Assign',
        })
      )
        change.mutate(
          {
            action,
            linkId,
            updatedAt: task.updated_at,
            agentId: internal ? null : selected,
            brief: brief.trim(),
            autoComplete,
          },
          {
            onSuccess: () => {
              select('');
              setBrief('');
              setAutomatic(false);
            },
          },
        );
      return;
    }
    const approve = action === 'approve';
    if (!run || !active || (approve && (!open || !run.valid || run.state !== 'review'))) return;
    if (
      await confirm({
        title: approve ? 'Approve the result and complete this task?' : 'Cancel this run?',
        description: approve
          ? 'This marks the task complete, even if checklist items remain.'
          : 'The task stays in place. You can assign a new run later.',
        confirmLabel: approve ? 'Complete task' : 'Cancel run',
        cancelLabel: 'Go back',
        destructive: !approve,
      })
    )
      change.mutate({ action, runId: run.id, revision: run.revision }, { onSuccess: onRelease });
  }
  return (
    <fieldset
      disabled={change.isPending}
      className="grid min-w-0 gap-3 border-t border-nw-line pt-3"
    >
      {confirmDialog}
      <h4 id="task-agent" tabIndex={-1} className="font-semibold">
        Agent activity
      </h4>
      {change.error && (
        <Notice kind="error" title="Could not update the run.">
          {change.error.message}
        </Notice>
      )}
      {run && <Activity run={run} />}
      {active && !run.valid && (
        <Notice kind="attention" title="This run is out of date.">
          Cancel the run and check the task and skill before assigning again.
        </Notice>
      )}
      {active && run.valid && run.agentId && run.state === 'queued' && <DsMeta>{mcp}</DsMeta>}
      {active && manage && (
        <div className="ds-toolbar">
          {open && run.valid && run.state === 'review' && (
            <DsButton type="button" variant="primary" onClick={() => void send('approve')}>
              Approve and complete
            </DsButton>
          )}
          <DsButton type="button" onClick={() => void send('cancel')}>
            Cancel run
          </DsButton>
        </div>
      )}
      {available &&
        (vasco || agents.length ? (
          <>
            <label>
              Assign to
              <select
                className="w-full min-w-0 rounded border bg-white p-2"
                value={selected}
                onChange={(e) => {
                  select(e.target.value);
                  setAutomatic(false);
                }}
              >
                <option value="">Choose an agent</option>
                {vasco && <option value="vasco">Vasco · Internal draft</option>}
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Agent brief
              <Textarea
                className="min-h-20 resize-y"
                maxLength={1200}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
              />
            </label>
            <DsMeta>
              Drafting only. Leave out passwords and personal details. No external actions are
              authorised.
            </DsMeta>
            {internal && checklistReady && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={autoComplete}
                  onChange={(e) => setAutomatic(e.target.checked)}
                />
                Complete this task automatically if the internal draft is the entire task.
              </label>
            )}
            {internal && !checklistReady && (
              <DsMeta>Vasco requires staff review until the checklist is clear.</DsMeta>
            )}
            {!internal && name && <DsMeta>{mcp}</DsMeta>}
            <DsButton
              type="button"
              className="justify-self-start"
              disabled={!name || !brief.trim()}
              onClick={() => void send('start')}
            >
              Assign agent
            </DsButton>
          </>
        ) : (
          <DsMeta>No agents are enabled for this skill.</DsMeta>
        ))}
    </fieldset>
  );
}
