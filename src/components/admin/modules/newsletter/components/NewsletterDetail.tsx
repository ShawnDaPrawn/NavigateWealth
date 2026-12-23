/**
 * Newsletter — one newsletter, from draft to sent.
 *
 * Draft or scheduled: the PDF, the editable title/description/audience and
 * the send actions. While sending: live progress and a stop button. Stopped
 * on a provider fault: the reason and a retry. Finished: delivered / failed /
 * read tiles and the per-recipient log.
 */
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Eye,
  FlaskConical,
  MoreHorizontal,
  Globe,
  Loader2,
  MailCheck,
  MailX,
  RotateCcw,
  Save,
  Send,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../ui/alert-dialog';
import { Button } from '../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Notice as SharedNotice, PageHeader, useConfirm } from '../../../layout/page';
import { Card, CardContent, CardHeader } from '../../../../ui/card';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { DESCRIPTION_MAX_LENGTH, TITLE_MAX_LENGTH } from '../constants';
import {
  useCancelCampaign,
  useDeleteCampaign,
  usePublishToWebsite,
  useUnpublishFromWebsite,
  useResumeCampaign,
  useScheduleCampaign,
  useSendCampaignNow,
  useSendTest,
  useStudioCampaignStats,
  useStudioDashboard,
  useStudioLists,
  useUpdateCampaign,
  useUploadCampaignPdf,
} from '../hooks/useNewsletterStudio';
import type { NewsletterCampaign, NewsletterCaps } from '../types';
import { isCampaignDeletable } from '../utils/campaign';
import { formatIssueMonth } from '../utils/issueMonth';
import { formatDateTime, formatNumber, formatRate, formatRelative } from '../utils/format';
import { openPdf } from '../utils/openPdf';
import { schedulerHealth } from '../utils/scheduler';
import { AudiencePicker } from './AudiencePicker';
import { CampaignProgressLine } from './CampaignProgressLine';
import { PdfDropzone } from './PdfDropzone';
import { CampaignStatusBadge } from './StatusBadge';
import { ScheduleDialog, SendNowDialog, TestSendDialog } from './campaign-detail/CampaignDialogs';
import { RecipientsPanel } from './campaign-detail/RecipientsPanel';
import { BackToList, DetailRow, Notice, SectionHeader, StatTile } from './shared';

const EDITABLE: NewsletterCampaign['status'][] = ['draft', 'scheduled'];
const IN_FLIGHT: NewsletterCampaign['status'][] = ['queued', 'sending'];

