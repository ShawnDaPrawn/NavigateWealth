/**
 * The Activity tab of an envelope: what happened to the document, newest first.
 * A trail that did not load is said to be missing, never to be empty.
 */
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  Ban,
  Bell,
  FileText,
  Mail,
  History,
  CheckCircle2,
  Trash2,
  PenTool,
  UserCheck,
  XCircle,
  MailCheck,
  ShieldCheck,
  Globe,
  Fingerprint,
  AlertTriangle,
  FileSignature,
  ArrowDownToLine,
  Loader2,
  RefreshCw,
  FileDown,
  Eye,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../../../ui/button';
import { cn } from '../../../../ui/utils';
import { describeAction } from '../../../../../shared/esign/eventWords';
import { esignApi } from '../api';
import { ENVELOPE_STATUS_LABELS, SIGNER_STATUS_LABELS } from '../constants';
import type { EsignAuditEvent, EsignEnvelope } from '../types';
import { DsButton, Notice } from '../../../layout/page';

const TONES = {
  grey: 'border-gray-200 bg-gray-50 text-gray-600',
  blue: 'border-blue-200 bg-blue-50 text-blue-600',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-600',
  purple: 'border-purple-200 bg-purple-50 text-purple-600',
  cyan: 'border-cyan-200 bg-cyan-50 text-cyan-600',
  green: 'border-green-200 bg-green-50 text-green-600',
  amber: 'border-amber-200 bg-amber-50 text-amber-600',
  red: 'border-red-200 bg-red-50 text-red-600',
};

type Metadata = Record<string, unknown>;

/** An event's sign in the list. Its name comes from the words the certificate prints. */
interface Look {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  /** What is said beneath the name; without it, the event's reason, person or file. */
  about?: (of: Metadata) => string;
}

const to = (of: Metadata) => (of.signerName as string) || 'recipient';

/** From “sent” to “partially signed”: the words of the badges, not the stored codes. */
const moved =
  (labels: Record<string, string>) =>
  ({ from, to: next }: Metadata) =>
    [from, next].every((status) => typeof status === 'string' && labels[status])
      ? `From “${labels[from as string].toLowerCase()}” to “${labels[next as string].toLowerCase()}”`
      : '';

/** Why a signer's link was replaced: the reasons the server records. */
const LINK_REPLACED: Record<string, string> = {
  post_submit: 'Once they had signed',
  manual_reminder: 'For a reminder',
  envelope_recalled: 'Because the document was recalled',
  soft_deleted: 'Because the document was deleted',
};

const VOIDED: Look = {
  icon: Ban,
  tone: 'red',
  about: ({ reason }) => (reason as string) || 'Envelope was voided by admin',
};

const LOOKS: Record<string, Look> = {
  envelope_created: { icon: FileText, tone: 'blue', about: ({ title }) => (title as string) || '' },
  document_uploaded: {
    icon: ArrowDownToLine,
    tone: 'blue',
    about: ({ fileCount, filename, pageCount }) =>
      Number(fileCount) > 1
        ? `${fileCount} documents merged and uploaded`
        : [filename, pageCount && `${pageCount} pages`].filter(Boolean).join(', '),
  },
  fields_updated: {
    icon: PenTool,
    tone: 'indigo',
    about: ({ fieldCount = 0 }) => `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'}`,
  },
  status_changed: { icon: RefreshCw, tone: 'grey', about: moved(ENVELOPE_STATUS_LABELS) },
  signer_status_changed: { icon: UserCheck, tone: 'grey', about: moved(SIGNER_STATUS_LABELS) },
  signer_token_rotated: {
    icon: History,
    tone: 'grey',
    about: ({ reason }) => LINK_REPLACED[reason as string] ?? '',
  },
  invite_sent: {
    icon: MailCheck,
    tone: 'purple',
    about: (of) => `Signing invitation sent to ${to(of)}`,
  },
  // In red rather than the neutral default. This is the event that explains a
  // stalled envelope: the recipient was never told, so nobody is waiting on a
  // signature they know about. It has to be findable at a glance.
  invite_send_failed: {
    icon: AlertTriangle,
    tone: 'red',
    about: (of) => `Signing invitation to ${to(of)} could not be sent`,
  },
  otp_sent: {
    icon: ShieldCheck,
    tone: 'amber',
    about: ({ note }) => (note as string) || 'Verification code sent to signer',
  },
  otp_resent: {
    icon: ShieldCheck,
    tone: 'amber',
    about: () => 'Verification code resent to signer',
  },
  otp_verified: {
    icon: Fingerprint,
    tone: 'green',
    about: () => 'The signer entered the code they were sent',
  },
  viewed: {
    icon: Eye,
    tone: 'cyan',
    about: () => 'Signer opened the document for the first time',
  },
  signed: {
    icon: FileSignature,
    tone: 'green',
    about: ({ signerName }) => `${signerName || 'Signer'} signed the document`,
  },
  declined: {
    icon: XCircle,
    tone: 'red',
    about: ({ reason }) => (reason ? `Signer declined: “${reason}”` : 'Signer declined to sign'),
  },
  envelope_completed: {
    icon: CheckCircle2,
    tone: 'green',
    about: () => 'All signers have completed signing',
  },
  completion_failed: {
    icon: AlertTriangle,
    tone: 'red',
    about: ({ error }) => (error as string) || 'Envelope completion workflow failed',
  },
  email_failed: {
    icon: AlertTriangle,
    tone: 'amber',
    about: ({ recipients }) =>
      Array.isArray(recipients)
        ? `The signed copy could not be emailed to ${recipients.join(', ')}. Please send it to them.`
        : 'Failed to send notification email',
  },
  reminder_sent: { icon: Bell, tone: 'amber', about: (of) => `Reminder sent to ${to(of)}` },
  envelope_expired_auto: {
    icon: AlertTriangle,
    tone: 'amber',
    about: ({ signedCount = 0, totalSigners = '?' }) =>
      `${signedCount} of ${totalSigners} had signed`,
  },
  recalled: {
    icon: Ban,
    tone: 'red',
    about: ({ reason }) => (reason as string) || 'The links of its signers no longer open',
  },
  voided: VOIDED,
  envelope_voided: VOIDED,
  envelope_voided_bulk: VOIDED,
  field_deleted: { icon: Trash2, tone: 'grey', about: () => 'A form field was removed' },
};

