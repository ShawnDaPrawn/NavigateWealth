import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Button } from '../../../../../ui/button';
import { Badge } from '../../../../../ui/badge';
import { Textarea } from '../../../../../ui/textarea';
import { useKeyboardBack } from '../../../../../ui/useKeyboardBack';
import { MessageRenderer } from '../../../../../shared/MessageRenderer';
import { ErrorState } from '../../../../layout/page';
import type { RoADraft, RoADraftUpdate, RoAModule } from '../DraftRoAInterface';
import {
  getFallbackRuntimeModule,
  isConversationModule,
  isModuleComplete,
} from '../../roaModuleRuntime';
import { useRoAModuleChat } from '../../hooks/useRoAModuleChat';
import { RoAStepModuleDetails } from './RoAStepModuleDetails';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle,
  FileText,
  Send,
  Upload,
  User,
} from 'lucide-react';
import type {
  RoAConvMessage,
  RoAConvUploadRef,
  RoAModuleConversationConfig,
  RoAModuleConversationStatus,
} from '../../types';

interface RoAStepModuleConversationProps {
  draft: RoADraft | null;
  onUpdate: (updates: RoADraftUpdate) => void;
  modules?: RoAModule[];
  /** Called when every selected module is complete and the adviser proceeds. */
  onAllComplete?: () => void;
}

function resolveModule(modules: RoAModule[] | undefined, moduleId: string): RoAModule | undefined {
  return modules?.find((module) => module.id === moduleId) || getFallbackRuntimeModule(moduleId);
}

