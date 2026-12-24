import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { copyToClipboard } from '../../../../../utils/clipboard';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsMeta, DsPill, Notice } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel';
import { TasksAPI } from '../api';
import { useTaskPeople } from '../hooks';
import { canDecide, reviewEvidence } from '../taskReview';
import type { Task, TaskChecklistItem, TaskComment, UpdateTaskInput } from '../types';

interface Props {
  task: Task;
  checklist: readonly TaskChecklistItem[];
  files: number;
  /** Newest first, only when loaded for this revision. */
  comments: readonly TaskComment[] | undefined;
  refreshing: boolean;
  editable: boolean;
  busy: boolean;
  /** Why approval must wait, e.g. unsaved edits on the page. */
  approvalIssue: string | null;
  save: (input: UpdateTaskInput, done?: () => void) => void;
}

/** The review card: what was done, what to check, and the decision. */
export function TaskReview({
  task,
  checklist,
  files,
  comments,
  refreshing,
  editable,
  busy,
  approvalIssue,
  save,
}: Props) {
  const directory = useTaskPeople();
  const { isSuperAdmin } = useCurrentUserPermissions();
  const client = useQueryClient();
  const [back, setBack] = useState<string>();
  const selfId = directory.data?.selfId;
  const decide = editable && canDecide(task, selfId, isSuperAdmin);
  const mine = !!selfId && task.reviewer_id === selfId;
  const reviewer =
    directory.data?.people.find((person) => person.id === task.reviewer_id)?.name ?? 'the reviewer';
  const updates = comments?.filter((item) => !item.kind || item.kind === 'update');
  const { draft, issue } = reviewEvidence(task, comments);
  const retryDraft = () => {
    void client.invalidateQueries({ queryKey: tasksKeys.lists() });
    void client.invalidateQueries({ queryKey: tasksKeys.comments(task.id) });
  };
  const ticked = checklist.filter((item) => item.completed).length;
  const base = { id: task.id, expected_updated_at: task.updated_at };

  const note = useMutation({
    mutationFn: (text: string) => TasksAPI.addComment(task.id, text, task.created_at),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: tasksKeys.comments(task.id) });
      // The note is what starts Vasco again on a card sent back to it.
      void client.invalidateQueries({ queryKey: tasksKeys.agent(task.id) });
    },
    onError: () =>
      toast.error('Sent back, but the note was not saved', {
        description: 'Add it as an update on the task.',
      }),
  });

  const sendBack = () => {
    const text = back?.trim();
    if (!text) return;
    save({ ...base, status: 'in_progress' }, () => {
      note.mutate('Sent back: ' + text);
      setBack(undefined);
    });
  };

  return (
    <section
      aria-labelledby="task-review"
      className="grid min-w-0 max-w-[880px] gap-4 rounded-lg border border-nw-line bg-white p-4 [overflow-wrap:anywhere] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="task-review" className="font-semibold text-nw-ink">
          In review
        </h2>
        <DsPill tone={mine ? 'warn' : 'neutral'}>
          {mine ? 'Waiting for you' : 'Waiting for ' + reviewer}
        </DsPill>
      </div>

      <div className="grid gap-1">
        <h3 className="ds-meta">What was done</h3>
        {task.waiting_reason ? (
          <p className="whitespace-pre-wrap text-sm text-nw-ink">{task.waiting_reason}</p>
        ) : (
          <DsMeta>No note was added when it was sent.</DsMeta>
        )}
      </div>

      {issue &&
        (refreshing ? (
          <DsMeta role="status">Loading review history</DsMeta>
        ) : (
          <Notice
            kind="attention"
            title={
              issue === 'draft'
                ? 'Could not confirm the agent’s latest work.'
                : 'Could not confirm the review history.'
            }
            action={
              <DsButton type="button" onClick={retryDraft}>
                {issue === 'draft' ? 'Retry draft' : 'Retry review'}
              </DsButton>
            }
          >
            Review the latest work before approving this task.
          </Notice>
        ))}

      {draft && (
        <div className="grid min-w-0 gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="ds-meta">Draft by Vasco</h3>
            <DsButton
              onClick={() =>
                copyToClipboard(draft).then(
                  () => toast.success('Draft copied'),
                  () => toast.error('Could not copy. Select the text and copy it.'),
                )
              }
            >
              Copy draft
            </DsButton>
          </div>
          <p className="whitespace-pre-wrap rounded-md border border-nw-line bg-nw-paper-3 p-3 text-sm text-nw-ink">
            {draft}
          </p>
        </div>
      )}

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <div className="grid gap-0.5">
          <dt className="ds-meta">Checklist</dt>
          <dd className="m-0 text-nw-ink">
            {checklist.length ? `${ticked} of ${checklist.length} ticked` : 'No checklist'}
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="ds-meta">Files</dt>
          <dd className="m-0 text-nw-ink">{files}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="ds-meta">Updates</dt>
          <dd className="m-0 text-nw-ink">{updates?.length ?? '—'}</dd>
        </div>
      </dl>

      {decide && back === undefined && (
        <fieldset disabled={busy} className="ds-toolbar min-w-0">
          <DsButton
            variant="primary"
            disabled={!!approvalIssue || !!issue}
            onClick={() => save({ ...base, status: 'completed' })}
          >
            Approve and complete
          </DsButton>
          <DsButton onClick={() => setBack('')}>Send back</DsButton>
          {approvalIssue && <DsMeta>{approvalIssue}</DsMeta>}
        </fieldset>
      )}

      {decide && back !== undefined && (
        <fieldset disabled={busy} className="grid min-w-0 gap-3">
          <label className="grid gap-1.5 text-sm font-medium text-nw-ink">
            What still needs doing
            <Textarea
              aria-label="What still needs doing"
              maxLength={4900}
              value={back}
              onChange={(event) => setBack(event.target.value)}
              className="min-h-[90px]"
            />
          </label>
          <div className="ds-toolbar">
            <DsButton variant="primary" disabled={!back.trim()} onClick={sendBack}>
              Send back
            </DsButton>
            <DsButton onClick={() => setBack(undefined)}>Cancel</DsButton>
          </div>
        </fieldset>
      )}

      {!decide && editable && (
        <fieldset disabled={busy} className="ds-toolbar min-w-0">
          <DsButton onClick={() => save({ ...base, status: 'in_progress' })}>Take it back</DsButton>
          <DsMeta>Only {reviewer} or a super admin can approve it.</DsMeta>
        </fieldset>
      )}
    </section>
  );
}
