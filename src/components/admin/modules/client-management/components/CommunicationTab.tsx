/**
 * CommunicationTab - Admin Portal
 * Publish communications to clients from the admin/adviser dashboard
 * Located in: Manage Client Drawer → Communication Tab
 *
 * Decomposed into focused sub-components per §7 / §4.1:
 *   - ComposeForm — Rich text compose UI with attachments
 *   - HistoryDialog — Filterable, virtualized communication history
 *   - CommunicationDetailDialog — Full communication view
 *   - DeleteConfirmDialog — Destructive action confirmation
 */

import { useState, useCallback } from 'react';
import { Button } from '../../../../ui/button';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import { ErrorState, SegmentedList, SegmentedTrigger, useUrlState } from '../../../layout/page';
import { useClientSubCrumbs } from '../../../layout/page';

const COMMUNICATION_VIEWS = ['compose', 'history'] as const;
type CommunicationView = (typeof COMMUNICATION_VIEWS)[number];
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Client } from '../types';
// Cross-module dependency: client-management → communication (public API surface)
// Justified: CommunicationTab displays per-client communication history and compose UI.
// Types and API are the communication module's public contract per §4.1.
import { communicationApi } from '../../communication';
import { CommunicationLog, SendMessageResponse, AttachmentFile } from '../../communication';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../../../utils/api';
import { clientKeys } from '../hooks/queryKeys';

// Sub-components
import { ComposeForm, type ComposePayload } from './communication/ComposeForm';
import { HistoryDialog } from './communication/HistoryDialog';
import { CommunicationDetailDialog } from './communication/CommunicationDetailDialog';
import { DeleteConfirmDialog } from './communication/DeleteConfirmDialog';

interface CommunicationTabProps {
  client: Client;
}

