import { useState } from 'react';
import { format, isValid } from 'date-fns';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsMeta, DsPill, Notice, useConfirm } from '../../../layout/page';
import { useTaskPeople } from '../hooks/useTaskQueries';
import { useTaskAgent } from '../hooks/useTaskAgent';
import { canSendForReview } from '../taskReview';
import { askItToCheck } from '../../../../../shared/agent-runs';
import {
  agentReviewer,
  VASCO_AGENT_ID,
  VASCO_RUN_MS,
  type TaskAgentChoice,
  type TaskAgentWork,
} from '../../../../../shared/task-agents';
import type { Task } from '../types';

const time = (value: string | null) => {
  const date = new Date(value ?? '');
  return isValid(date) ? format(date, 'd MMM, HH:mm') : '';
};

interface Props {
  task: Task;
  editable: boolean;
  busy: boolean;
  /** Why giving it must wait, e.g. unsaved edits the agent would not see. */
  issue: string | null;
}

/** How often an agent runs and when it last looked, so staff know when to expect it. */
const howItRuns = (agent: TaskAgentChoice) =>
  agent.id === VASCO_AGENT_ID
    ? 'Vasco works inside Navigate Wealth and starts at once. It only writes drafts: it cannot sign in, open files or contact anyone.'
    : (agent.runs
        ? `${agent.name} runs on a schedule: ${agent.runs}. `
        : askItToCheck(agent) + ' ') +
      (agent.checkedAt
        ? `It last checked its tasks on ${time(agent.checkedAt)}.`
        : 'No task check recorded yet.');

/** Vasco has no schedule to wait for: it is busy, or it needs a word from a person to start. */
function vascoStanding({ openedAt }: TaskAgentWork) {
  if (!openedAt)
    return {
      tone: 'neutral' as const,
      label: 'Not started',
      progress: 'Save an update that says what to do and Vasco starts, or take the task back.',
    };
  if (Date.now() - Date.parse(openedAt) < VASCO_RUN_MS)
    return {
      tone: 'info' as const,
      label: 'Working',
      progress: `Started on ${time(openedAt)}. It usually takes less than a minute, then the card moves to Review.`,
    };
  return {
    tone: 'warn' as const,
    label: 'Stopped',
    progress: `Started on ${time(openedAt)} and did not finish. Save an update to start it again, or take the task back.`,
  };
}

/** How far the agent is, in the pill and in a sentence. */
function standing(work: TaskAgentWork, waiting: boolean) {
  const { agentName, question, openedAt, answeredAt, sentBackAt } = work;
  if (waiting)
    return {
      tone: 'neutral' as const,
      label: 'On hold',
      progress: 'On hold until the task is resumed.',
    };
  if (question)
    return {
      tone: 'warn' as const,
      label: 'Needs help',
      progress: `Asked on ${time(work.askedAt)}. ${agentName} goes on once someone answers.`,
    };
  if (work.agentId === VASCO_AGENT_ID) return vascoStanding(work);
  if (openedAt)
    return {
      tone: 'info' as const,
      label: 'Working',
      progress: `Read the card on ${time(openedAt)}. When it is done, the card moves to Review.`,
    };
  let progress = `Given on ${time(work.givenAt)}. ${agentName} starts when it next checks its tasks.`;
  if (answeredAt)
    progress = `Answered on ${time(answeredAt)}. ${agentName} reads it when it next checks its tasks.`;
  else if (sentBackAt)
    progress = `Sent back on ${time(sentBackAt)}. ${agentName} reads your note when it next checks its tasks.`;
  return { tone: 'neutral' as const, label: 'Not started', progress };
}

