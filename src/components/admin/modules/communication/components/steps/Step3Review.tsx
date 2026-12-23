import { useState } from 'react';
import {
  Users,
  Mail,
  FileText,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Button } from '../../../../../ui/button';
import { Badge } from '../../../../../ui/badge';
import { Alert, AlertDescription } from '../../../../../ui/alert';
import { Separator } from '../../../../../ui/separator';
import { toast } from 'sonner';
import { ClientGroup, CommunicationDraft, SchedulingConfig } from '../../types';
import { SchedulingOptions } from '../SchedulingOptions';
import { communicationApi } from '../../api';
import { toCampaignSchedule } from '../../schedulePayload';
import { sanitizeComposerHtml } from '../../composerHtml';
import { estimateGroupRecipients, getDraftGroups } from '../../groupSelection';
import { describeRepeat, formatSastMoment, scheduleProblem } from '@/shared/communication/schedule';
import { renderEmailLayout } from '@/shared/email/emailLayout';
import {
  EmailPreviewFrame,
  EmailSchemeToggle,
  type EmailPreviewScheme,
} from '../EmailPreviewFrame';

interface Step3Props {
  draft: CommunicationDraft;
  updateDraft: (updates: Partial<CommunicationDraft>) => void;
  onBack: () => void;
  onReset: () => void;
  /** Opens the History tab after a send (and starts a new message). */
  onViewHistory?: () => void;
  /** Whether the current user has 'send' capability. Defaults to true for backwards compat. */
  canSend?: boolean;
}

function toGroupRef(group: ClientGroup) {
  return { id: group.id, name: group.name, type: group.type, clientCount: group.clientCount };
}

/** "Send now", "Schedule for 16 Nov, 08:00" or "Schedule repeating send". */
function sendLabel(scheduling: CommunicationDraft['scheduling']): string {
  if (scheduling.type === 'immediate') return 'Send now';
  if (scheduling.isRecurring) return 'Schedule repeating send';
  if (!scheduling.startDate) return 'Schedule';
  const day = scheduling.startDate.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
  return `Schedule for ${day}${scheduling.time ? `, ${scheduling.time}` : ''}`;
}