export function CommunicationTab({ client }: CommunicationTabProps) {
  const queryClient = useQueryClient();

  // Dialog state
  const [viewingCommunication, setViewingCommunication] = useState<CommunicationLog | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    isOpen: boolean;
    id: string | null;
  }>({
    isOpen: false,
    id: null,
  });
  // Compose | History, in the address (?cview=).
  const [view, setView] = useUrlState<CommunicationView>('cview', 'compose', COMMUNICATION_VIEWS);
  useClientSubCrumbs([{ label: view === 'history' ? 'History' : 'Compose' }]);

  // Feedback state
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Key for remounting ComposeForm after successful send
  const [composeKey, setComposeKey] = useState(0);

  // ── Data Fetching ─────────────────────────────────────────────────────────

  const {
    data: communications = [],
    isLoading,
    error: logsError,
    refetch,
  } = useQuery({
    queryKey: clientKeys.communicationLogs(client.id),
    queryFn: () => communicationApi.getClientLogs(client.id),
    enabled: !!client.id,
  });

  // ── File Upload Helper ────────────────────────────────────────────────────

  const uploadToDocuments = async (
    file: File,
    index: number,
    subject: string,
    totalFiles: number,
  ): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);

    let titleToUse = file.name.replace(/\.[^/.]+$/, '');
    if (totalFiles > 1) {
      titleToUse = `${subject || 'Communication Attachment'} (${index + 1})`;
    } else if (subject) {
      titleToUse = `${subject} - ${file.name}`;
    }

    formData.append('title', titleToUse);
    formData.append('productCategory', 'General');
    formData.append('uploadedBy', 'admin');
    formData.append('isHidden', 'true');

    if (totalFiles > 1) {
      formData.append('packId', `comm_${Date.now()}`);
      formData.append('packTitle', subject || 'Communication Attachments');
    }

    const data = await api.post<{ document: { id: string } }>(
      `/documents/${client.id}/upload`,
      formData,
    );
    return data.document.id;
  };

  // ── Mutations ─────────────────────────────────────────────────────────────

  const refreshHistory = () => {
    // Invalidating also refetches an active history. A second refetch would
    // discard that response and start the same request all over again.
    void queryClient.invalidateQueries({ queryKey: clientKeys.communicationLogs(client.id) });
  };

  const sendMutation = useMutation({
    mutationFn: async (payload: ComposePayload) => {
      setError(null);
      setSuccess(null);

      const ccList: string[] = [];
      if (payload.ccAdmin) ccList.push('info@navigatewealth.co');
      if (payload.additionalCc) {
        const extras = payload.additionalCc
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean);
        ccList.push(...extras);
      }

      // Path 1: Encrypted Attachments (via Documents Module)
      if (payload.encryptAttachments && payload.attachments.length > 0) {
        const clientIdNumber =
          client.idNumber ||
          client.profile?.personalInformation?.idNumber ||
          (client as { personalInformation?: { idNumber?: string } }).personalInformation?.idNumber;

        if (!clientIdNumber) {
          throw new Error(
            'Client ID number is required for encryption. Please update client profile.',
          );
        }

        const docIds = await Promise.all(
          payload.attachments.map((file, i) =>
            uploadToDocuments(file, i, payload.subject, payload.attachments.length),
          ),
        );

        const encryptedResult = await api.post<{
          success: boolean;
          cc?: string[];
          ccWarning?: string;
        }>(`/documents/${client.id}/email`, {
          documentIds: docIds,
          email: client.email,
          idNumber: clientIdNumber,
          customMessage: payload.message,
          subject: payload.subject,
          isHtml: true,
          ccAdmin: payload.ccAdmin,
          cc: ccList,
          source: 'communication_tab',
        });

        return {
          success: true,
          messageId: 'encrypted-doc-send',
          status: 'completed',
          cc: encryptedResult?.cc,
          ccWarning: encryptedResult?.ccWarning,
        } as SendMessageResponse;
      }

      // Path 2: Standard Communication (Direct Message)
      // Each file goes up on its own: inside the message, a file over about
      // 1.5 MB made the request larger than the server accepts.
      const attachments: AttachmentFile[] = [];
      for (const file of payload.attachments) {
        attachments.push(await communicationApi.uploadFile(file));
      }

      return communicationApi.sendDirectMessage({
        clientId: client.id,
        subject: payload.subject,
        message: payload.message,
        category: payload.category,
        priority: payload.priority,
        sendEmail: payload.sendEmail,
        clientEmail: client.email,
        attachments,
        cc: ccList,
      });
    },
    onSuccess: (result: SendMessageResponse) => {
      // The server now reports what actually happened rather than always
      // answering "sent". A message the provider refused must not be announced
      // as a success — that is precisely how a CC'd send could look fine here
      // and never arrive.
      const failed = result.status === 'failed' || result.status === 'rejected';
      const partial = result.status === 'partial';

      const ccNote = result.ccWarning ? ` Not copied to: ${result.ccWarning}.` : '';
      const ccSent = result.cc && result.cc.length > 0 ? ` CC: ${result.cc.join(', ')}.` : '';

      if (failed) {
        const msg =
          `Communication could not be delivered${result.status === 'rejected' ? ' (rejected by the email provider)' : ''}` +
          `${result.failureReason ? `: ${result.failureReason}` : '.'}`;
        setError(msg);
        toast.error(msg);
      } else if (partial) {
        const msg = `Communication partially delivered — ${result.stats?.sent ?? 0} of ${result.stats?.total ?? 0} recipients.${ccNote}`;
        setSuccess(msg);
        toast.warning(msg);
        setTimeout(() => setSuccess(null), 8000);
      } else {
        const msg = `Communication sent successfully.${ccSent}${ccNote}`;
        setSuccess(msg);
        if (result.ccWarning) toast.warning(msg);
        else toast.success(msg);
        setTimeout(() => setSuccess(null), ccNote ? 8000 : 5000);
      }

      refreshHistory();

      // Remount ComposeForm to reset its internal state — but keep what the
      // admin typed when the send failed, so it can be corrected and retried.
      if (!failed) setComposeKey((prev) => prev + 1);
    },
    onError: (err: Error) => {
      const msg = `Failed to send: ${err.message}`;
      setError(msg);
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await communicationApi.deleteLog(id);
    },
    onSuccess: () => {
      toast.success('Communication deleted');
      refreshHistory();
      if (viewingCommunication) setViewingCommunication(null);
    },
    onError: (err: unknown) => {
      toast.error(`Failed to delete: ${err instanceof Error ? err.message : 'Unknown error'}`);
    },
  });

  // ── Callbacks ─────────────────────────────────────────────────────────────

  const handleSend = useCallback(
    (payload: ComposePayload) => {
      if (!payload.subject.trim()) {
        const msg = 'Please enter a subject';
        setError(msg);
        toast.error(msg);
        return;
      }
      const text = payload.message.replace(/<[^>]*>/g, '').trim();
      if (!text) {
        const msg = 'Please enter a message';
        setError(msg);
        toast.error(msg);
        return;
      }
      if (payload.encryptAttachments && payload.attachments.length > 0 && !payload.sendEmail) {
        const msg =
          'Zip & Encrypt sends the files by email. Tick Send Email, or untick Zip & Encrypt.';
        setError(msg);
        toast.error(msg);
        return;
      }
      sendMutation.mutate(payload);
    },
    [sendMutation],
  );

  const handleDeleteRequest = useCallback((id: string) => {
    setDeleteConfirmation({ isOpen: true, id });
  }, []);

  const handleConfirmDelete = useCallback(() => {
    if (deleteConfirmation.id) {
      deleteMutation.mutate(deleteConfirmation.id);
    }
    setDeleteConfirmation({ isOpen: false, id: null });
  }, [deleteConfirmation.id, deleteMutation]);

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <style>{`
        .ql-container {
          border-bottom-left-radius: 0.5rem;
          border-bottom-right-radius: 0.5rem;
          font-size: 14px;
          font-family: inherit;
        }
        .ql-toolbar {
          border-top-left-radius: 0.5rem;
          border-top-right-radius: 0.5rem;
          background-color: #fbfaf7;
        }
        .ql-editor {
          min-h: 150px;
        }
      `}</style>

      {/* Feedback */}
      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {success && (
        <Alert className="mb-4 bg-green-50 text-green-900 border-green-200">
          <CheckCircle2 className="h-4 w-4 text-green-600" />
          <AlertTitle className="text-green-800">Success</AlertTitle>
          <AlertDescription className="text-green-700">{success}</AlertDescription>
        </Alert>
      )}

      <Tabs value={view} onValueChange={(v) => setView(v as CommunicationView)} className="gap-4">
        <SegmentedList aria-label="Communication view">
          <SegmentedTrigger value="compose">Compose</SegmentedTrigger>
          <SegmentedTrigger value="history">
            {logsError || isLoading ? 'History' : `History · ${communications.length}`}
          </SegmentedTrigger>
        </SegmentedList>

        <TabsContent value="compose" className="mt-0">
          <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
            <ComposeForm
              key={composeKey}
              clientFirstName={client.firstName}
              clientLastName={client.lastName}
              clientId={client.id}
              clientEmail={client.email}
              clientIdNumber={
                client.idNumber ||
                client.profile?.personalInformation?.idNumber ||
                (client as { personalInformation?: { idNumber?: string } }).personalInformation
                  ?.idNumber
              }
              onSend={handleSend}
              isSending={sendMutation.isPending}
              onViewHistory={() => setView('history')}
            />
            <aside
              aria-label="Recent messages"
              className="h-fit rounded-xl border border-nw-line bg-white"
            >
              <div className="flex items-center justify-between border-b border-nw-line-2 px-4 py-3">
                <h3 className="text-sm font-semibold text-nw-ink">Recent</h3>
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  onClick={() => setView('history')}
                >
                  Open history
                </Button>
              </div>
              {isLoading ? (
                <p className="px-4 py-4 text-sm text-nw-text-3">Loading…</p>
              ) : logsError ? (
                <div className="px-4 py-4 text-sm text-red-700">
                  Couldn&apos;t load messages.{' '}
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => void refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : communications.length === 0 ? (
                <p className="px-4 py-4 text-sm text-nw-text-3">Nothing sent yet.</p>
              ) : (
                <ul className="divide-y divide-nw-line-2">
                  {communications.slice(0, 5).map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setViewingCommunication(c)}
                        className="w-full px-4 py-2.5 text-left hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                      >
                        <span className="block truncate text-sm font-medium text-nw-ink">
                          {c.subject || '(no subject)'}
                        </span>
                        <span className="text-xs text-nw-text-3">
                          {new Date(c.created_at).toLocaleDateString('en-ZA', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-0">
          {logsError && !isLoading ? (
            <ErrorState
              title="Couldn't load the communication history"
              description="Messages sent to this client could not be loaded."
              onRetry={() => void refetch()}
              details={logsError instanceof Error ? logsError.message : String(logsError)}
            />
          ) : (
            <HistoryDialog
              inline
              open
              onOpenChange={() => setView('compose')}
              communications={communications}
              isLoading={isLoading}
              onViewDetail={setViewingCommunication}
              onDelete={handleDeleteRequest}
            />
          )}
        </TabsContent>
      </Tabs>

      {/* Detail */}
      <CommunicationDetailDialog
        communication={viewingCommunication}
        onClose={() => setViewingCommunication(null)}
        onDelete={handleDeleteRequest}
      />

      {/* Delete Confirm */}
      <DeleteConfirmDialog
        open={deleteConfirmation.isOpen}
        onOpenChange={(open) => !open && setDeleteConfirmation({ isOpen: false, id: null })}
        onConfirm={handleConfirmDelete}
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
