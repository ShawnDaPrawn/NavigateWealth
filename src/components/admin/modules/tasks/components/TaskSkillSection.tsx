import { useState } from 'react';
import type { ManualEntry } from '../../../../../shared/operating-manual';
import { useDebouncedValue } from '../../../../../shared/hooks/useDebouncedValue';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta, DsSection, Notice, useConfirm } from '../../../layout/page';
import { usePublishedSkills, useTaskSkill } from '../hooks/useOperatingManual';
import type { Task } from '../types';
import { TaskRunPanel } from './TaskRunPanel';
import { ManualInstructions } from '../../../components/ManualInstructions';

function Retry({ onRetry }: { onRetry: () => void }) {
  return (
    <Notice
      kind="error"
      title="Could not load skills."
      action={
        <DsButton type="button" onClick={onRetry}>
          Retry skills
        </DsButton>
      }
    />
  );
}

function SkillPicker({
  canCreateChecklist,
  link,
}: {
  canCreateChecklist: boolean;
  link: (entry: ManualEntry, create: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [create, setCreate] = useState(false);
  const query = useDebouncedValue(search.trim(), 300);
  const page = usePublishedSkills(query, offset);
  const checked = create && canCreateChecklist;
  return (
    <>
      <input
        type="search"
        maxLength={120}
        className="ds-input w-full min-w-0"
        placeholder="Search published skills"
        aria-label="Search published skills"
        value={search}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
        onChange={(event) => {
          setSearch(event.target.value);
          setOffset(0);
        }}
      />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          disabled={!canCreateChecklist}
          onChange={(event) => setCreate(event.target.checked)}
        />
        Create checklist from these steps
      </label>
      <DsMeta>Only an empty checklist can be filled. Existing items are never replaced.</DsMeta>
      {page.isError ? (
        <Retry onRetry={() => void page.refetch()} />
      ) : !page.data || query !== search.trim() ? (
        <Skeleton className="h-16" />
      ) : (
        <>
          {!page.data.items.length && <p>No published skills found.</p>}
          {page.data.items.map((skill) => (
            <div
              key={skill.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-nw-line pt-3"
            >
              <div className="min-w-0 flex-1 basis-52">
                <strong>
                  {skill.title} · v{skill.version}
                </strong>
                <p>{skill.whenToUse}</p>
                <details className="mt-1">
                  <summary className="cursor-pointer font-medium">Preview procedure</summary>
                  <ManualInstructions skill={skill} />
                </details>
              </div>
              <DsButton type="button" onClick={() => link(skill, checked)}>
                Link skill
              </DsButton>
            </div>
          ))}
          {(offset > 0 || page.data.more) && (
            <div className="ds-toolbar">
              <DsButton type="button" disabled={!offset} onClick={() => setOffset(offset - 20)}>
                Previous
              </DsButton>
              <DsMeta>Page {offset / 20 + 1}</DsMeta>
              <DsButton
                type="button"
                disabled={!page.data.more}
                onClick={() => setOffset(offset + 20)}
              >
                Next
              </DsButton>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function TaskSkillSection({
  task,
  busy,
  working,
  onRelease,
  editable,
  checklistReady,
  canCreateChecklist,
}: {
  task: Task;
  busy: boolean;
  working: boolean;
  onRelease?: () => void;
  editable: boolean;
  checklistReady: boolean;
  canCreateChecklist: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const { view, change } = useTaskSkill(task.id);
  if (view.isError) return <Retry onRetry={() => void view.refetch()} />;
  if (!view.data) return <Skeleton className="h-16" aria-label="Loading task skill" />;
  const { link, open } = view.data;
  const allowed =
    editable &&
    open &&
    !task.is_template &&
    (task.status === 'new' || task.status === 'in_progress');
  function save(skill: ManualEntry | null, createChecklist = false) {
    if (!allowed || change.isPending) return;
    change.mutate(
      {
        createdAt: task.created_at,
        expectedId: link?.id ?? null,
        skillId: skill?.id ?? null,
        version: skill?.version ?? null,
        createChecklist,
      },
      {
        onSuccess: () => {
          setChoosing(false);
          if (!skill) onRelease?.();
        },
      },
    );
  }
  async function remove() {
    if (
      await confirm({
        title: 'Remove skill link?',
        description:
          'Removing this link stops any associated run and hides its updates. The task and checklist stay in place.',
        confirmLabel: 'Remove',
        destructive: true,
      })
    )
      save(null);
  }
  return (
    <DsSection title="Operating manual" className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {confirmDialog}
      <fieldset disabled={busy || change.isPending} className="grid min-w-0 gap-3">
        {change.error && (
          <Notice kind="error" title="Could not change the skill link.">
            {change.error.message}
          </Notice>
        )}
        {link ? (
          <>
            <strong>
              {link.skill?.title ?? 'Linked skill'} · v{link.version}
            </strong>
            {link.skill ? (
              working ? (
                <details>
                  <summary className="cursor-pointer font-medium">View procedure</summary>
                  <ManualInstructions skill={link.skill} />
                </details>
              ) : (
                <ManualInstructions skill={link.skill} />
              )
            ) : (
              <Notice kind="attention" title="This version is no longer published.">
                Stop and check the current procedure before continuing.
              </Notice>
            )}
            {allowed && (
              <DsButton type="button" className="justify-self-start" onClick={() => void remove()}>
                Remove link
              </DsButton>
            )}
            <TaskRunPanel
              key={link.id}
              task={task}
              linkId={link.id}
              manage={editable && view.data.canManage}
              onRelease={onRelease}
              open={allowed && !!link.skill}
              checklistReady={checklistReady}
            />
          </>
        ) : allowed ? (
          <>
            <DsButton
              type="button"
              className="justify-self-start"
              onClick={() => setChoosing(!choosing)}
              aria-expanded={choosing}
            >
              {choosing ? 'Close search' : 'Choose skill'}
            </DsButton>
            {choosing && <SkillPicker canCreateChecklist={canCreateChecklist} link={save} />}
          </>
        ) : (
          <DsMeta>No linked skill.</DsMeta>
        )}
      </fieldset>
    </DsSection>
  );
}
