import { format, parseISO } from 'date-fns';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsMeta, Notice } from '../../../layout/page';
import { STATUS_DISPLAY_LABELS } from '../constants';
import { useTaskPeople } from '../hooks/useTaskQueries';
import { useTaskToday } from '../hooks/useTaskToday';
import { isWaiting, WAITING_STATUSES } from '../types';
import type { Task, UpdateTaskInput, WaitingStatus } from '../types';

export type FollowUpDraft = { status: WaitingStatus; date: string; reason: string; stamp: string };
interface Props {
  task: Task;
  editable: boolean;
  busy: boolean;
  approvalIssue: string | null;
  draft?: FollowUpDraft;
  edit: (value?: FollowUpDraft) => void;
  save: (input: UpdateTaskInput) => void;
}

export function TaskFollowUp({ task, editable, busy, approvalIssue, draft, edit, save }: Props) {
  const today = useTaskToday();
  const directory = useTaskPeople();
  const waiting = isWaiting(task.status) ? task.status : undefined;
  const approval = task.status === 'awaiting_approval';
  const reviewer = directory.data?.people?.find(
    (person) => person.id === task.reviewer_id && person.canReview !== false,
  );
  const mine = reviewer && reviewer.id === directory.data?.selfId;
  const base = { id: task.id, expected_updated_at: task.updated_at };
  const initial: FollowUpDraft = {
    status: waiting ?? 'waiting_client',
    date: task.follow_up_date ?? '',
    reason: task.waiting_reason ?? '',
    stamp: task.updated_at,
  };
  if (editable && draft) {
    const request = draft.status === 'awaiting_approval' && !approval;
    const stale = draft.stamp !== task.updated_at;
    const reason = draft.reason.trim();
    const reviewerReady = reviewer && !mine && directory.isSuccess && directory.data.selfId;
    const issue = stale
      ? 'The task changed. Discard this follow-up draft and check the latest details.'
      : request &&
        (approvalIssue || (!reviewerReady && 'Save a reviewer other than yourself first.'));
    const invalid =
      issue ||
      !draft.date ||
      draft.date < today ||
      draft.date.length !== 10 ||
      draft.reason.length > 500 ||
      (draft.status === 'blocked' && !reason);

    const input = {
      ...base,
      status: draft.status,
      follow_up_date: draft.date,
      waiting_reason: reason || null,
    };
    return (
      <fieldset
        disabled={busy}
        className="grid min-w-0 gap-3 rounded-lg border border-nw-line bg-white p-3"
      >
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1">
            Waiting for
            <select
              aria-label="Waiting for"
              className="w-full min-w-0 rounded border bg-white p-2"
              value={draft.status}
              disabled={approval}
              onChange={(event) => edit({ ...draft, status: event.target.value as WaitingStatus })}
            >
              {WAITING_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_DISPLAY_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1">
            Follow-up date *
            <Input
              type="date"
              aria-label="Follow-up date"
              required
              min={today}
              value={draft.date}
              onChange={(e) => edit({ ...draft, date: e.target.value })}
            />
          </label>
        </div>
        <label className="grid gap-1">
          Reason{draft.status === 'blocked' && ' *'}
          <Textarea
            aria-label="Reason"
            required={draft.status === 'blocked'}
            maxLength={500}
            value={draft.reason}
            onChange={(e) => edit({ ...draft, reason: e.target.value })}
          />
        </label>
        {draft.date && draft.date < today && <DsMeta>Choose today or a later date.</DsMeta>}
        {request && !issue && <DsMeta>Reviewer · {reviewer?.name}</DsMeta>}
        {draft.status === 'blocked' && !reason && (
          <DsMeta>Add the reason this task is blocked.</DsMeta>
        )}
        {issue && <Notice kind="attention" title={issue} />}
        <div className="ds-toolbar">
          <DsButton type="button" disabled={!!invalid} onClick={() => save(input)}>
            {request ? 'Request approval' : 'Save follow-up'}
          </DsButton>
          <DsButton type="button" onClick={() => edit()}>
            Discard follow-up
          </DsButton>
        </div>
      </fieldset>
    );
  }
  return (
    <div className="grid min-w-0 max-w-[880px] gap-2 text-sm [overflow-wrap:anywhere]">
      {waiting && (
        <>
          <strong>
            Follow up {task.follow_up_date && format(parseISO(task.follow_up_date), 'dd MMM yyyy')}
            {approval && reviewer && ' · ' + reviewer.name}
          </strong>
          {task.waiting_reason && <p className="whitespace-pre-wrap">{task.waiting_reason}</p>}
        </>
      )}
      {editable && (
        <fieldset disabled={busy} className="ds-toolbar min-w-0">
          <DsButton type="button" onClick={() => edit(initial)}>
            {waiting ? 'Reschedule' : 'Set follow-up'}
          </DsButton>
          {waiting && (
            <DsButton type="button" onClick={() => save({ ...base, status: 'in_progress' })}>
              {approval ? 'Withdraw request' : 'Resume task'}
            </DsButton>
          )}
          {approval && mine && directory.isSuccess && (
            <>
              <DsButton
                type="button"
                disabled={!!approvalIssue}
                onClick={() => save({ ...base, status: 'completed' })}
              >
                Approve and complete
              </DsButton>
              {approvalIssue && <DsMeta>{approvalIssue}</DsMeta>}
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
