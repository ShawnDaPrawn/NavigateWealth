/**
 * The Activity tab of an envelope: what happened to the document, newest first.
 * A trail that did not load is said to be missing, never to be empty.
 */
import { useEffect, useState, type ReactNode } from 'react';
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
} from 'lucide-react';
import { Button } from '../../../../ui/button';
import { cn } from '../../../../ui/utils';
import { describeAction } from '../../../../../shared/esign/eventWords';
import { esignApi } from '../api';
import type { EsignAuditEvent, EsignEnvelope } from '../types';
import { DsButton, Notice } from '../../../layout/page';

interface AuditDisplayInfo {
  icon: ReactNode;
  label: string;
  description: string;
  color: string;
  bgColor: string;
}

function getAuditDisplayInfo(action: string, metadata?: Record<string, unknown>): AuditDisplayInfo {
  switch (action) {
    case 'envelope_created':
      return {
        icon: <FileText className="h-4 w-4" />,
        label: 'Envelope Created',
        description: `Envelope "${metadata?.title || ''}" was created`,
        color: 'text-blue-600',
        bgColor: 'bg-blue-50 border-blue-200',
      };
    case 'document_uploaded':
      return {
        icon: <ArrowDownToLine className="h-4 w-4" />,
        label: 'Document Uploaded',
        description:
          Number(metadata?.fileCount) > 1
            ? `${metadata?.fileCount} documents merged and uploaded`
            : `Document "${metadata?.filename || ''}" uploaded (${metadata?.pageCount || '?'} pages)`,
        color: 'text-blue-600',
        bgColor: 'bg-blue-50 border-blue-200',
      };
    case 'fields_updated':
      return {
        icon: <PenTool className="h-4 w-4" />,
        label: 'Form Fields Updated',
        description: `${metadata?.fieldCount || 0} field(s) configured on document`,
        color: 'text-indigo-600',
        bgColor: 'bg-indigo-50 border-indigo-200',
      };
    case 'status_changed':
      return {
        icon: <RefreshCw className="h-4 w-4" />,
        label: 'Status Changed',
        description: `Status changed from "${metadata?.from}" to "${metadata?.to}"`,
        color: 'text-gray-600',
        bgColor: 'bg-gray-50 border-gray-200',
      };
    case 'invite_sent':
      return {
        icon: <MailCheck className="h-4 w-4" />,
        label: 'Invitation Sent',
        description: `Signing invitation sent to ${metadata?.signerName || 'recipient'}`,
        color: 'text-purple-600',
        bgColor: 'bg-purple-50 border-purple-200',
      };
    // Rendered in red rather than falling through to the neutral default.
    // This is the event that explains a stalled envelope: the recipient was
    // never told, so nobody is waiting on a signature they know about. It has
    // to be findable at a glance in the timeline.
    case 'invite_send_failed':
      return {
        icon: <AlertTriangle className="h-4 w-4" />,
        label: 'Invitation Not Delivered',
        description: `Signing invitation to ${metadata?.signerName || 'recipient'} could not be sent`,
        color: 'text-red-700',
        bgColor: 'bg-red-50 border-red-200',
      };
    case 'otp_sent':
      return {
        icon: <ShieldCheck className="h-4 w-4" />,
        label: 'OTP Sent',
        description: (metadata?.note as string) || 'Verification code sent to signer',
        color: 'text-amber-600',
        bgColor: 'bg-amber-50 border-amber-200',
      };
    case 'otp_resent':
      return {
        icon: <ShieldCheck className="h-4 w-4" />,
        label: 'OTP Resent',
        description: 'Verification code resent to signer',
        color: 'text-amber-600',
        bgColor: 'bg-amber-50 border-amber-200',
      };
    case 'otp_verified':
      return {
        icon: <Fingerprint className="h-4 w-4" />,
        label: 'Identity Verified',
        description: 'Signer identity verified via OTP',
        color: 'text-green-600',
        bgColor: 'bg-green-50 border-green-200',
      };
    case 'signer_status_changed':
      return {
        icon: <UserCheck className="h-4 w-4" />,
        label: 'Signer Status Updated',
        description: `Signer status changed from "${metadata?.from}" to "${metadata?.to}"`,
        color: 'text-gray-600',
        bgColor: 'bg-gray-50 border-gray-200',
      };
    case 'viewed':
      return {
        icon: <Eye className="h-4 w-4" />,
        label: 'Document Opened',
        description: 'Signer opened the document for the first time',
        color: 'text-cyan-600',
        bgColor: 'bg-cyan-50 border-cyan-200',
      };
    case 'signed':
      return {
        icon: <FileSignature className="h-4 w-4" />,
        label: 'Document Signed',
        description: `${metadata?.signerName || 'Signer'} signed the document`,
        color: 'text-green-600',
        bgColor: 'bg-green-50 border-green-200',
      };
    case 'declined':
      return {
        icon: <XCircle className="h-4 w-4" />,
        label: 'Signing Declined',
        description: metadata?.reason
          ? `Signer declined: "${metadata.reason}"`
          : 'Signer declined to sign',
        color: 'text-red-600',
        bgColor: 'bg-red-50 border-red-200',
      };
    case 'envelope_completed':
      return {
        icon: <CheckCircle2 className="h-4 w-4" />,
        label: 'Envelope Completed',
        description: 'All signers have completed signing',
        color: 'text-green-700',
        bgColor: 'bg-green-50 border-green-200',
      };
    case 'completion_failed':
      return {
        icon: <AlertTriangle className="h-4 w-4" />,
        label: 'Completion Failed',
        description: (metadata?.error as string) || 'Envelope completion workflow failed',
        color: 'text-red-600',
        bgColor: 'bg-red-50 border-red-200',
      };
    case 'email_failed':
      return {
        icon: <AlertTriangle className="h-4 w-4" />,
        label: 'Email Failed',
        description: Array.isArray(metadata?.recipients)
          ? `The signed copy could not be emailed to ${metadata.recipients.join(', ')}. Please send it to them.`
          : 'Failed to send notification email',
        color: 'text-amber-600',
        bgColor: 'bg-amber-50 border-amber-200',
      };
    case 'reminder_sent':
      return {
        icon: <Bell className="h-4 w-4" />,
        label: 'Reminder Sent',
        description: `Reminder sent to ${metadata?.signerName || 'recipient'}`,
        color: 'text-amber-600',
        bgColor: 'bg-amber-50 border-amber-200',
      };
    case 'envelope_expired_auto':
      return {
        icon: <AlertTriangle className="h-4 w-4" />,
        label: 'Envelope Expired',
        description: `${metadata?.signedCount ?? 0} of ${metadata?.totalSigners ?? '?'} had signed`,
        color: 'text-amber-700',
        bgColor: 'bg-amber-50 border-amber-200',
      };
    case 'recalled':
      return {
        icon: <Ban className="h-4 w-4" />,
        label: 'Envelope Recalled',
        description: (metadata?.reason as string) || 'The links of its signers no longer open',
        color: 'text-red-600',
        bgColor: 'bg-red-50 border-red-200',
      };
    case 'voided':
    case 'envelope_voided':
    case 'envelope_voided_bulk':
      return {
        icon: <Ban className="h-4 w-4" />,
        label: 'Envelope Voided',
        description: (metadata?.reason as string) || 'Envelope was voided by admin',
        color: 'text-red-600',
        bgColor: 'bg-red-50 border-red-200',
      };
    case 'field_deleted':
      return {
        icon: <Trash2 className="h-4 w-4" />,
        label: 'Field Deleted',
        description: 'A form field was removed',
        color: 'text-gray-500',
        bgColor: 'bg-gray-50 border-gray-200',
      };
    default:
      return {
        icon: <History className="h-4 w-4" />,
        label: describeAction(action),
        description: eventDetail(metadata),
        color: 'text-gray-600',
        bgColor: 'bg-gray-50 border-gray-200',
      };
  }
}

/** What an event without a sentence of its own is about: its reason, person or file. */
function eventDetail(metadata: Record<string, unknown> = {}): string {
  const { reason, signerName, filename } = metadata;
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
              const display = getAuditDisplayInfo(event.action || '', event.metadata);
              const eventTime = event.at;
              const isFirst = index === 0;

              return (
                <div key={event.id || index} className="relative flex gap-3 pb-5 last:pb-0">
                  {/* Timeline dot */}
                  <div
                    className={cn(
                      'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-background',
                      isFirst ? display.bgColor : 'border-muted bg-muted/30',
                    )}
                  >
                    <span
                      className={cn(
                        'flex items-center justify-center',
                        isFirst ? display.color : 'text-muted-foreground',
                      )}
                    >
                      {display.icon}
                    </span>
                  </div>

                  {/* Event content */}
                  <div className="flex-1 min-w-0 pt-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground leading-tight">
                          {display.label}
                        </p>
                        {display.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                            {display.description}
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