export function NewsletterDetail({
  campaign,
  caps,
  onDeleted,
  onBack,
}: {
  campaign: NewsletterCampaign;
  caps: NewsletterCaps;
  onDeleted: () => void;
  /** Back to the list ("‹ Back to newsletters"). */
  onBack?: () => void;
}) {
  const editable = EDITABLE.includes(campaign.status);
  const [editing, setEditing] = useState(false);
  const inFlight = IN_FLIGHT.includes(campaign.status);
  const terminal = campaign.status === 'finished' || campaign.status === 'cancelled';
  const remove = useDeleteCampaign();
  const { confirm, confirmDialog } = useConfirm();
  const canDelete = caps.delete && isCampaignDeletable(campaign);

  const handleDelete = async () => {
    const ok = await confirm({
      title: `Delete “${campaign.title}”?`,
      description:
        'This removes the newsletter, its PDF and its delivery history. Emails already delivered are unaffected. This cannot be undone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(campaign.id, { onSuccess: onDeleted });
  };

  return (
    <div className="space-y-6">
      {onBack ? <BackToList onClick={onBack} /> : null}
      <PageHeader
        title={campaign.title}
        description={<CampaignStatusBadge status={campaign.status} />}
        actions={
          canDelete ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  className="text-red-600 focus:text-red-700"
                  disabled={remove.isPending}
                  onSelect={() => void handleDelete()}
                >
                  <Trash2 className="h-4 w-4" aria-hidden /> Delete newsletter
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />
      {confirmDialog}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {campaign.source === 'routine' && campaign.status === 'draft' ? (
            <SharedNotice kind="attention" title="Handed over by the monthly routine">
              — check the PDF, the title and the description, then send it or schedule it. Nothing
              goes out until you do.
            </SharedNotice>
          ) : null}

          {campaign.status === 'paused' ? (
            <SharedNotice kind="error" title="Delivery stopped">
              <span className="break-words">
                — {campaign.lastError ?? 'the email provider rejected the sender.'}
              </span>
            </SharedNotice>
          ) : null}

          {inFlight || terminal || campaign.status === 'paused' ? (
            <StatsCard campaign={campaign} />
          ) : null}

          {editable ? (
            <DraftEditor campaign={campaign} caps={caps} onEditing={setEditing} />
          ) : (
            <SentSummary campaign={campaign} />
          )}

          {campaign.recipientCount > 0 ? <RecipientsPanel campaign={campaign} /> : null}
        </div>

        <div className="space-y-6">
          <ActionsCard campaign={campaign} caps={caps} editing={editable && editing} />
        </div>
      </div>
    </div>
  );
}

// ── Draft editor ─────────────────────────────────────────────────────────────

function DraftEditor({
  campaign,
  caps,
  onEditing,
}: {
  campaign: NewsletterCampaign;
  caps: NewsletterCaps;
  onEditing: (value: boolean) => void;
}) {
  const [title, setTitle] = useState(campaign.title);
  const [description, setDescription] = useState(campaign.description);
  const [listIds, setListIds] = useState(campaign.listIds);
  useEffect(() => {
    setTitle(campaign.title);
    setDescription(campaign.description);
    setListIds(campaign.listIds);
  }, [campaign.id, campaign.title, campaign.description, campaign.listIds]);

  const lists = useStudioLists();
  const update = useUpdateCampaign();
  const upload = useUploadCampaignPdf();

  const dirty =
    title.trim() !== campaign.title ||
    description.trim() !== campaign.description ||
    listIds.join('|') !== campaign.listIds.join('|');
  // Both writes replace the campaign record. Keep their inputs stable until the
  // returned campaign is cached, so a later edit cannot be lost on refresh.
  const saving = update.isPending || upload.isPending;
  const pendingEdits = dirty || saving;
  useEffect(() => {
    onEditing(pendingEdits);
    return () => onEditing(false);
  }, [pendingEdits, onEditing]);
  const valid =
    title.trim().length > 0 &&
    title.trim().length <= TITLE_MAX_LENGTH &&
    description.trim().length > 0 &&
    description.trim().length <= DESCRIPTION_MAX_LENGTH;
  // No audience requirement, matching NewsletterEditor: a website-only draft
  // must still be able to save a title or description correction without
  // first being given an audience it will never email (review finding).

  return (
    <Card className="gap-0">
      <CardHeader className="pb-4">
        <SectionHeader
          icon={Eye}
          title="What goes out"
          description="The PDF is attached to the email and linked behind a “Read the newsletter” button."
        />
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label>Newsletter PDF</Label>
          <PdfDropzone
            stored={campaign.pdf}
            pending={upload.isPending}
            disabled={!caps.create || update.isPending}
            onSelect={(file) => upload.mutate({ id: campaign.id, file })}
            onPreview={campaign.pdf ? () => openPdf(campaign.id) : undefined}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="nl-detail-title">Title</Label>
          <Input
            id="nl-detail-title"
            value={title}
            maxLength={TITLE_MAX_LENGTH}
            disabled={!caps.create || saving}
            onChange={(e) => setTitle(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Also the email subject line.</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="nl-detail-description">Description</Label>
          <Textarea
            id="nl-detail-description"
            value={description}
            maxLength={DESCRIPTION_MAX_LENGTH}
            disabled={!caps.create || saving}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
          />
          <p className="text-xs text-muted-foreground">
            Shown in the email above the “Read the newsletter” button.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Audience</Label>
          <AudiencePicker
            lists={lists.data ?? []}
            loading={lists.isLoading}
            error={lists.error}
            onRetry={() => void lists.refetch()}
            value={listIds}
            onChange={setListIds}
            disabled={!caps.create || saving}
          />
        </div>

        {caps.create ? (
          <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4 flex-wrap">
            {dirty ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setTitle(campaign.title);
                  setDescription(campaign.description);
                  setListIds(campaign.listIds);
                }}
                disabled={saving}
              >
                Discard changes
              </Button>
            ) : null}
            <Button
              onClick={() =>
                update.mutate({
                  id: campaign.id,
                  patch: { title: title.trim(), description: description.trim(), listIds },
                })
              }
              disabled={!dirty || !valid || saving}
            >
              {update.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Save className="h-4 w-4" aria-hidden />
              )}
              Save changes
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ── Read-only summary once sending has begun ─────────────────────────────────

function SentSummary({ campaign }: { campaign: NewsletterCampaign }) {
  return (
    <Card className="gap-0">
      <CardHeader className="pb-3">
        <SectionHeader icon={Eye} title="What went out" />
      </CardHeader>
      <CardContent>
        <dl className="divide-y divide-border/60">
          <DetailRow label="Title">{campaign.title}</DetailRow>
          <DetailRow label="Description">
            <span className="whitespace-pre-line">{campaign.description}</span>
          </DetailRow>
          <DetailRow label="Audience">{campaign.listNames.join(', ') || '—'}</DetailRow>
          <DetailRow label="PDF">
            {campaign.pdf ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-purple-700 underline-offset-2 hover:underline dark:text-purple-300"
                onClick={() => openPdf(campaign.id)}
              >
                {campaign.pdf.fileName} <Eye className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : (
              '—'
            )}
          </DetailRow>
          {campaign.startedAt ? (
            <DetailRow label="Started">{formatDateTime(campaign.startedAt)}</DetailRow>
          ) : null}
          {campaign.completedAt ? (
            <DetailRow label={campaign.status === 'cancelled' ? 'Cancelled' : 'Finished'}>
              {formatDateTime(campaign.completedAt)}
            </DetailRow>
          ) : null}
        </dl>
      </CardContent>
    </Card>
  );
}

// ── Actions ──────────────────────────────────────────────────────────────────

function ActionsCard({
  campaign,
  caps,
  editing,
}: {
  campaign: NewsletterCampaign;
  caps: NewsletterCaps;
  editing: boolean;
}) {
  const [testOpen, setTestOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const lists = useStudioLists();
  const dashboard = useStudioDashboard();
  const sendTest = useSendTest();
  const schedule = useScheduleCampaign();
  const sendNow = useSendCampaignNow();
  const resume = useResumeCampaign();
  const cancel = useCancelCampaign();
  const publish = usePublishToWebsite();
  const unpublish = useUnpublishFromWebsite();

  const editable = EDITABLE.includes(campaign.status);
  const inFlight = IN_FLIGHT.includes(campaign.status);
  const hasPdf = Boolean(campaign.pdf);
  const hasAudience = campaign.listIds.length > 0;
  const live = campaign.website;
  const schedulerLive = schedulerHealth(dashboard.data?.processor).level === 'live';

  return (
    <>
      <Card className="gap-0">
        <CardHeader className="pb-3">
          <SectionHeader icon={Send} title="Send" />
        </CardHeader>
        <CardContent className="space-y-3">
          {editing && (
            <p role="status" className="text-sm">
              Finish saving or discard edits before sending, scheduling or publishing.
            </p>
          )}
          {campaign.status === 'scheduled' ? (
            <Notice tone="info" icon={CalendarClock} title="Scheduled">
              Sends {formatDateTime(campaign.scheduledAt)}. Edit the details until then, or cancel.
            </Notice>
          ) : null}
          {editable && !hasPdf ? (
            <Notice tone="warn" icon={AlertTriangle} title="Upload the PDF first">
              The newsletter cannot be tested, scheduled or sent until its PDF is uploaded.
            </Notice>
          ) : null}
          {inFlight ? (
            <div className="space-y-2">
              <CampaignProgressLine campaign={campaign} />
              <p className="text-xs text-muted-foreground">
                Delivery runs in the background in small batches. Last progress{' '}
                {formatRelative(campaign.lastProgressAt)}.
              </p>
            </div>
          ) : null}

          {caps.send && editable ? (
            <div className="grid gap-2">
              <Button
                variant="outline"
                onClick={() => setTestOpen(true)}
                disabled={editing || !hasPdf || sendTest.isPending}
              >
                <FlaskConical className="h-4 w-4" aria-hidden /> Send myself a test
              </Button>
              <Button
                variant="outline"
                onClick={() => setScheduleOpen(true)}
                disabled={editing || !hasPdf || !hasAudience || schedule.isPending}
              >
                <CalendarClock className="h-4 w-4" aria-hidden />
                {campaign.status === 'scheduled' ? 'Change the time' : 'Schedule'}
              </Button>
              <Button
                onClick={() => setSendOpen(true)}
                disabled={editing || !hasPdf || !hasAudience || sendNow.isPending}
              >
                {sendNow.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Send className="h-4 w-4" aria-hidden />
                )}
                Send now
              </Button>
              {!hasAudience ? (
                <p className="text-xs text-muted-foreground">
                  No audience chosen, so there is nobody to email. You can still publish it on the
                  website below.
                </p>
              ) : null}
            </div>
          ) : null}

          {caps.send && campaign.status === 'paused' ? (
            <Button onClick={() => resume.mutate(campaign.id)} disabled={resume.isPending}>
              {resume.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RotateCcw className="h-4 w-4" aria-hidden />
              )}
              Retry delivery
            </Button>
          ) : null}

          {caps.send &&
          (inFlight || campaign.status === 'scheduled' || campaign.status === 'paused') ? (
            <Button
              variant="outline"
              className="w-full text-rose-700 hover:text-rose-800 dark:text-rose-300"
              onClick={() => setCancelOpen(true)}
              disabled={cancel.isPending}
            >
              <Square className="h-4 w-4" aria-hidden />
              {inFlight ? 'Stop sending' : 'Cancel'}
            </Button>
          ) : null}

          {campaign.status === 'finished' ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Delivery finished{' '}
              {formatRelative(campaign.completedAt)}.
            </p>
          ) : null}
        </CardContent>

        <TestSendDialog
          open={testOpen}
          onOpenChange={setTestOpen}
          pending={sendTest.isPending}
          onSend={(emails) => sendTest.mutateAsync({ id: campaign.id, emails })}
        />
        <ScheduleDialog
          open={scheduleOpen}
          onOpenChange={setScheduleOpen}
          schedulerLive={schedulerLive}
          pending={schedule.isPending}
          current={campaign.scheduledAt}
          onSchedule={(iso) => schedule.mutateAsync({ id: campaign.id, scheduledAt: iso })}
        />
        <SendNowDialog
          open={sendOpen}
          onOpenChange={setSendOpen}
          campaign={campaign}
          lists={lists.data ?? []}
          pending={sendNow.isPending}
          onConfirm={() => {
            sendNow.mutate(campaign.id);
            setSendOpen(false);
          }}
        />

        <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {inFlight ? 'Stop sending?' : 'Cancel this newsletter?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {inFlight
                  ? 'Recipients already delivered keep their email; everyone else is skipped. This cannot be resumed.'
                  : 'The newsletter will not be sent. You can delete it afterwards.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep going</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  cancel.mutate(campaign.id);
                  setCancelOpen(false);
                }}
              >
                {inFlight ? 'Stop sending' : 'Cancel newsletter'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Card>
      {caps.send ? (
        <Card className="gap-0">
          <CardHeader className="pb-3">
            <SectionHeader icon={Globe} title="Website" />
          </CardHeader>
          <CardContent className="space-y-2">
            {live ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Live under {formatIssueMonth(campaign.issueMonth)} since{' '}
                  {formatRelative(live.publishedAt)}.{' '}
                  <a
                    href={`/resources/newsletter/${live.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-purple-700 underline-offset-2 hover:underline dark:text-purple-300"
                  >
                    View the page
                  </a>
                </p>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => unpublish.mutate(campaign.id)}
                  disabled={unpublish.isPending}
                >
                  {unpublish.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Globe className="h-4 w-4" aria-hidden />
                  )}
                  Remove from the website
                </Button>
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  Publishing adds it to Resources → Newsletters under{' '}
                  {formatIssueMonth(campaign.issueMonth)}. No email is sent.
                </p>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => publish.mutate({ id: campaign.id })}
                  disabled={editing || !hasPdf || publish.isPending}
                >
                  {publish.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Globe className="h-4 w-4" aria-hidden />
                  )}
                  Publish on the website
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

// ── Stats ────────────────────────────────────────────────────────────────────

function StatsCard({ campaign }: { campaign: NewsletterCampaign }) {
  const stats = useStudioCampaignStats(campaign.id);
  const sent = stats.data?.sentCount ?? campaign.sentCount;
  const failed = stats.data?.failedCount ?? campaign.failedCount;
  const read = stats.data?.readCount ?? campaign.readCount;
  return (
    <div className="ds-stats">
      <StatTile icon={MailCheck} label="Delivered" value={formatNumber(sent)} tone="emerald" />
      <StatTile
        icon={MailX}
        label="Failed"
        value={formatNumber(failed)}
        tone={failed > 0 ? 'rose' : 'slate'}
      />
      <StatTile icon={Users} label="Read" value={formatNumber(read)} tone="purple" />
      <StatTile
        icon={Eye}
        label="Read rate"
        value={sent > 0 ? formatRate(read, sent) : '—'}
        tone="purple"
        hint="Recipients who opened the newsletter from the email"
      />
    </div>
  );
}
