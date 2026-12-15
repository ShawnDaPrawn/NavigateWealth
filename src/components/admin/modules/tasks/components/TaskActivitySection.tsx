import { format, isValid } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { Skeleton } from '../../../../ui/skeleton';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsMeta, DsSection, Notice } from '../../../layout/page';
import { ACTIVITY_LABELS } from '../constants';
import type { useTaskComments } from '../hooks/useTaskComments';

export function TaskActivitySection({
  saved,
  comments,
  draft,
  setDraft,
  disabled,
  canSave,
  saving,
  failed,
  loading,
  retry,
  save,
}: ReturnType<typeof useTaskComments>) {
  return (
    <DsSection title="Updates and history" className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {!saved ? (
        <DsMeta>Save the task before posting an update.</DsMeta>
      ) : (
        <div className="grid min-w-0 gap-2">
          <Textarea
            id="task-update"
            aria-label="Task update"
            placeholder="What changed or needs attention?"
            disabled={disabled}
            maxLength={5000}
            className="min-h-20 resize-y text-sm"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {failed && <Notice kind="error" title="Could not save the update. Please try again." />}
          {draft.trim() && (
            <DsButton
              type="button"
              className="justify-self-end"
              onClick={save}
              disabled={!canSave}
              aria-busy={saving}
            >
              {saving && <Loader2 aria-hidden="true" className="animate-spin" />}
              Save update
            </DsButton>
          )}
        </div>
      )}
      {retry && (
        <Notice
          kind="error"
          title="Could not load task history."
          action={
            <DsButton type="button" onClick={retry}>
              Retry history
            </DsButton>
          }
        />
      )}
      {loading && (
        <div role="status" aria-label="Loading task history">
          <Skeleton className="h-16" />
        </div>
      )}
      {comments.length > 0 ? (
        <ol aria-label="Task history" className="grid min-w-0 gap-3">
          {comments.map(({ id, kind, text, authorName, userName, createdAt }) => {
            const date = new Date(createdAt);
            return (
              <li key={id} className="grid min-w-0 gap-1 border-l-2 border-nw-line pl-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <strong>{authorName || userName || 'Unknown author'}</strong>
                  <DsMeta>
                    {kind ? ACTIVITY_LABELS[kind] : 'Historical update · Author unverified'}
                  </DsMeta>
                  {isValid(date) && (
                    <time dateTime={createdAt} className="ds-meta">
                      {format(date, 'dd MMM yyyy HH:mm')}
                    </time>
                  )}
                </div>
                <p className="whitespace-pre-wrap">{text}</p>
              </li>
            );
          })}
        </ol>
      ) : (
        saved && !loading && !retry && <DsMeta>No updates yet.</DsMeta>
      )}
    </DsSection>
  );
}
