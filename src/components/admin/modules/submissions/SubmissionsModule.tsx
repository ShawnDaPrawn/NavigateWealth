/**
 * Submissions: an inbox of what comes in from the website, the client portal
 * and Ask Vasco. Each one is handled when its task is completed, so there is
 * nothing here to move by hand: the list says where each task is.
 *
 * The view, the type and the open submission are in the address
 * (?show=handled, ?type=quote, ?id=<id>, which the links in emails use).
 */

import { useState, useCallback, useRef } from 'react';
import { Inbox, RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/utils';
import {
  DsPage,
  ErrorState,
  PageHeader,
  useBreadcrumbTrail,
  useConfirm,
  useRecordInUrl,
  useUrlState,
} from '../../layout/page';
import { useCurrentUserPermissions } from '../personnel/shell';
import { submissionsApi } from './api';
import { SubmissionInviteModal } from './components/SubmissionInviteModal';
import { SubmissionPage } from './components/SubmissionPage';
import { SubmissionsInbox, type TypeFilter } from './components/SubmissionsInbox';
import { InboxSkeleton } from './components/SubmissionsSkeleton';
import { SUBMISSION_TYPE_CONFIG } from './constants';
import { useMakeTask } from './hooks/useMakeTask';
import { useSubmissions } from './hooks/useSubmissions';
import { SHOWS } from './submissionInbox';
import type { Submission, SubmissionStatus, SubmissionType } from './types';

const TYPE_FILTERS: TypeFilter[] = [
  'all',
  ...(Object.keys(SUBMISSION_TYPE_CONFIG) as SubmissionType[]),
];

const MOVED: Record<SubmissionStatus, string> = {
  new: 'Back in Open',
  pending: 'Marked as pending',
  completed: 'Marked as handled',
  archived: 'Archived',
};

export function SubmissionsModule() {
  const { confirm, confirmDialog } = useConfirm();
  const [show, setShow] = useUrlState('show', 'open', SHOWS);
  const [type, setType] = useUrlState<TypeFilter>('type', 'all', TYPE_FILTERS);
  const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const { submissions, isLoading, error, updateSubmission, deleteSubmission, refetch } =
    useSubmissions();

  // ── The open submission in the address ──
  // A link may name a submission that arrived after the list was read: fetch
  // it by id; an unknown id is dropped with a message.
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const missingIds = useRef(new Map<string, string>());
  useRecordInUrl('id', selectedSubmission?.id ?? null, {
    ready: !isLoading && fetchingId === null,
    openFromUrl: (id) => {
      const found = submissions.find((s) => s.id === id);
      if (found) {
        setSelectedSubmission(found);
        return 'opened';
      }
      if (isLoading) return 'waiting';
      if (missingIds.current.has(id)) {
        const reason = missingIds.current.get(id);
        missingIds.current.delete(id);
        if (reason) {
          toast.error("Couldn't open the submission", { description: reason });
        } else {
          toast.error('Submission not found', {
            description: 'It may have been deleted. You are back on the list.',
          });
        }
        return 'missing';
      }
      if (fetchingId !== id) {
        setFetchingId(id);
        submissionsApi
          .getById(id)
          .then((sub) => {
            if (sub) setSelectedSubmission(sub);
            else missingIds.current.set(id, '');
          })
          .catch((err) => {
            console.error('Failed to load deep-linked submission:', err);
            // A 404 is "not found"; anything else is a failure to load.
            const message = err instanceof Error ? err.message : String(err);
            missingIds.current.set(id, /not found|404/i.test(message) ? '' : message);
          })
          .finally(() => setFetchingId(null));
      }
      return 'waiting';
    },
    closeFromUrl: () => setSelectedSubmission(null),
  });

  // ── Handlers ──

  const handleStatusChange = useCallback(
    async (id: string, status: SubmissionStatus) => {
      const result = await updateSubmission(id, { status });
      if (result.success) {
        toast.success(MOVED[status]);
        // Keep the open page in sync
        setSelectedSubmission((prev) => (prev && prev.id === id ? { ...prev, status } : prev));
      } else {
        toast.error('Failed to update status', { description: result.error });
      }
    },
    [updateSubmission],
  );

  const handleNotesChange = useCallback(
    async (id: string, notes: string) => {
      return updateSubmission(id, { notes });
    },
    [updateSubmission],
  );

  // A submission opened from a link may not be in the list, so the page is told too.
  // By then the reader may have gone back, and it must not open again.
  const making = useMakeTask((made) =>
    setSelectedSubmission((open) => (open?.id === made.id ? made : open)),
  );
  const { mutateAsync: makeTask } = making;
  const mayMakeTask = useCurrentUserPermissions().canDo('tasks', 'create');
  const handleMakeTask = useCallback(
    // The toast has already said why it failed.
    (id: string) => makeTask(id).catch(() => undefined),
    [makeTask],
  );

  const deleteNow = useCallback(
    async (id: string) => {
      const result = await deleteSubmission(id);
      if (result.success) {
        toast.success('Submission deleted');
        setSelectedSubmission((prev) => (prev?.id === id ? null : prev));
      } else {
        toast.error('Failed to delete submission');
      }
    },
    [deleteSubmission],
  );

  // From the list: ask first.
  const handleDeleteFromList = useCallback(
    async (submission: Submission) => {
      const ok = await confirm({
        title: 'Delete submission?',
        description: 'This permanently deletes the submission. This action cannot be undone.',
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (ok) await deleteNow(submission.id);
    },
    [confirm, deleteNow],
  );

  useBreadcrumbTrail(
    selectedSubmission ? [{ label: selectedSubmission.submitterName || 'Submission' }] : [],
  );

  // ── Render: an open submission is a page ──
  if (selectedSubmission) {
    const current = submissions.find((s) => s.id === selectedSubmission.id) ?? selectedSubmission;
    return (
      <SubmissionPage
        key={current.id}
        submission={current}
        onClose={() => setSelectedSubmission(null)}
        onStatusChange={handleStatusChange}
        onNotesChange={handleNotesChange}
        onMakeTask={mayMakeTask ? handleMakeTask : undefined}
        onDelete={deleteNow}
      />
    );
  }

  return (
    <DsPage>
      <PageHeader
        title="Submissions"
        description="What comes in from the website, the client portal and Ask Vasco. Each one is handled when its task is completed."
        actions={
          <>
            <Button
              variant="outline"
              size="icon"
              onClick={() => void refetch()}
              disabled={isLoading}
              aria-label="Refresh"
              title="Refresh"
            >
              <RefreshCw
                className={cn('h-4 w-4', isLoading && 'animate-spin')}
                aria-hidden="true"
              />
            </Button>
            <Button onClick={() => setShowInviteModal(true)}>
              <Send className="h-4 w-4" aria-hidden="true" />
              Invite a client
            </Button>
          </>
        }
      />

      {isLoading ? (
        <InboxSkeleton />
      ) : error ? (
        <ErrorState
          title="Unable to load submissions"
          description="Something went wrong while loading submissions. Nothing you entered was lost."
          onRetry={() => void refetch()}
          details={error}
        />
      ) : submissions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-nw-line bg-white px-6 py-16 text-center">
          <Inbox className="mb-4 h-10 w-10 text-gray-300" aria-hidden="true" />
          <h3 className="text-base font-semibold text-nw-ink">No submissions yet</h3>
          <p className="mt-1 mb-5 max-w-sm text-sm text-nw-text-3">
            Website form submissions appear here as they arrive.
          </p>
          <Button onClick={() => setShowInviteModal(true)}>Send a form link</Button>
        </div>
      ) : (
        <SubmissionsInbox
          submissions={submissions}
          show={show}
          onShow={setShow}
          type={type}
          onType={setType}
          makingId={making.isPending ? making.variables : null}
          onView={setSelectedSubmission}
          onMakeTask={mayMakeTask ? (id) => void handleMakeTask(id) : undefined}
          onStatusChange={(id, status) => void handleStatusChange(id, status)}
          onDelete={(submission) => void handleDeleteFromList(submission)}
        />
      )}

      <SubmissionInviteModal open={showInviteModal} onClose={() => setShowInviteModal(false)} />
      {confirmDialog}
    </DsPage>
  );
}