export function RoAStepModuleConversation({
  draft,
  onUpdate,
  modules,
  onAllComplete,
}: RoAStepModuleConversationProps) {
  const [currentModuleIndex, setCurrentModuleIndex] = useState(0);

  if (!draft || !draft.selectedModules.length) {
    return (
      <div className="text-center py-12">
        <FileText className="h-12 w-12 text-muted-foreground opacity-50 mx-auto mb-4" />
        <p className="text-muted-foreground">
          No modules selected. Please go back and select modules first.
        </p>
      </div>
    );
  }

  const currentModuleId = draft.selectedModules[currentModuleIndex];
  const currentModule = resolveModule(modules, currentModuleId);

  if (!currentModule) {
    return (
      <div className="text-center py-12">
        <AlertCircle className="h-12 w-12 text-red-500 mx-auto mb-4" />
        <p className="text-red-600">Module configuration not found</p>
      </div>
    );
  }

  const moduleIsComplete = (moduleId: string) =>
    isModuleComplete(draft, moduleId, resolveModule(modules, moduleId));

  /** From a module that is finished to the next one that is not, else on to the review. */
  const goToNextIncompleteModule = () => {
    const open = draft.selectedModules.filter(
      (moduleId) => moduleId !== currentModuleId && !moduleIsComplete(moduleId),
    );
    const next =
      open.find((moduleId) => draft.selectedModules.indexOf(moduleId) > currentModuleIndex) ??
      open[0];
    if (next) setCurrentModuleIndex(draft.selectedModules.indexOf(next));
    else onAllComplete?.();
  };

  const useFormFallback = !isConversationModule(currentModule);

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* Module rail */}
      <nav aria-label="Modules" className="flex flex-col gap-1">
        <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-nw-text-3">
          Modules
        </p>
        {draft.selectedModules.map((moduleId, index) => {
          const railModule = modules?.find((item) => item.id === moduleId);
          const isComplete = moduleIsComplete(moduleId);
          const isCurrent = index === currentModuleIndex;
          return (
            <button
              key={moduleId}
              type="button"
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => setCurrentModuleIndex(index)}
              className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                isCurrent
                  ? 'bg-nw-violet/10 font-medium text-nw-ink'
                  : 'text-nw-text-2 hover:bg-gray-50'
              }`}
            >
              <span className="min-w-0 truncate">{railModule?.title ?? moduleId}</span>
              {isComplete && (
                <CheckCircle className="h-4 w-4 shrink-0 text-green-600" aria-label="Complete" />
              )}
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-nw-ink">{currentModule.title}</h3>
            <p className="text-sm text-nw-text-3">
              {useFormFallback ? 'Form' : 'AI conversation'} · Module {currentModuleIndex + 1} of{' '}
              {draft.selectedModules.length}
            </p>
          </div>
          {moduleIsComplete(currentModuleId) && (
            <Badge variant="default" className="border-green-200 bg-green-100 text-green-700">
              <CheckCircle className="mr-1 h-3 w-3" aria-hidden="true" />
              Complete
            </Badge>
          )}
        </div>

        {useFormFallback ? (
          // Legacy form-mode module: reuse the existing form details UI for this module.
          <div className="space-y-3">
            <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">
              This module is configured for form-based capture. Complete the form below.
            </div>
            <RoAStepModuleDetails
              draft={{ ...draft, selectedModules: [currentModuleId] }}
              onUpdate={onUpdate}
              modules={modules}
            />
          </div>
        ) : (
          <ModuleConversationPanel
            key={currentModuleId}
            draftId={draft.id}
            moduleId={currentModuleId}
            module={currentModule}
            onProceed={goToNextIncompleteModule}
            onStatusChange={(nextStatus) =>
              // From the newest draft: the module that was just left may have reported as well.
              onUpdate(({ moduleConversationStatus }) => ({
                moduleConversationStatus: {
                  ...moduleConversationStatus,
                  [currentModuleId]: nextStatus,
                },
              }))
            }
          />
        )}
      </div>
    </div>
  );
}

// ============================================================================
// Per-module conversation panel
// ============================================================================

interface ModuleConversationPanelProps {
  draftId: string;
  moduleId: string;
  module: RoAModule;
  onProceed: () => void;
  onStatusChange: (status: RoAModuleConversationStatus) => void;
}

function ModuleConversationPanel({
  draftId,
  moduleId,
  module,
  onProceed,
  onStatusChange,
}: ModuleConversationPanelProps) {
  const {
    messages,
    status,
    isComplete,
    isLoading,
    conversation,
    loadError,
    reload,
    sendMessage,
    uploadFile,
    completeModule,
  } = useRoAModuleChat({ draftId, moduleId });
  const [draftMessage, setDraftMessage] = useState('');
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useKeyboardBack(composerRef, isLoading);

  // The wizard goes by what the server holds. Before it has answered nothing is known,
  // and a finished module must not count as open meanwhile.
  const storedStatus = conversation?.status;
  useEffect(() => {
    if (storedStatus) onStatusChange(storedStatus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedStatus]);

  const conversationConfig: RoAModuleConversationConfig | undefined = module.conversation;
  const uploads = conversationConfig?.uploads || [];
  const completionMode = conversationConfig?.completion?.mode || 'ai-signal';
  const openingMessage = conversationConfig?.openingMessage;

  // The transcript: prepend the contract opening message when no assistant
  // message has been recorded yet.
  const transcript: RoAConvMessage[] = useMemo(() => {
    if (messages.length === 0 && openingMessage) {
      const opening: RoAConvMessage = {
        id: 'opening-message',
        role: 'assistant',
        content: openingMessage,
        createdAt: new Date().toISOString(),
      };
      return [opening];
    }
    return messages;
  }, [messages, openingMessage]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [transcript.length, isLoading]);

  const handleSend = async () => {
    const text = draftMessage.trim();
    if (!text || isLoading) return;
    setDraftMessage('');
    try {
      await sendMessage(text);
    } catch {
      // useRoAModuleChat's onError already rolls back the optimistic message
      // and shows a toast; restore the draft so the user doesn't lose it,
      // and swallow here so the rejection doesn't reach window as an
      // unhandled promise rejection (it was an onClick={handleSend} handler,
      // so nothing else was awaiting this call).
      setDraftMessage(text);
    }
  };

  const handleUpload = async (uploadId: string, file: File | null) => {
    if (!file) return;
    setUploadingId(uploadId);
    try {
      await uploadFile(uploadId, file);
    } catch {
      // uploadFileMutation's onError already shows a toast; swallow here so
      // the rejection doesn't reach window as an unhandled promise rejection
      // (the caller is a fire-and-forget onChange handler, not an awaited
      // call). Mirrors handleSend's rationale above.
    } finally {
      setUploadingId(null);
    }
  };

  // In manual mode the adviser decides, and the server says what the contract still
  // asks for; ai-signal mode waits for the assistant to flag completion (isComplete).
  const canComplete = completionMode === 'manual' || isComplete;
  const handleContinue = async () => {
    try {
      if (!isComplete) {
        const reached = await completeModule();
        // Said here as well: this panel may be gone before its effect runs.
        onStatusChange(reached);
        if (reached !== 'complete') return; // useRoAModuleChat has said so.
      }
    } catch {
      return; // useRoAModuleChat has said why, and the module stays open.
    }
    onProceed();
  };

  if (loadError) {
    return (
      <ErrorState
        title="Unable to load this conversation"
        description="What was said in it so far is kept."
        onRetry={reload}
        details={loadError.message}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <Card className="flex flex-col">
        <CardHeader>
          <CardTitle className="text-base">Conversation</CardTitle>
          <p className="text-sm text-muted-foreground">{module.description}</p>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-4">
          {/* Transcript */}
          <div className="max-h-[460px] min-h-[280px] space-y-4 overflow-y-auto rounded-md border bg-muted/10 p-4">
            {transcript.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center py-12 text-center text-sm text-muted-foreground">
                <Bot className="mb-3 h-8 w-8 opacity-50" />
                Start the conversation to complete this module.
              </div>
            )}
            {transcript.map((message) => (
              <ConversationBubble key={message.id} message={message} />
            ))}
            {isLoading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <div className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Thinking...
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Composer */}
          <div className="space-y-2">
            <Textarea
              ref={composerRef}
              value={draftMessage}
              onChange={(event) => setDraftMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Type your message... (Cmd/Ctrl+Enter to send)"
              className="min-h-[88px]"
              disabled={isLoading}
            />
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {completionMode === 'manual'
                  ? 'You decide when this module is complete.'
                  : isComplete
                    ? 'The assistant has gathered everything needed.'
                    : 'Keep chatting until the assistant has what it needs.'}
              </p>
              <Button onClick={handleSend} disabled={!draftMessage.trim() || isLoading}>
                <Send className="mr-2 h-4 w-4" />
                Send
              </Button>
            </div>
          </div>

          {/* Complete & continue */}
          <div className="flex items-center justify-end border-t pt-4">
            <Button
              variant="default"
              onClick={() => void handleContinue()}
              disabled={!canComplete || isLoading}
            >
              <CheckCircle className="mr-2 h-4 w-4" />
              Complete & continue
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Uploads sidebar */}
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4" />
              Supporting documents
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {uploads.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No documents are required for this module. You can attach files through the
                conversation if needed.
              </p>
            )}
            {uploads.map((upload) => (
              <div key={upload.id} className="rounded-md border p-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{upload.label}</span>
                  {upload.required && <Badge variant="outline">Required</Badge>}
                </div>
                {upload.guidance && (
                  <p className="mt-1 text-xs text-muted-foreground">{upload.guidance}</p>
                )}
                {upload.acceptedMimeTypes && upload.acceptedMimeTypes.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Accepted: {upload.acceptedMimeTypes.join(', ')}
                  </p>
                )}
                <label className="relative mt-2 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                  <Upload className="h-4 w-4" />
                  {uploadingId === upload.id ? 'Uploading' : 'Attach file'}
                  <input
                    type="file"
                    className="sr-only"
                    aria-label={`Attach file: ${upload.label}`}
                    accept={upload.acceptedMimeTypes?.join(',')}
                    disabled={uploadingId === upload.id || isLoading}
                    onChange={(event) => handleUpload(upload.id, event.target.files?.[0] || null)}
                  />
                </label>
              </div>
            ))}
          </CardContent>
        </Card>

        <ModuleStatusCard status={status} />
      </div>
    </div>
  );
}

function ModuleStatusCard({ status }: { status: RoAModuleConversationStatus }) {
  const label =
    status === 'complete' ? 'Complete' : status === 'in_progress' ? 'In progress' : 'Not started';
  const badgeClass =
    status === 'complete'
      ? 'bg-green-100 text-green-700 border-green-200'
      : status === 'in_progress'
        ? 'border-blue-200 bg-blue-50 text-blue-700'
        : 'border-muted bg-muted/30 text-muted-foreground';

  return (
    <Card>
      <CardContent className="flex items-center justify-between p-4">
        <span className="text-sm font-medium">Module status</span>
        <Badge variant="outline" className={badgeClass}>
          {label}
        </Badge>
      </CardContent>
    </Card>
  );
}

function ConversationBubble({ message }: { message: RoAConvMessage }) {
  const isUser = message.role === 'user';
  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 shadow-sm">
          <Bot className="h-4 w-4 text-white" />
        </div>
      )}
      <div className={`flex max-w-[80%] flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}>
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
            isUser
              ? 'rounded-br-none bg-violet-600 text-white'
              : 'rounded-bl-none border border-gray-100 bg-white text-gray-800'
          }`}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap leading-relaxed">{message.content}</div>
          ) : (
            <div className="markdown-content leading-relaxed">
              <MessageRenderer content={message.content} />
            </div>
          )}
        </div>
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {message.attachments.map((attachment: RoAConvUploadRef) => (
              <Badge key={attachment.id} variant="secondary" className="gap-1 text-[11px]">
                <FileText className="h-3 w-3" />
                {attachment.fileName}
              </Badge>
            ))}
          </div>
        )}
      </div>
      {isUser && (
        <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-violet-100">
          <User className="h-4 w-4 text-violet-700" />
        </div>
      )}
    </div>
  );
}