/** Give the card to an agent, see how far it is, answer it, or take it back. */
export function TaskAgent({ task, editable, busy, issue }: Props) {
  const directory = useTaskPeople();
  const { view, change } = useTaskAgent(task.id);
  const { confirm, confirmDialog } = useConfirm();
  const [draft, setDraft] = useState<{ agentId: string; instructions: string }>();
  const [reply, setReply] = useState({ to: '', text: '' });
  const { agents = [], work } = view.data ?? {};
  const open = canSendForReview(task);
  const selfId = directory.data?.selfId;

  if (!open) return null;

  // Keep the local reply or instructions, but do not act on stale agent data.
  if (view.isError)
    return (
      <Notice
        kind="attention"
        title={view.data ? 'Agent status may be out of date.' : 'Could not check the agent status.'}
        action={
          <DsButton type="button" disabled={view.isFetching} onClick={() => void view.refetch()}>
            Retry status
          </DsButton>
        }
      >
        We’ll check again automatically.
      </Notice>
    );

  if (work?.state === 'given') {
    const { agentName } = work;
    const stop = async () => {
      const ok = await confirm({
        title: `Take this back from ${agentName}?`,
        description: `${agentName} stops working on it. Its notes stay on the task.`,
        confirmLabel: 'Take it back',
      });
      if (ok) change.mutate({ action: 'stop', workId: work.id });
    };
    const { question, askedAt } = work;
    // An answer belongs to the question it was written for, never to a later one.
    const answer = reply.to === askedAt ? reply.text : '';
    const sendAnswer = () => {
      if (askedAt)
        change.mutate({ action: 'answer', workId: work.id, askedAt, answer: answer.trim() });
    };
    const waiting = task.status !== 'new' && task.status !== 'in_progress';
    const { tone, label, progress } = standing(work, waiting);
    // Only an outside agent has a schedule to say something about.
    const holder = agents.find((a) => a.id === work.agentId && a.id !== VASCO_AGENT_ID);
    return (
      <section
        aria-labelledby="task-agent-card"
        className="grid min-w-0 max-w-[880px] gap-3 rounded-lg border border-nw-line bg-white p-4 [overflow-wrap:anywhere] sm:p-5"
      >
        {confirmDialog}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="task-agent-card" className="font-semibold text-nw-ink">
            With {agentName}
          </h2>
          <DsPill tone={tone}>{label}</DsPill>
        </div>
        <DsMeta aria-live="polite">{progress}</DsMeta>
        {holder && !waiting && !question && !work.openedAt && <DsMeta>{howItRuns(holder)}</DsMeta>}
        {!work.connected && (
          <Notice kind="attention" title={`${agentName} cannot work on this at the moment.`}>
            {work.agentId === VASCO_AGENT_ID
              ? 'All agents are paused.'
              : 'It is disconnected, paused or has tasks switched off.'}{' '}
            Take the task back, or ask a super admin to check the Agent Hub.
          </Notice>
        )}
        {question && (
          <div className="grid gap-2">
            <h3 className="text-sm font-medium text-nw-ink">{agentName} asks</h3>
            <p className="whitespace-pre-wrap text-sm text-nw-ink">{question}</p>
            {editable && (
              <fieldset disabled={busy || change.isPending} className="grid min-w-0 gap-2">
                <Textarea
                  aria-label={`Your answer to ${agentName}`}
                  placeholder="Your answer. Never write a password here."
                  maxLength={4000}
                  value={answer}
                  onChange={(event) => setReply({ to: askedAt ?? '', text: event.target.value })}
                  className="min-h-[80px]"
                />
                <div className="ds-toolbar">
                  <DsButton
                    type="button"
                    variant="primary"
                    disabled={!answer.trim()}
                    onClick={sendAnswer}
                  >
                    Send answer
                  </DsButton>
                </div>
              </fieldset>
            )}
          </div>
        )}
        <div className="grid gap-1">
          <h3 className="text-sm font-medium text-nw-ink">Instructions</h3>
          <p className="whitespace-pre-wrap text-sm text-nw-ink">{work.instructions}</p>
        </div>
        {change.error && <Notice kind="error" title={change.error.message} />}
        {editable && (
          <fieldset disabled={busy || change.isPending} className="ds-toolbar min-w-0">
            <DsButton type="button" onClick={() => void stop()}>
              Take it back
            </DsButton>
          </fieldset>
        )}
      </section>
    );
  }

  const givable =
    editable && !task.is_template && (task.status === 'new' || task.status === 'in_progress');
  if (!givable || (!draft && !agents.length)) return null;

  if (!draft)
    return (
      <div className="ds-toolbar min-w-0">
        <DsButton
          type="button"
          disabled={busy}
          onClick={() => setDraft({ agentId: agents[0].id, instructions: '' })}
        >
          Give to an agent
        </DsButton>
      </div>
    );

  const agent = agents.find((a) => a.id === draft.agentId);
  const instructions = draft.instructions.trim();
  const reviewer = selfId
    ? agentReviewer(directory.data?.people ?? [], task.reviewer_id, selfId)
    : null;
  const reviewerName = reviewer && (reviewer.id === selfId ? 'you' : reviewer.name);
  const give = () => {
    if (!agent || view.isFetching) return;
    change.mutate(
      { action: 'give', createdAt: task.created_at, agentId: agent.id, instructions },
      { onSuccess: () => setDraft(undefined) },
    );
  };
  return (
    <section
      aria-labelledby="task-agent-give"
      className="grid min-w-0 max-w-[880px] gap-4 rounded-lg border border-nw-line bg-white p-4 [overflow-wrap:anywhere] sm:p-5"
    >
      <h2 id="task-agent-give" className="font-semibold text-nw-ink">
        Give to an agent
      </h2>
      <fieldset disabled={busy || change.isPending} className="grid min-w-0 gap-3">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-nw-ink">
          Agent
          <select
            className="w-full min-w-0 rounded border bg-white p-2 font-normal"
            value={agent?.id ?? ''}
            disabled={!agents.length}
            onChange={(event) => {
              setDraft({ ...draft, agentId: event.target.value });
              change.reset();
            }}
          >
            {!agent && (
              <option value="" disabled>
                {agents.length ? 'Choose another agent' : 'No agents available'}
              </option>
            )}
            {agents.map(({ id, name, open: count }) => (
              <option key={id} value={id}>
                {name} · {count} open
              </option>
            ))}
          </select>
        </label>
        {agent ? (
          <DsMeta aria-live="polite">{howItRuns(agent)}</DsMeta>
        ) : (
          <Notice
            kind="attention"
            title="The selected agent is unavailable."
            action={
              <DsButton
                type="button"
                disabled={view.isFetching}
                onClick={() => void view.refetch()}
              >
                Refresh agents
              </DsButton>
            }
          >
            {agents.length
              ? 'Choose another agent or check again.'
              : 'Your instructions are still here.'}
          </Notice>
        )}
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-nw-ink">
          {agent ? 'Instructions for ' + agent.name : 'Instructions'}
          <Textarea
            autoFocus
            maxLength={4000}
            value={draft.instructions}
            placeholder="What to do, and when to stop and say so."
            onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
            className="min-h-[110px] font-normal"
          />
        </label>
        <DsMeta>
          {agent?.name ?? 'The agent'} also gets the whole card: description, checklist, updates,
          file names and the linked skill. ID, tax and bank account numbers are taken out. Never
          write a password here.
        </DsMeta>
        <DsMeta>
          When it is done the card moves to Review
          {reviewerName ? ` for ${reviewerName}` : ''}. Only a person can complete it.
        </DsMeta>
        {change.error && <Notice kind="error" title={change.error.message} />}
        {issue && <Notice kind="attention" title={issue} />}
        <div className="ds-toolbar">
          <DsButton
            type="button"
            variant="primary"
            disabled={!agent || view.isFetching || !instructions || !!issue}
            onClick={give}
          >
            Give to {agent?.name ?? 'an agent'}
          </DsButton>
          <DsButton type="button" onClick={() => setDraft(undefined)}>
            Cancel
          </DsButton>
        </div>
      </fieldset>
    </section>
  );
}
