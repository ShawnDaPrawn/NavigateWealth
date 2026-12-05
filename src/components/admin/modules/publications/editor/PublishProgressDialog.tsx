/**
 * The publish confirmation and progress dialog: confirm, notify toggle, and the live campaign progress.
 *
 * Split out of `ArticleEditor.tsx` (1,422 lines). Presentational: it owns no state.
 *
 * Built on the shared `Dialog` parts so it wears the admin's Navigator design
 * like every other dialog (navy scrim, Newsreader title, violet primary
 * button, themed checkbox). It used to be a hand-drawn overlay with a green
 * button and a blue progress panel, which the admin theme could not reach.
 */
import type { Dispatch, SetStateAction } from 'react';
import { Button } from '../../../../ui/button';
import { Checkbox } from '../../../../ui/checkbox';
import { Progress } from '../../../../ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '../../../../ui/utils';
import { DsPill, DsStat, DsStats, Notice, type DsTone } from '../../../layout/page';
import type { ArticleNotificationCampaign, ArticleNotificationJob } from '../types';

interface PublishProgressDialogProps {
  activePublishFailedCount: number;
  activePublishLastError: string | null;
  activePublishPendingCount: number;
  activePublishProcessedCount: number;
  activePublishProgressPercent: number;
  activePublishRecipientCount: number;
  activePublishSentCount: number;
  activePublishStatus: string | null;
  closePublishDialog: (navigateBack: boolean) => void;
  handlePublishConfirm: () => void | Promise<void>;
  isEditMode: boolean;
  isPublishingNow: boolean;
  notifySubscribers: boolean;
  publishActivityStep: 'preparing' | 'saving' | 'publishing' | 'queueing';
  publishCampaign: ArticleNotificationCampaign | null;
  publishDialogBusy: boolean;
  publishInFlight: boolean;
  publishJob: ArticleNotificationJob | null;
  setNotifySubscribers: Dispatch<SetStateAction<boolean>>;
  showPublishDialog: boolean;
}

const STEP_ORDER = ['preparing', 'saving', 'publishing', 'queueing'] as const;
const STEP_PERCENT = { preparing: 20, saving: 45, publishing: 70, queueing: 90 } as const;

function statusTone(status: string | null): DsTone {
  switch (status) {
    case 'completed':
      return 'ok';
    case 'completed_with_failures':
    case 'no_recipients':
      return 'warn';
    case 'queue_failed':
      return 'bad';
    default:
      return 'info';
  }
}