export function Step3Review({
  draft,
  updateDraft,
  onBack,
  onReset,
  onViewHistory,
  canSend = true,
}: Step3Props) {
  const [isSending, setIsSending] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    ok: boolean;
    title: string;
    message: string;
  } | null>(null);
  const [previewScheme, setPreviewScheme] = useState<EmailPreviewScheme>('light');
  const selectedGroups = getDraftGroups(draft);
  const isGroupSend = draft.recipientType === 'group' && selectedGroups.length > 0;
  const hasCustomGroup = selectedGroups.some((g) => g.type === 'custom');

  const schedule = toCampaignSchedule(draft.scheduling);
  const problem = scheduleProblem(schedule, new Date());

  const handleSend = async () => {
    // The page may have been open past the chosen time.
    const problemNow = scheduleProblem(schedule, new Date());
    if (problemNow) {
      toast.error(problemNow);
      return;
    }
    setIsSending(true);
    try {
      // Map the draft to the campaign payload shape expected by the server
      const campaignPayload = {
        subject: draft.subject,
        bodyHtml: sanitizeComposerHtml(draft.bodyHtml),
        channel: draft.channel || 'email',
        recipientType: draft.recipientType,
        selectedRecipients: draft.selectedRecipients.map((r) => ({
          id: r.id,
          email: r.email,
          firstName: r.firstName || '',
          lastName: r.lastName || r.surname || '',
          name: r.firstName ? `${r.firstName} ${r.surname || r.lastName || ''}`.trim() : r.email,
          phone: r.phone || '',
        })),
        // `selectedGroups` is what the server sends to; `selectedGroup` (the
        // first) is kept for older readers of the campaign record.
        ...(draft.recipientType === 'group' && selectedGroups.length > 0
          ? {
              selectedGroup: toGroupRef(selectedGroups[0]),
              selectedGroups: selectedGroups.map(toGroupRef),
            }
          : {}),
        attachments: draft.attachments,
        scheduling: schedule,
      };

      // 1. Create/Persist Campaign
      const campaign = await communicationApi.createCampaign(campaignPayload);

      // 2. If Send Now, trigger send
      if (draft.scheduling.type === 'immediate') {
        const result = await communicationApi.sendCampaign(campaign.id);
        const ok = result?.success && result.status === 'completed';
        const title = ok
          ? 'Campaign sent'
          : result?.status === 'partial'
            ? 'Some messages failed'
            : 'Campaign delivery failed';
        const failed = result?.failed == null ? '' : ' · ' + result.failed + ' failed';
        const message =
          (result ? result.sent + ' sent' + failed + '. ' : '') +
          (ok ? '' : 'Check History before retrying to avoid duplicate messages.');
        setConfirmation({ ok: !!ok, title, message });
        if (ok) toast.success(title);
        else toast.error(title);
      } else {
        toast.success('Campaign scheduled successfully!');
        setConfirmation({
          ok: true,
          title: 'Campaign scheduled',
          message: `Your message will be sent on ${schedule.startDate ? formatSastMoment(schedule.startDate) : ''}. You can cancel it in History until then.`,
        });
      }
    } catch (error) {
      console.error(error);
      const msg = error instanceof Error ? error.message : 'Unknown error occurred';
      toast.error('Failed to process request: ' + msg);
    } finally {
      setIsSending(false);
    }
  };

  const handleSchedulingChange = (config: SchedulingConfig) => {
    updateDraft({ scheduling: config });
  };

  if (confirmation) {
    return (
      <div className="flex flex-col items-center justify-center py-16 space-y-6 animate-in zoom-in-95 duration-500">
        {confirmation.ok ? (
          <CheckCircle2 className="h-12 w-12 text-green-600" />
        ) : (
          <AlertTriangle className="h-12 w-12 text-amber-600" />
        )}
        <div className="text-center space-y-2" role="status">
          <h2 className="text-3xl font-bold text-gray-900">{confirmation.title}</h2>
          <p className="text-muted-foreground text-lg">{confirmation.message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onViewHistory && (
            <Button onClick={onViewHistory} variant="outline">
              View in History
            </Button>
          )}
          <Button onClick={onReset}>Start a new message</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Summary */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Campaign Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Recipients Section */}
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Users className="h-4 w-4" /> Recipients
                </h3>
                <div className="bg-muted/30 p-4 rounded-lg border">
                  {isGroupSend ? (
                    <div className="space-y-3">
                      <p className="font-medium text-lg">
                        {selectedGroups.length === 1
                          ? selectedGroups[0].name
                          : `${selectedGroups.length} groups`}
                      </p>
                      <ul className="space-y-2" aria-label="Selected groups">
                        {selectedGroups.map((group) => (
                          <li key={group.id} className="rounded-md border bg-white px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">{group.name}</span>
                              <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                                {group.clientCount} {group.clientCount === 1 ? 'client' : 'clients'}
                                <Badge className="capitalize">{group.type}</Badge>
                              </span>
                            </div>
                            {group.description && (
                              <p className="mt-0.5 text-sm text-muted-foreground">
                                {group.description}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                      {selectedGroups.length > 1 && (
                        <p className="text-sm text-muted-foreground">
                          A client in more than one of these groups gets the message once.
                        </p>
                      )}

                      {hasCustomGroup && (
                        <Alert className="bg-blue-50 border-blue-200 mt-2">
                          <AlertTriangle className="h-4 w-4 text-blue-600" />
                          <AlertDescription className="text-blue-700 text-xs">
                            Custom group membership is read when the message is sent. Any changes to
                            a group before the send date will automatically update the recipient
                            list.
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  ) : (
                    <div>
                      <p className="font-medium text-lg">
                        {draft.selectedRecipients.length} Client(s) Selected
                      </p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        {draft.selectedRecipients.slice(0, 5).map((c) => (
                          <Badge key={c.id} variant="outline">
                            {c.firstName} {c.surname}
                          </Badge>
                        ))}
                        {draft.selectedRecipients.length > 5 && (
                          <Badge variant="outline">
                            +{draft.selectedRecipients.length - 5} more
                          </Badge>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <Separator />

              {/* Email Content Section */}
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Mail className="h-4 w-4" /> Message Details
                </h3>
                <div className="bg-muted/30 p-4 rounded-lg border space-y-3">
                  <div>
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      Subject
                    </span>
                    <p className="font-medium">{draft.subject}</p>
                  </div>

                  <div>
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      Attachments
                    </span>
                    {draft.attachments.length > 0 ? (
                      <div className="flex flex-wrap gap-2 mt-1">
                        {draft.attachments.map((f) => (
                          <Badge key={f.id} variant="secondary" className="flex items-center gap-1">
                            <FileText className="h-3 w-3" /> {f.name}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">None</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                        Email Preview
                      </span>
                      <EmailSchemeToggle value={previewScheme} onChange={setPreviewScheme} />
                    </div>
                    {/* The real email layout — the same renderer the server sends with. */}
                    <div className="mt-2 overflow-hidden rounded-lg border shadow-sm">
                      <EmailPreviewFrame
                        html={renderEmailLayout({
                          title: draft.subject || 'Navigate Wealth',
                          bodyHtml: draft.bodyHtml
                            ? sanitizeComposerHtml(draft.bodyHtml)
                            : '<p style="color:#9ca3af;font-style:italic;">No content...</p>',
                        })}
                        scheme={previewScheme}
                        maxHeight={480}
                        title="Email preview"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Scheduling & Actions */}
        <div className="space-y-6">
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>When to send</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <SchedulingOptions config={draft.scheduling} onChange={handleSchedulingChange} />

              {schedule.type === 'scheduled' && (
                <p className="text-sm text-muted-foreground" role="status">
                  {problem ??
                    [
                      `Sends on ${formatSastMoment(schedule.startDate!)}.`,
                      describeRepeat(schedule) && `${describeRepeat(schedule)}.`,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                </p>
              )}

              <Separator />

              <div className="space-y-4">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Estimated recipients</span>
                  <span className="font-medium">
                    {draft.recipientType === 'group'
                      ? estimateGroupRecipients(selectedGroups)
                      : draft.selectedRecipients.length}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      {/* Back / Send stay pinned to the bottom of the page */}
      <div className="sticky bottom-0 z-10 flex justify-between border-t border-nw-line bg-white/95 py-3 backdrop-blur">
        <Button variant="outline" onClick={onBack} disabled={isSending} className="gap-2">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
        </Button>
        <Button
          onClick={handleSend}
          disabled={isSending || problem !== null || !canSend}
          className="gap-2"
        >
          {isSending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isSending ? 'Processing' : sendLabel(draft.scheduling)}
        </Button>
      </div>
    </div>
  );
}
