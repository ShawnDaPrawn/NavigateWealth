/**
 * EnvelopeDetailsDialog
 *
 * Full-screen-style dialog for viewing envelope details.
 *
 * The Activity tab is the inspector's own list (EnvelopeActivity), which reads
 * the whole log: `envelope.audit_events` holds only the last few events.
 */

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../../../ui/dialog';
import { Button } from '../../../../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../ui/tabs';
import { Card, CardContent } from '../../../../ui/card';
import { Badge } from '../../../../ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/tooltip';
import {
  Download,
  Send,
  Ban,
  Calendar,
  Users,
  FileText,
  Mail,
  CheckCircle2,
  Clock,
  Shield,
  ExternalLink,
  Copy,
  Check,
  Award,
} from 'lucide-react';
import { copyAndSay } from '@/components/shared/copyAndSay';
import { StatusBadge } from './StatusBadge';
import { SigningProgressTimeline } from './SigningProgressTimeline';
import { ReminderConfigPanel, SigningModeSelector } from './ReminderSettingsPanel';
import type { EsignEnvelope } from '../types';
import { expiryMatters, signerStanding, whoSigns } from '../utils/standing';
import { openEnvelopeCertificate, openEnvelopeDocument } from '../utils/openEnvelopeFile';
import { format, differenceInDays } from 'date-fns';
import { EnvelopeActivity } from './EnvelopeActivity';
import { VoidEnvelopeDialog } from './VoidEnvelopeDialog';
import { EnvelopeFileButton } from './EnvelopeFileButton';

// ==================== HELPERS ====================

const formatDate = (dateString?: string | null): string => {
  if (!dateString) return '—';
  try {
    return format(new Date(dateString), 'dd MMM yyyy');
  } catch {
    return '—';
  }
};

const formatDateTime = (dateString?: string | null): string => {
  if (!dateString) return '—';
  try {
    return format(new Date(dateString), 'dd MMM yyyy, HH:mm');
  } catch {
    return '—';
  }
};

const getDaysUntilExpiry = (dateString?: string | null): number | null => {
  if (!dateString) return null;
  try {
    return differenceInDays(new Date(dateString), new Date());
  } catch {
    return null;
  }
};

// ==================== PROPS ====================

interface EnvelopeDetailsDialogProps {
  envelope: EsignEnvelope | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The client portal: no reminders, void or signing controls, and nothing the
   * server gives to the practice only (the certificate, the original document
   * and the activity log).
   */
  readOnly?: boolean;
  onSendReminder?: (envelopeId: string) => Promise<unknown> | void;
  onVoidEnvelope?: (envelopeId: string, reason: string) => void;
  /** Left out where the viewer has no signed copy to download. */
  onDownloadDocument?: (envelopeId: string) => void;
  /** Something about the document was changed in here. */
  onChanged?: () => void;
}

// ==================== MAIN COMPONENT ====================

