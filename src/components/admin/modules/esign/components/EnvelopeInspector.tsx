/**
 * Envelope Inspector - Professional E-Signature Sidebar
 * DocuSign-style audit trail, recipient routing, and document info
 */

import { useState, useEffect } from 'react';

import { Download, Ban, MoreHorizontal, Copy, Trash2, Loader2, FileDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';

import { StatusBadge } from './StatusBadge';
import type { EsignEnvelope } from '../types';
import { expiryMatters, signerStanding } from '../utils/standing';
import { formatDayTime } from '../../../../../shared/formatting/format';

import { esignApi } from '../api';
import { toast } from 'sonner';
import { copyAndSay } from '@/components/shared/copyAndSay';
import { BackLink } from '../../../layout/page/FilterControls';
import { DsButton, DsSegmented, PageHeader } from '../../../layout/page';
import { VoidEnvelopeDialog } from './VoidEnvelopeDialog';
import { DiscardEnvelopeDialog } from './DiscardEnvelopeDialog';
import { ReminderConfigPanel } from './ReminderSettingsPanel';
import { EnvelopeActivity } from './EnvelopeActivity';

// ============================================================================
// COMPONENT
// ============================================================================

interface EnvelopeInspectorProps {
  envelope: EsignEnvelope | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Sends the reminder and reports the outcome itself (it knows whether the
   * request worked; the inspector used to announce success before it ended).
   * To everybody who can sign now, or to the one signer.
   */
  onSendReminder?: (envelopeId: string, signerId?: string) => Promise<unknown> | void;
  onVoidEnvelope?: (envelopeId: string, reason: string) => void;
  onDeleteEnvelope?: (envelopeId: string) => void;
  onDownloadDocument?: (envelopeId: string) => void;
  onResumePrepare?: (envelope: EsignEnvelope) => void;
  resumingEnvelopeId?: string | null;
}

export function EnvelopeInspector({
  envelope,
  open,
  onOpenChange,
  onSendReminder,
  onVoidEnvelope,
  onDeleteEnvelope,
  onDownloadDocument,
  onResumePrepare,
  resumingEnvelopeId,
}: EnvelopeInspectorProps) {
  const [activeTab, setActiveTab] = useState<'routing' | 'details' | 'audit'>('details');
  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [fullEnvelope, setFullEnvelope] = useState<EsignEnvelope | null>(null);
  const [reminding, setReminding] = useState(false);

  // Fetch full envelope details (with signers/fields) when inspector opens
  useEffect(() => {
    if (!open || !envelope?.id) return;
    // The buttons act on this copy, so a slow answer for the document opened
    // before must not stand in for this one.
    let current = true;
    setFullEnvelope(envelope);
    // Fetch fresh envelope details to get signers
    esignApi
      .getEnvelope(envelope.id)
      .then((data) => {
        if (current && data) setFullEnvelope(data);
      })
      .catch(() => {
        // Fallback to what we have
      });
    return () => {
      current = false;
    };
  }, [open, envelope?.id, envelope]);

  if (!envelope) return null;

  const handleCopyId = () => void copyAndSay(envelope.id, 'Envelope ID copied to clipboard');

  const remind = async (signerId?: string) => {
    if (!onSendReminder || reminding) return;
    setReminding(true);
    try {
      await onSendReminder(envelope.id, signerId);
    } finally {
      setReminding(false);
    }
  };

  // Use full envelope data if available for signers
  const envelopeData = fullEnvelope || envelope;
  const sortedSigners = [...(envelopeData.signers || [])].sort(
    (a, b) => (a.order || 0) - (b.order || 0),
  );
  // Decide from the envelope as just fetched, not the list's copy: after a
  // void or send the list is refreshed in the background, and acting on its
  // stale status offered actions that then failed.
  const status = envelopeData.status;
  const isActive = ['sent', 'viewed', 'partially_signed'].includes(status);
  const isCompleted = status === 'completed';
  const isDraft = status === 'draft';

  return (
    <div className="contents">
      {open && (
        <div className="ds-page">
          <BackLink
            label="Envelopes"
            ariaLabel="Back to envelopes"
            onClick={() => onOpenChange(false)}
          />
          <PageHeader
            title={envelope.title}
            description={
              <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span>Envelope</span>
                {envelope.created_at && <span>· Created {formatDayTime(envelope.created_at)}</span>}
                {envelope.expires_at && expiryMatters(status) && (
                  <span>
                    · {status === 'expired' ? 'expired' : 'expires'}{' '}
                    {formatDayTime(envelope.expires_at)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="ds-meta inline-flex items-center gap-1 font-mono hover:text-nw-ink"
                  title="Copy envelope ID"
                >
                  · {envelope.id.slice(0, 8)}
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span className="sr-only">Copy envelope ID</span>
                </button>
              </span>
            }
            actions={
              <>
                {isCompleted && (
                  <DsButton onClick={() => onDownloadDocument?.(envelope.id)}>Download</DsButton>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <DsButton variant="ghost" aria-label="More envelope actions">
                      <MoreHorizontal aria-hidden="true" />
                    </DsButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {isDraft && onDeleteEnvelope && (
                      <DropdownMenuItem
                        onClick={() => setDiscardDialogOpen(true)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="mr-2 h-4 w-4" /> Discard draft
                      </DropdownMenuItem>
                    )}
                    {isActive && (
                      <div className="contents">
                        {onDeleteEnvelope && !envelope.signedCount && (
                          <DropdownMenuItem
                            onClick={() => setDiscardDialogOpen(true)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="mr-2 h-4 w-4" /> Discard envelope
                          </DropdownMenuItem>
                        )}
                        {onVoidEnvelope && (
                          <div className="contents">
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setVoidDialogOpen(true)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Ban className="mr-2 h-4 w-4" /> Void
                            </DropdownMenuItem>
                          </div>
                        )}
                      </div>
                    )}
                    {isCompleted && (
                      <div className="contents">
                        <DropdownMenuItem onClick={() => onDownloadDocument?.(envelope.id)}>
                          <Download className="mr-2 h-4 w-4" /> Download signed PDF
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={async () => {
                            try {
                              await esignApi.downloadEvidencePack(envelope.id, envelope.title);
                            } catch (err) {
                              const message =
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to export evidence pack';
                              toast.error(message);
                            }
                          }}
                        >
                          <FileDown className="mr-2 h-4 w-4" /> Download evidence pack (.zip)
                        </DropdownMenuItem>
                      </div>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                {isActive && onSendReminder && (
                  <DsButton variant="primary" onClick={() => void remind()} disabled={reminding}>
                    {reminding ? 'Sending' : 'Send reminder'}
                  </DsButton>
                )}
                {isDraft && onResumePrepare && (
                  <DsButton
                    variant="primary"
                    onClick={() => onResumePrepare(envelope)}
                    disabled={resumingEnvelopeId === envelope.id}
                  >
                    {resumingEnvelopeId === envelope.id ? (
                      <>
                        <Loader2 className="animate-spin" aria-hidden="true" /> Loading
                      </>
                    ) : (
                      'Continue editing'
                    )}
                  </DsButton>
                )}
              </>
            }
          />
          <div className="ds-card max-w-[880px]">
            <div className="ds-card-b flex flex-col gap-4">
              <DsSegmented
                label="Envelope details"
                value={activeTab}
                onChange={setActiveTab}
                options={[
                  { value: 'details', label: 'Overview' },
                  { value: 'routing', label: `Signers · ${sortedSigners.length}` },
                  { value: 'audit', label: 'Activity' },
                ]}
              />
              <div className="space-y-6">
                {/* ============ RECIPIENTS TAB ============ */}
                {activeTab === 'routing' && (
                  <div className="space-y-3">
                    <p className="ds-meta">
                      {(envelopeData.signing_mode || 'sequential') === 'sequential'
                        ? 'Signers sign in order.'
                        : 'Signers can sign at the same time.'}
                    </p>
                    {sortedSigners.length === 0 ? (
                      <p className="ds-meta py-6 text-center">No signers added yet.</p>
                    ) : (
                      /* ES-Details: one timeline row per signer, pill on the right. */
                      <div className="ds-tl">
                        {sortedSigners.map((signer) => {
                          const isSigned = signer.status === 'signed';
                          const isCurrent = ['sent', 'viewed', 'otp_verified'].includes(
                            signer.status,
                          );
                          const isDeclined =
                            signer.status === 'declined' || signer.status === 'rejected';
                          const line = isSigned
                            ? signer.signed_at
                              ? `Signed ${formatDayTime(signer.signed_at)}`
                              : 'Signed'
                            : isDeclined
                              ? `Declined${signer.decline_reason ? `: “${signer.decline_reason}”` : ''}`
                              : signer.kind === 'cc'
                                ? 'Does not sign'
                                : isDraft
                                  ? 'Not sent yet'
                                  : !isActive
                                    ? 'Nothing is asked of them any more'
                                    : isCurrent
                                      ? 'Waiting for their signature'
                                      : 'Not their turn yet';
                          return (
                            <div key={signer.id} className="ds-tl-i">
                              <span
                                className="dot"
                                style={
                                  isSigned
                                    ? undefined
                                    : isDeclined
                                      ? { background: '#b91c1c', boxShadow: '0 0 0 4px #fef2f2' }
                                      : { background: '#d3ccbf', boxShadow: '0 0 0 4px #f6f4ef' }
                                }
                                aria-hidden="true"
                              />
                              <div className="min-w-0 flex-1">
                                <b className="font-medium">
                                  {signer.name}
                                  {signer.role ? (
                                    <span className="ds-meta"> · {signer.role}</span>
                                  ) : null}
                                  {signer.requires_otp ? (
                                    <span className="ds-meta"> · OTP</span>
                                  ) : null}
                                </b>
                                <span className="ds-meta block truncate">
                                  {signer.email} · {line}
                                </span>
                              </div>
                              {isActive && isCurrent && onSendReminder && (
                                <DsButton
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => void remind(signer.id)}
                                  disabled={reminding}
                                  aria-label={`Remind ${signer.name}`}
                                >
                                  Remind
                                </DsButton>
                              )}
                              <StatusBadge status={signerStanding(status, signer)} type="signer" />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ============ DETAILS TAB ============ */}
                {activeTab === 'details' && (
                  <div className="space-y-5">
                    {/* ES-DetailsOverview: the facts as a description list. */}
                    <div className="ds-dl">
                      <div>
                        <span>Status</span>
                        <StatusBadge status={status} type="envelope" />
                      </div>
                      <div>
                        <span>Created</span>
                        {formatDayTime(envelope.created_at)}
                      </div>
                      {expiryMatters(status) && (
                        <div>
                          <span>{status === 'expired' ? 'Expired' : 'Expires'}</span>
                          {envelope.expires_at ? formatDayTime(envelope.expires_at) : 'Never'}
                        </div>
                      )}
                      <div>
                        <span>Envelope ID</span>
                        <span className="font-mono text-[12.5px] text-nw-text-2">
                          {envelope.id.slice(0, 8)}…{envelope.id.slice(-4)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span>Documents</span>
                        <span className="block truncate">
                          {envelopeData.document?.original_filename || envelope.title}
                          {envelopeData.document?.page_count
                            ? ` · ${envelopeData.document.page_count} pages`
                            : ''}
                        </span>
                      </div>
                      <div>
                        <span>Signing order</span>
                        {(envelopeData.signing_mode || 'sequential') === 'sequential'
                          ? 'In order'
                          : 'All at once'}
                      </div>
                      <div>
                        <span>Last updated</span>
                        {formatDayTime(envelope.updated_at)}
                      </div>
                      <div>
                        <span>Completed</span>
                        {envelope.completed_at
                          ? formatDayTime(envelope.completed_at)
                          : isCompleted
                            ? 'Yes'
                            : '—'}
                      </div>
                    </div>

                    {envelope.message && (
                      <div>
                        <b className="font-semibold">Message to signers</b>
                        <p className="ds-meta mt-0.5">{envelope.message}</p>
                      </div>
                    )}

                    {/* Per-Envelope Reminder Settings */}
                    {(isActive || isDraft) && (
                      <ReminderConfigPanel envelope={envelopeData} frame="divider" />
                    )}
                  </div>
                )}

                {/* ============ ACTIVITY / AUDIT TAB ============ */}
                {activeTab === 'audit' && <EnvelopeActivity envelope={envelope} />}
              </div>
            </div>
          </div>
        </div>
      )}

      <VoidEnvelopeDialog
        open={voidDialogOpen}
        onOpenChange={setVoidDialogOpen}
        onConfirm={async (reason) => {
          if (onVoidEnvelope) {
            // Throws when the void failed; the dialog then stays open.
            await onVoidEnvelope(envelope.id, reason);
            setVoidDialogOpen(false);
            onOpenChange(false);
          }
        }}
        title={envelope.title}
      />

      <DiscardEnvelopeDialog
        open={discardDialogOpen}
        onOpenChange={setDiscardDialogOpen}
        envelopeStatus={status}
        onConfirm={async () => {
          if (onDeleteEnvelope) {
            onDeleteEnvelope(envelope.id);
            setDiscardDialogOpen(false);
            onOpenChange(false);
          }
        }}
        title={envelope.title}
      />
    </div>
  );
}
