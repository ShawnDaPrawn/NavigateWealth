import { useEffect, useRef } from 'react';
import { Checkbox } from '../../../../ui/checkbox';
import { DsButton, DsMeta, Notice } from '../../../layout/page';
import type { useTaskChecklist } from '../hooks/useTaskChecklist';
import type { useTaskComments } from '../hooks/useTaskComments';
import type { useTaskWork } from '../hooks/useStartTask';
import { TaskActivitySection } from './TaskActivitySection';
import { TaskChecklistSection } from './TaskChecklistSection';
import { TaskSkillSection } from './TaskSkillSection';

interface Props {
  work: ReturnType<typeof useTaskWork>;
  checklist: ReturnType<typeof useTaskChecklist>;
  activity: ReturnType<typeof useTaskComments>;
  editable: boolean;
  busy: boolean;
}

function jump(id: string) {
  const target = document.getElementById(id) ?? document.getElementById('task-skill');
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: 'center' });
}

export function TaskWork({ work, checklist, activity, editable, busy }: Props) {
  const { task, working, delegated, error, pending, begin, release } = work;
  const items = checklist.checklistItems;
  const next = items.find((item) => !item.completed);
  const done = items.filter((item) => item.completed).length;
  const disabled = checklist.disabled || busy;
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (working) focus.current?.focus();
  }, [working]);

  return (
    <>
      {working && task && (
        <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere]" tabIndex={-1} ref={focus}>
          {pending && <p role="status">Starting task</p>}
          {error && (
            <Notice
              kind="error"
              title="Could not start task."
              action={
                editable && (
                  <DsButton type="button" disabled={busy} onClick={() => begin(task)}>
                    Retry start
                  </DsButton>
                )
              }
            >
              {error.message} Review the latest task details before retrying or saving your draft.
            </Notice>
          )}
          {delegated && (
            <Notice
              kind="attention"
              title="Vasco is already drafting this."
              action={
                <DsButton type="button" onClick={() => jump('task-agent')}>
                  See the draft
                </DsButton>
              }
            >
              The task stays in To do so the draft can finish.
            </Notice>
          )}
          {!!items.length && !checklist.retry && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{next ? 'Next step' : 'All steps complete'}</h2>
                <DsMeta aria-live="polite">
                  {done} of {items.length} complete
                </DsMeta>
              </div>
              <progress
                className="h-2 w-full accent-nw-violet"
                value={done}
                max={items.length}
                aria-label="Checklist progress"
              />
              {next && (
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-nw-line p-3 text-sm">
                  <Checkbox
                    key={next.id}
                    disabled={disabled}
                    checked={false}
                    aria-label={'Next step: ' + next.text}
                    onCheckedChange={() => checklist.handleToggleChecklistItem(next.id)}
                  />
                  {next.text}
                </label>
              )}
            </>
          )}
          <div className="ds-toolbar">
            <DsButton type="button" onClick={() => jump('task-skill')}>
              Skill and agent
            </DsButton>
            {editable && (
              <DsButton
                type="button"
                disabled={activity.disabled}
                onClick={() => jump('task-update')}
              >
                Log update
              </DsButton>
            )}
            <DsButton type="button" onClick={() => jump('task-title')}>
              Task details
            </DsButton>
          </div>
          {editable && (
            <DsMeta>
              Checklist changes save immediately. Use Save update to post a note separately.
            </DsMeta>
          )}
        </div>
      )}
      {working && !!items.length && !checklist.retry ? (
        // While an agent has the card, open: staff look here to see what it has ticked.
        <details open={!!task?.agent && task.agent.state !== 'done'}>
          <summary className="cursor-pointer text-sm font-medium">Manage checklist</summary>
          <TaskChecklistSection {...checklist} disabled={disabled} />
        </details>
      ) : (
        <TaskChecklistSection {...checklist} disabled={disabled} working={working} />
      )}
      {task && (
        <div id="task-skill" tabIndex={-1} className="min-w-0">
          <TaskSkillSection
            task={task}
            busy={busy}
            editable={editable}
            working={working}
            onRelease={release}
            checklistReady={!checklist.disabled && !next}
            canCreateChecklist={!checklist.disabled && !items.length}
          />
        </div>
      )}
      <TaskActivitySection {...activity} />
    </>
  );
}