function statusLabel(status: string | null): string {
  const text = (status || 'queued').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function PublishProgressDialog({
  activePublishFailedCount,
  activePublishLastError,
  activePublishPendingCount,
  activePublishProcessedCount,
  activePublishProgressPercent,
  activePublishRecipientCount,
  activePublishSentCount,
  activePublishStatus,
  closePublishDialog,
  handlePublishConfirm,
  isEditMode,
  isPublishingNow,
  notifySubscribers,
  publishActivityStep,
  publishCampaign,
  publishDialogBusy,
  publishInFlight,
  publishJob,
  setNotifySubscribers,
  showPublishDialog,
}: PublishProgressDialogProps) {
  const hasDelivery = Boolean(publishCampaign || publishJob);
  const isConfirmStep = !isPublishingNow && !hasDelivery;
  // Only the confirm step may be dismissed by Escape, the scrim or the ×.
  // Once publishing starts, the dialog closes through its own buttons.
  const locked = publishDialogBusy || hasDelivery;

  const stepIndex = STEP_ORDER.indexOf(publishActivityStep);
  const stepStatus = (index: number): ActivityStatus =>
    index < stepIndex ? 'done' : index === stepIndex ? 'active' : 'pending';

  return (
    <Dialog
      open={showPublishDialog}
      onOpenChange={(open) => {
        if (!open && !locked) closePublishDialog(false);
      }}
    >
      <DialogContent
        className="max-w-lg"
        hideCloseButton={!isConfirmStep || publishDialogBusy}
        onEscapeKeyDown={(e) => locked && e.preventDefault()}
        onInteractOutside={(e) => locked && e.preventDefault()}
      >
        {isPublishingNow && !hasDelivery ? (
          <>
            <DialogHeader>
              <DialogTitle>Publishing article</DialogTitle>
              <DialogDescription>Keep this window open until it finishes.</DialogDescription>
            </DialogHeader>

            <Progress
              value={STEP_PERCENT[publishActivityStep]}
              className="h-1.5"
              aria-label="Publish progress"
            />

            <ol className="space-y-1" aria-label="Publish steps">
              <PublishActivityRow label="Preparing publish request" status={stepStatus(0)} />
              <PublishActivityRow
                label={isEditMode ? 'Saving latest article changes' : 'Creating article record'}
                status={stepStatus(1)}
              />
              <PublishActivityRow
                label="Publishing article to the website"
                status={stepStatus(2)}
              />
              <PublishActivityRow
                label={notifySubscribers ? 'Queueing newsletter delivery' : 'Finalizing publish'}
                status={stepStatus(3)}
              />
            </ol>
          </>
        ) : !hasDelivery ? (
          <>
            <DialogHeader>
              <DialogTitle>Publish this article?</DialogTitle>
              <DialogDescription>
                It will be immediately visible to all users on the website.
              </DialogDescription>
            </DialogHeader>

            <label
              htmlFor="publish-notify-subscribers"
              className="flex cursor-pointer items-start gap-3 rounded-[4px] border border-nw-line px-4 py-3 transition-colors hover:border-nw-line-heavy"
            >
              <Checkbox
                id="publish-notify-subscribers"
                checked={notifySubscribers}
                onCheckedChange={(checked) => setNotifySubscribers(checked === true)}
                disabled={publishDialogBusy}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-nw-text-strong">
                  Notify newsletter subscribers
                </span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">
                  Email all confirmed subscribers a link to this article.
                </span>
              </span>
            </label>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => closePublishDialog(false)}
                disabled={publishDialogBusy}
              >
                Cancel
              </Button>
              <Button onClick={handlePublishConfirm} disabled={publishDialogBusy}>
                {publishDialogBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {publishDialogBusy ? 'Publishing…' : 'Publish now'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pr-0">
                <DialogTitle>
                  {publishInFlight ? 'Publishing and sending' : 'Publish summary'}
                </DialogTitle>
                <DsPill tone={statusTone(activePublishStatus)}>
                  {statusLabel(activePublishStatus)}
                </DsPill>
              </div>
              <DialogDescription>
                {publishInFlight
                  ? 'The article is live. Newsletter delivery is in progress.'
                  : activePublishStatus === 'queue_failed'
                    ? 'The article is live, but the newsletter could not be queued.'
                    : activePublishStatus === 'no_recipients'
                      ? 'The article is live. No eligible newsletter recipients were found.'
                      : 'The article is live and newsletter delivery has finished this run.'}
              </DialogDescription>
            </DialogHeader>

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Newsletter progress</span>
                <span className="font-medium tabular-nums text-nw-text-strong">
                  {activePublishProcessedCount} / {activePublishRecipientCount}
                </span>
              </div>
              <Progress
                value={activePublishProgressPercent}
                className="h-1.5"
                aria-label="Newsletter progress"
              />
            </div>

            <DsStats className="!grid-cols-2 !gap-2">
              <DsStat label="Recipients" value={activePublishRecipientCount} />
              <DsStat label="Remaining" value={activePublishPendingCount} />
              <DsStat label="Sent" value={activePublishSentCount} />
              <DsStat label="Failed" value={activePublishFailedCount} />
            </DsStats>

            {activePublishLastError &&
              (activePublishFailedCount > 0 || activePublishStatus === 'queue_failed') && (
                <Notice kind="attention" title="Latest delivery issue:">
                  {activePublishLastError}
                </Notice>
              )}

            <DialogFooter>
              {publishInFlight ? (
                <Button variant="outline" onClick={() => closePublishDialog(true)}>
                  Continue in background
                </Button>
              ) : (
                <Button onClick={() => closePublishDialog(true)}>Done</Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

type ActivityStatus = 'pending' | 'active' | 'done';

function PublishActivityRow({ label, status }: { label: string; status: ActivityStatus }) {
  return (
    <li
      className="flex items-center gap-3 py-1.5"
      aria-current={status === 'active' ? 'step' : undefined}
    >
      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
          status === 'done' && 'border-green-200 bg-green-50 text-green-600',
          status === 'active' && 'border-nw-violet text-nw-violet',
          status === 'pending' && 'border-nw-line',
        )}
        aria-hidden="true"
      >
        {status === 'done' ? (
          <Check className="h-3 w-3" strokeWidth={3} />
        ) : status === 'active' ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : null}
      </span>
      <span
        className={cn(
          'text-sm',
          status === 'active' && 'font-medium text-nw-text-strong',
          status === 'done' && 'text-nw-text-2',
          status === 'pending' && 'text-muted-foreground',
        )}
      >
        {label}
      </span>
    </li>
  );
}
