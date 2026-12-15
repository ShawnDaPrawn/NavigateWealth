import { format, isValid } from 'date-fns';
import { X } from 'lucide-react';
import { DsButton, DsMeta, DsSection, Notice } from '../../../layout/page';
import { useTaskPeople } from '../hooks/useTaskQueries';
import type { Task } from '../types';

export interface Roles {
  assignee_id: string | null | undefined;
  collaborator_ids: string[];
  reviewer_id: string | null;
}

interface Props {
  task?: Task | null;
  value: Roles;
  disabled: boolean;
  conflict: boolean;
  changed: boolean;
  change: (roles?: Roles) => void;
}

export function TaskAssignments({ task, value, disabled, conflict, changed, change }: Props) {
  const directory = useTaskPeople();
  const people = directory.data?.people ?? [];
  const names = new Map(people.map((person) => [person.id, person.name]));
  const name = (id: string | null) =>
    !id ? 'Unassigned' : (names.get(id) ?? 'Unavailable · ' + id.slice(-6));
  const { assignee_id: owner, reviewer_id: reviewer, collaborator_ids: team } = value;
  const self = directory.data?.selfId;
  const used = new Set([owner, reviewer, ...team]);
  const history = task?.assignment_history ?? [];
  function picker(label: string, selected: string | null | undefined, set: (id: string) => void) {
    const adding = label === 'Add collaborator';
    return (
      <label className="grid min-w-0 gap-1.5 font-medium">
        {label}
        <select
          className="w-full min-w-0 rounded border bg-white p-2 font-normal"
          value={selected === undefined ? 'legacy' : (selected ?? '')}
          disabled={
            (adding && team.length >= 20) ||
            (label === 'Reviewer' && task?.status === 'awaiting_approval')
          }
          onChange={(event) => set(event.target.value)}
        >
          <option value="">{adding ? 'Choose a person' : 'Unassigned'}</option>
          {selected === undefined && (
            <option value="legacy" disabled>
              {task?.assignee_initials} · Initials only
            </option>
          )}
          {selected && !names.has(selected) && (
            <option value={selected} disabled>
              {selected === task?.assignee_id && task.assignee_initials
                ? task.assignee_initials + ' · '
                : ''}
              {name(selected)}
            </option>
          )}
          {people.map((person) => (
            <option
              key={person.id}
              value={person.id}
              disabled={
                (person.id !== selected && used.has(person.id)) ||
                (label === 'Reviewer' && person.canReview === false)
              }
            >
              {person.name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <DsSection title="People" className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {conflict && (
        <Notice kind="attention" title="The assignments changed while you were editing.">
          Review the saved assignments before choosing people again. Your other edits will stay
          here.
        </Notice>
      )}
      {directory.isError && (
        <Notice
          kind="error"
          title="Could not load Personnel."
          action={
            <DsButton type="button" onClick={() => void directory.refetch()}>
              Retry Personnel
            </DsButton>
          }
        />
      )}
      {directory.isLoading && <DsMeta role="status">Loading Personnel</DsMeta>}
      <fieldset
        disabled={disabled || conflict || !directory.isSuccess}
        className="grid min-w-0 gap-3 sm:grid-cols-2"
      >
        {picker('Owner', owner, (id) => change({ ...value, assignee_id: id || null }))}
        {picker('Reviewer', reviewer, (id) => change({ ...value, reviewer_id: id || null }))}
        {picker('Add collaborator', null, (id) => {
          if (id) change({ ...value, collaborator_ids: [...team, id] });
        })}
        <div className="flex flex-wrap items-end gap-2">
          {self && names.has(self) && !used.has(self) && !disabled && (
            <DsButton type="button" onClick={() => change({ ...value, assignee_id: self })}>
              Assign to me
            </DsButton>
          )}
          {team.map((id) => (
            <span key={id} className="flex min-w-0 items-center gap-1">
              {name(id)}
              {!disabled && (
                <DsButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={'Remove ' + name(id)}
                  onClick={() =>
                    change({ ...value, collaborator_ids: team.filter((member) => member !== id) })
                  }
                >
                  <X aria-hidden="true" />
                </DsButton>
              )}
            </span>
          ))}
        </div>
      </fieldset>
      {team.length >= 20 && <DsMeta>Up to 20 collaborators per task.</DsMeta>}
      {changed && !disabled && (
        <DsButton type="button" className="justify-self-start" onClick={() => change()}>
          {conflict ? 'Use saved assignments' : 'Reset people'}
        </DsButton>
      )}
      {task?.assigned_by && <DsMeta>Assigned by {name(task.assigned_by)}</DsMeta>}
      {!!history.length && (
        <details>
          <summary className="cursor-pointer font-medium">Assignment history</summary>
          <ol className="mt-2 grid gap-2">
            {[...history]
              .sort((a, b) => b.at.localeCompare(a.at))
              .map((event, index) => {
                const date = new Date(event.at);
                return (
                  <li key={index} className="grid gap-1 border-t border-nw-line pt-2">
                    <DsMeta>
                      {isValid(date) && format(date, 'dd MMM yyyy HH:mm')} ·{' '}
                      {event.by_name || name(event.by)}
                    </DsMeta>
                    <span>
                      Owner · {name(event.from)} → {name(event.to)}
                    </span>
                    <span>Reviewer · {name(event.reviewer_id)}</span>
                    <span>
                      Collaborators · {event.collaborator_ids.map(name).join(', ') || 'None'}
                    </span>
                  </li>
                );
              })}
          </ol>
        </details>
      )}
    </DsSection>
  );
}