const OTHER: Look = { icon: History, tone: 'grey' };

/** What an event without a sentence of its own is about: its reason, person or file. */
function eventDetail({ reason, signerName, filename }: Metadata): string {
  if (typeof reason === 'string') return `Reason: ${reason}`;
  if (typeof signerName === 'string') return `For ${signerName}`;
  return typeof filename === 'string' ? filename : '';
}

function formatAuditDateTime(dateString?: string): string {
  if (!dateString) return 'N/A';
  try {
    return format(new Date(dateString), 'd MMM yyyy, HH:mm:ss');
  } catch {
    return 'Invalid Date';
  }
}

function getRelativeTime(dateString?: string): string {
  if (!dateString) return '';
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;
    return format(date, 'd MMM');
  } catch {
    return '';
  }
}

/** The log is read again whenever the envelope brings news: a reminder, a signature. */
export function EnvelopeActivity({ envelope }: { envelope: EsignEnvelope }) {
  const envelopeId = envelope.id;
  const [events, setEvents] = useState<EsignAuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // A slow answer for the document opened before is not this one's activity.
    let current = true;
    setLoading(true);
    setFailed(false);
    esignApi
      .getAuditTrail(envelopeId)
      .then((data) => {
        if (current) setEvents(data.events || []);
      })
      .catch(() => {
        if (!current) return;
        setEvents([]);
        setFailed(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [envelopeId, envelope, attempt]);

  const newestFirst = [...events].sort(
    (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">Activity Log</h3>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                await esignApi.downloadAuditTrailCsv(envelopeId);
              } catch (_err) {
                toast.error('Failed to export audit trail');
              }
            }}
            className="h-7 text-xs gap-1"
            title="Export audit trail as CSV"
          >
            <FileDown className="h-3 w-3" />
            Export CSV
          </Button>
          {!failed && (
            <span className="text-xs text-muted-foreground">
              {newestFirst.length} event
              {newestFirst.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mr-2" />
          <span className="text-sm text-muted-foreground">Loading activity...</span>
        </div>
      ) : failed ? (
        <Notice
          kind="error"
          title="The activity of this document could not be loaded."
          action={<DsButton onClick={() => setAttempt((n) => n + 1)}>Try again</DsButton>}
        />
      ) : newestFirst.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <History className="h-10 w-10 mx-auto mb-3 opacity-20" />
          <p className="text-sm">No activity recorded</p>
        </div>
      ) : (
        <div className="relative">
          {/* Timeline connector */}
          <div className="absolute left-[15px] top-4 bottom-4 w-px bg-border" />

          <div className="space-y-0">
            {newestFirst.map((event, index) => {
              const { action = '' } = event;
              const { icon: Icon, tone, about = eventDetail } = LOOKS[action] ?? OTHER;
              const detail = about(event.metadata ?? {});
              const eventTime = event.at;
              const isFirst = index === 0;

              return (
                <div key={event.id || index} className="relative flex gap-3 pb-5 last:pb-0">
                  {/* Timeline dot */}
                  <div
                    className={cn(
                      'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-background',
                      isFirst ? TONES[tone] : 'border-muted bg-muted/30 text-muted-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  {/* Event content */}
                  <div className="flex-1 min-w-0 pt-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground leading-tight">
                          {describeAction(action)}
                        </p>
                        {detail && (
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                            {detail}
                          </p>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0 whitespace-nowrap pt-0.5">
                        {getRelativeTime(eventTime)}
                      </span>
                    </div>

                    {/* Actor & metadata row */}
                    <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                      {event.email && (
                        <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {event.email}
                        </span>
                      )}
                      {event.ip && event.ip !== 'unknown' && (
                        <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Globe className="h-3 w-3" />
                          {event.ip}
                        </span>
                      )}
                      <span
                        className="text-[11px] text-muted-foreground"
                        title={formatAuditDateTime(eventTime)}
                      >
                        {formatAuditDateTime(eventTime)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