export function EnvelopeDetailsDialog({
  envelope,
  open,
  onOpenChange,
  readOnly = false,
  onSendReminder,
  onVoidEnvelope,
  onDownloadDocument,
  onChanged,
}: EnvelopeDetailsDialogProps) {
  const [activeTab, setActiveTab] = useState('overview');
  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [reminding, setReminding] = useState(false);

  // Another document, or opened anew: start at the front.
  useEffect(() => {
    if (!open) return;
    setActiveTab('overview');
    setCopiedId(false);
  }, [open, envelope?.id]);

  if (!envelope) return null;

  const daysUntilExpiry = getDaysUntilExpiry(envelope.expires_at);
  const isExpiringSoon = daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= 3;
  const isExpired = daysUntilExpiry !== null && daysUntilExpiry < 0;
  const isPending = ['sent', 'viewed', 'partially_signed'].includes(envelope.status);
  const isCompleted = envelope.status === 'completed';

  // ---------- Handlers ----------

  const handleSendReminder = async () => {
    if (!onSendReminder || reminding) return;
    setReminding(true);
    try {
      await onSendReminder(envelope.id);
    } finally {
      setReminding(false);
    }
  };

  const handleVoidClick = () => {
    setVoidDialogOpen(true);
  };

  const handleVoidConfirm = async (reason: string) => {
    if (onVoidEnvelope) {
      onVoidEnvelope(envelope.id, reason);
      setVoidDialogOpen(false);
      onOpenChange(false);
    }
  };

  const handleDownload = () => {
    if (onDownloadDocument) {
      onDownloadDocument(envelope.id);
    }
  };

  const handleCopyId = async () => {
    if (!(await copyAndSay(envelope.id))) return;
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div className="contents">
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[900px] max-h-[90vh] overflow-y-auto p-0">
          {/* ==================== HEADER ==================== */}
          <div className="px-6 pt-6 pb-4 border-b bg-gray-50/50">
            <DialogHeader className="space-y-0">
              <div className="flex items-start justify-between gap-4 pr-6">
                <div className="flex-1 min-w-0">
                  <DialogTitle className="text-xl font-semibold leading-tight truncate">
                    {envelope.title}
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 flex items-center gap-2 text-sm">
                    <span>Created {formatDate(envelope.created_at)}</span>
                    <span className="text-muted-foreground/40">•</span>
                    <button
                      onClick={handleCopyId}
                      className="inline-flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
                      title="Copy envelope ID"
                      aria-label={`Copy envelope ID ${envelope.id.slice(0, 8)}`}
                    >
                      {envelope.id.slice(0, 8)}
                      {copiedId ? (
                        <Check className="h-3 w-3 text-green-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </DialogDescription>
                </div>
                <StatusBadge status={envelope.status} type="envelope" showIcon={true} />
              </div>
            </DialogHeader>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 mt-4 flex-wrap">
              {isCompleted && onDownloadDocument && (
                <Button onClick={handleDownload} variant="outline" size="sm" className="h-8">
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download PDF
                </Button>
              )}
              {isCompleted && !readOnly && (
                <EnvelopeFileButton
                  label="Certificate"
                  icon={Award}
                  open={() => openEnvelopeCertificate(envelope.id)}
                />
              )}
              {!readOnly && (
                <EnvelopeFileButton
                  label="Preview Document"
                  icon={ExternalLink}
                  open={() => openEnvelopeDocument(envelope.id)}
                />
              )}
              {isPending && !readOnly && (
                <div className="contents">
                  <Button
                    onClick={handleSendReminder}
                    disabled={reminding}
                    variant="outline"
                    size="sm"
                    className="h-8"
                  >
                    <Send className="h-3.5 w-3.5 mr-1.5" />
                    {reminding ? 'Sending' : 'Send Reminder'}
                  </Button>
                  <Button
                    onClick={handleVoidClick}
                    variant="outline"
                    size="sm"
                    className="h-8 text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5"
                  >
                    <Ban className="h-3.5 w-3.5 mr-1.5" />
                    Void
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* ==================== TABS ==================== */}
          <div className="px-6 pb-6 pt-4">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="w-full">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="signers">Signers ({envelope.signers?.length || 0})</TabsTrigger>
                {!readOnly && <TabsTrigger value="activity">Activity</TabsTrigger>}
              </TabsList>

              {/* ==================== OVERVIEW TAB ==================== */}
              <TabsContent value="overview" className="space-y-4 mt-4">
                {/* Compact detail grid */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border p-4">
                  <DetailItem
                    icon={Calendar}
                    label="Created"
                    value={formatDateTime(envelope.created_at)}
                  />
                  {expiryMatters(envelope.status) && (
                    <DetailItem
                      icon={Calendar}
                      label="Expires"
                      value={
                        envelope.expires_at ? formatDateTime(envelope.expires_at) : 'No expiry set'
                      }
                      valueClassName={
                        isExpired
                          ? 'text-red-600 font-medium'
                          : isExpiringSoon
                            ? 'text-amber-600 font-medium'
                            : undefined
                      }
                      suffix={
                        daysUntilExpiry !== null && daysUntilExpiry > 0
                          ? `(${daysUntilExpiry} days)`
                          : daysUntilExpiry !== null && daysUntilExpiry < 0
                            ? '(Expired)'
                            : undefined
                      }
                    />
                  )}
                  <DetailItem
                    icon={Users}
                    label="Total Signers"
                    value={String(whoSigns(envelope.signers ?? []).length)}
                  />
                  <DetailItem
                    icon={FileText}
                    label="Document"
                    value={envelope.document?.original_filename || envelope.title}
                  />
                  {envelope.signing_mode && (
                    <DetailItem
                      icon={Clock}
                      label="Signing Mode"
                      value={envelope.signing_mode === 'sequential' ? 'Sequential' : 'Parallel'}
                    />
                  )}
                  {envelope.completed_at && (
                    <DetailItem
                      icon={CheckCircle2}
                      label="Completed"
                      value={formatDateTime(envelope.completed_at)}
                    />
                  )}
                </div>

                {/* Signing Progress */}
                <Card>
                  <CardContent className="pt-5 pb-5 space-y-3">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      Signing Progress
                    </h3>
                    <SigningProgressTimeline envelope={envelope} />
                  </CardContent>
                </Card>

                {/* Message */}
                {envelope.message && (
                  <div className="rounded-lg border p-4">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                      Message to Signers
                    </h3>
                    <p className="text-sm leading-relaxed">{envelope.message}</p>
                  </div>
                )}

                {/* Signing Mode & Reminders (for active envelopes) */}
                {isPending && !readOnly && (
                  <div className="grid grid-cols-2 gap-4">
                    <SigningModeSelector
                      envelopeId={envelope.id}
                      currentMode={envelope.signing_mode || 'sequential'}
                      envelopeStatus={envelope.status}
                      onModeChange={onChanged}
                    />
                    <ReminderConfigPanel envelope={envelope} frame="card" />
                  </div>
                )}
              </TabsContent>

              {/* ==================== SIGNERS TAB ==================== */}
              <TabsContent value="signers" className="space-y-3 mt-4">
                {envelope.signers && envelope.signers.length > 0 ? (
                  envelope.signers.map((signer) => (
                    <div
                      key={signer.id}
                      className="flex items-center justify-between gap-4 rounded-lg border p-4"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="flex-shrink-0 h-9 w-9 rounded-full bg-purple-100 flex items-center justify-center">
                          <span className="text-sm font-semibold text-purple-700">
                            {(signer.name || '?').charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm truncate">{signer.name}</span>
                            {signer.role && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                                {signer.role}
                              </Badge>
                            )}
                            {envelope.signing_mode === 'sequential' && (
                              <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                                #{signer.order || 1}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                            {signer.email && (
                              <span className="flex items-center gap-1 truncate">
                                <Mail className="h-3 w-3 shrink-0" />
                                {signer.email}
                              </span>
                            )}
                            {signer.requires_otp && (
                              <span className="flex items-center gap-1 text-amber-600 shrink-0">
                                <Shield className="h-3 w-3" />
                                OTP
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {signer.signed_at && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-[11px] text-muted-foreground">
                                {formatDate(signer.signed_at)}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              Signed {formatDateTime(signer.signed_at)}
                            </TooltipContent>
                          </Tooltip>
                        )}
                        <StatusBadge
                          status={signerStanding(envelope.status, signer)}
                          type="signer"
                          showIcon={true}
                          size="sm"
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-12">
                    <Users className="h-10 w-10 text-muted-foreground/20 mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">No signers configured</p>
                  </div>
                )}
              </TabsContent>

              {/* ==================== ACTIVITY TAB ==================== */}
              <TabsContent value="activity" className="mt-4">
                <EnvelopeActivity envelope={envelope} />
              </TabsContent>
            </Tabs>
          </div>
        </DialogContent>
      </Dialog>

      {!readOnly && (
        <VoidEnvelopeDialog
          open={voidDialogOpen}
          onOpenChange={setVoidDialogOpen}
          onConfirm={handleVoidConfirm}
          title={envelope.title}
        />
      )}
    </div>
  );
}

// ==================== DETAIL ITEM ====================

interface DetailItemProps {
  icon: React.ElementType;
  label: string;
  value: string;
  valueClassName?: string;
  suffix?: string;
}

function DetailItem({ icon: Icon, label, value, valueClassName, suffix }: DetailItemProps) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-sm font-medium truncate ${valueClassName || ''}`}>
          {value}
          {suffix && (
            <span className="text-xs text-muted-foreground font-normal ml-1.5">{suffix}</span>
          )}
        </p>
      </div>
    </div>
  );
}
