/**
 * One submission as a page of its own (design system: records are pages), kept
 * in the address (?id=<id>). On the left: what they sent, the client, the notes
 * and the history. On the right: the task that handles it.
 *
 * Its task decides where it is, so nothing here moves it by hand once it has
 * one. A sign-up is handled in Applications.
 */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsPage,
  DsPill,
  useConfirm,
  type DsTone,
} from '../../../layout/page';
import { moduleSearchParams } from '../../../layout/moduleSearchParams';
import { BackLink } from '../../../layout/page/FilterControls';
import { useCurrentUserPermissions } from '../../personnel/shell';
import { COLUMN_LABELS, columnOf, taskAddress, useTaskGlance } from '../../tasks/shell';
import { RECEIVED_FROM } from '../constants';
import { isOpen, isSignUp, receivedOn } from '../submissionInbox';
import { submissionSummary, text } from '../submissionSummary';
import type { Submission, SubmissionStatus } from '../types';
import { Fact } from './Fact';
import { SubmissionClient } from './SubmissionClient';
import { SubmissionHistory } from './SubmissionHistory';
import { SubmissionNotes } from './SubmissionNotes';
import { SubmissionSent } from './SubmissionSent';
import { SubmissionTask } from './SubmissionTask';

interface SubmissionPageProps {
  submission: Submission;
  /** Back to the list. */
  onClose: () => void;
  onStatusChange: (id: string, status: SubmissionStatus) => Promise<unknown>;
  onNotesChange: (id: string, notes: string) => Promise<{ success: boolean }>;
  /** Makes the task that handles it. Left out for somebody who may not make one. */
  onMakeTask?: (id: string) => Promise<unknown>;
  /** Deletes the submission; the page asks first. */
  onDelete: (id: string) => Promise<unknown> | void;
}

function stateOf(submission: Submission): { tone?: DsTone; state: string } {
  const { status, task } = submission;
  if (isSignUp(submission)) return { state: 'In Applications' };
  if (status === 'completed') return { tone: 'ok', state: 'Handled' };
  if (status === 'archived') return { state: 'Archived' };
  if (!task) return { tone: 'warn', state: 'Open · no task yet' };
  const column = columnOf(task.status);
  return { tone: 'info', state: 'Open · task in ' + (column ? COLUMN_LABELS[column] : 'To-Do') };
}

/** The application itself. An unfinished one is not in the list Applications opens on. */
function applicationAddress({ applicationId, applicationStatus }: Submission['payload']): string {
  const address = moduleSearchParams('applications');
  if (applicationStatus === 'draft' || applicationStatus === 'in_progress') {
    address.set('status', 'incomplete');
  }
  const id = text(applicationId);
  if (/^[\w-]+$/.test(id)) address.set('application', id);
  return address.toString();
}

/** Where a sign-up is handled, in place of a task. */
function Application({ payload }: Submission) {
  const navigate = useNavigate();
  const go = (address: string) => () => navigate('/admin?' + address);
  const number = text(payload.applicationNumber);
  const userId = text(payload.userId);
  return (
    <DsCard>
      <DsCardHead title="Application" />
      <DsCardBody className="grid gap-3.5">
        <dl className="m-0 grid gap-2.5">
          {number && <Fact label="Number">{number}</Fact>}
          <Fact label="Account type">{text(payload.accountType) || 'Personal client'}</Fact>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={go(applicationAddress(payload))}>
            View in Applications
          </Button>
          {userId && (
            <Button size="sm" variant="outline" onClick={go(`module=clients&clientId=${userId}`)}>
              Open client profile
            </Button>
          )}
        </div>
      </DsCardBody>
    </DsCard>
  );
}

export function SubmissionPage({
  submission,
  onClose,
  onStatusChange,
  onNotesChange,
  onMakeTask,
  onDelete,
}: SubmissionPageProps) {
  const [busy, setBusy] = useState<'moving' | 'making' | null>(null);
  const navigate = useNavigate();
  const { confirm, confirmDialog } = useConfirm();
  const mayOpenTasks = useCurrentUserPermissions().canDo('tasks', 'view');
  const { id, task, status, submittedAt, sourceChannel } = submission;
  const glance = useTaskGlance(task?.id);

  const during = async (what: 'moving' | 'making', work: () => Promise<unknown>) => {
    setBusy(what);
    await work();
    setBusy(null);
  };
  const move = (to: SubmissionStatus) => () => void during('moving', () => onStatusChange(id, to));
  const remove = async () => {
    const ok = await confirm({
      title: 'Delete submission?',
      description: 'This permanently deletes the submission. This action cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) await onDelete(id);
  };

  const signUp = isSignUp(submission);
  const byHand = !task && !signUp;
  const { kind, about } = submissionSummary(submission);
  const from = submission.submitterName?.trim() || submission.submitterEmail;
  const { tone, state } = stateOf(submission);
  const byline = [
    about,
    `Received from ${RECEIVED_FROM[sourceChannel] ?? sourceChannel} on ${receivedOn(submittedAt)}`,
    `SUB-•••${id.slice(-4)}`,
  ];

  let actions: ReactNode;
  if (task)
    actions = mayOpenTasks && (
      <Button onClick={() => navigate('/admin?' + taskAddress(task.id))}>Open the task</Button>
    );
  else if (byHand && isOpen(submission))
    actions = (
      <>
        <Button variant="outline" onClick={move('completed')} disabled={!!busy}>
          Mark handled without a task
        </Button>
        {onMakeTask && (
          <Button onClick={() => void during('making', () => onMakeTask(id))} disabled={!!busy}>
            {busy === 'making' ? 'Making the task' : 'Make a task'}
          </Button>
        )}
      </>
    );
  else if (byHand)
    actions = (
      <Button variant="outline" onClick={move('new')} disabled={!!busy}>
        Reopen
      </Button>
    );

  return (
    <DsPage>
      <BackLink label="Back to submissions" onClick={onClose} />

      <div className="relative flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="grid min-w-0 justify-items-start gap-2">
          <DsPill tone={tone}>{state}</DsPill>
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-nw-ink [overflow-wrap:anywhere]">
            {from ? `${kind} from ${from}` : kind}
          </h1>
          <p className="text-sm text-nw-text-3 [overflow-wrap:anywhere]">
            {byline.filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
          {actions}
          {/* On a phone it sits top right: the buttons fill the width. */}
          <div className="max-lg:absolute max-lg:-top-1 max-lg:right-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More submission actions">
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {byHand && status !== 'archived' && (
                  <DropdownMenuItem onSelect={move('archived')}>Archive</DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() => void remove()}
                  className="text-red-600 focus:bg-red-50 focus:text-red-700"
                >
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* In one column, the task comes straight after what they sent. */}
      <div className="@container">
        <div className="grid items-start gap-5 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @4xl:grid-rows-[auto_1fr]">
          <SubmissionSent submission={submission} />
          <div className="min-w-0 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
            {signUp ? (
              <Application {...submission} />
            ) : (
              <SubmissionTask submission={submission} mayMakeOne={!!onMakeTask} glance={glance} />
            )}
          </div>
          <div className="grid min-w-0 gap-5">
            {!signUp && <SubmissionClient submission={submission} />}
            <SubmissionNotes
              notes={submission.notes}
              onSave={(notes) => onNotesChange(id, notes)}
            />
            {!signUp && <SubmissionHistory submission={submission} glance={glance} />}
          </div>
        </div>
      </div>

      {confirmDialog}
    </DsPage>
  );
}
