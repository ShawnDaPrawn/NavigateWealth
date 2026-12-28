/**
 * AIAdvisorPage — Logged-in "Ask Vasco" Portal Chat
 *
 * The client's own financial navigator: everything Navigate Wealth holds for
 * them, one question away. Vasco reads the client's record a section at a time
 * as a question needs it (see `vasco-surfaces.ts` on the server); this page is
 * the conversation, the saved sessions, and the promise of what to ask.
 *
 * Uses the shared vasco-chat component library and SSE streaming via the
 * `/ai-advisor/chat/stream` endpoint.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Alert, AlertDescription } from '../ui/alert';
import { Dialog, DialogContent } from '../ui/dialog';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Shield,
  TrendingUp,
  FileText,
} from 'lucide-react';
import { api } from '../../utils/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { advisorKeys } from '../../utils/queryKeys';
import { H1, LEDE, PAGE } from '../portal/ui/nw';
import { toast } from 'sonner';
import { ConfirmDialog } from '../admin/modules/publications';
import { VascoInlineChatCard, VascoSessionWorkspace, useVascoStream } from '../shared/vasco-chat';
import { AskAdviserAction } from '../portal/ask-adviser/AskAdviserAction';
import { useAdviserRequests } from '../portal/ask-adviser/useAdviserRequests';
import type {
  VascoChatMessageType as ChatMessage,
  VascoChatSessionSummary,
} from '../shared/vasco-chat';

const WELCOME_MESSAGE: ChatMessage = {
  role: 'assistant',
  content: `Hello, I'm **Vasco**, your financial navigator.

Your whole financial life with Navigate Wealth is one question away. I read your own record before I answer, so you get your figures rather than a textbook definition, and your adviser is behind me for anything that needs a decision.

**Ask me things like:**
- Am I covered if I can't work, and for how much?
- Am I on track for retirement at the rate I'm saving?
- What did my last needs analysis recommend, and what is still outstanding?
- What does this policy actually do, and who is the beneficiary?

Where would you like to start?`,
  timestamp: new Date(),
};

/** Questions that only make sense because Vasco can read the client's own record. */
const SUGGESTED_PROMPTS = [
  'Give me a summary of everything I have with Navigate Wealth',
  'Would my family be financially secure if I died tomorrow?',
  'What would I receive each month if I could not work?',
  'Am I on track for retirement?',
  'Where are the gaps in my cover?',
  'What should I raise with my adviser at our next review?',
];

/** What Vasco reads on the client's behalf, shown so the client knows what to ask about. */
const VASCO_READS = [
  { name: 'Your policies and cover', icon: Shield },
  { name: 'Your investments and retirement savings', icon: TrendingUp },
  { name: 'Your needs analyses and risk profile', icon: ClipboardList },
  { name: 'Your documents and messages', icon: FileText },
  { name: 'Navigate Wealth planning guides', icon: BookOpen },
];

function isWelcomeMessage(message: ChatMessage) {
  return message.role === 'assistant' && message.content === WELCOME_MESSAGE.content;
}

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mapMessages(
  rawMessages:
    | Array<{
        role: string;
        content: string;
        timestamp: string;
        citations?: Array<{ title: string; slug: string; url: string }>;
        artifacts?: ChatMessage['artifacts'];
      }>
    | undefined,
): ChatMessage[] {
  if (!rawMessages || rawMessages.length === 0) return [WELCOME_MESSAGE];

  return rawMessages.map((message) => ({
    role: message.role as 'user' | 'assistant',
    content: message.content,
    timestamp: new Date(message.timestamp),
    citations: message.citations,
    artifacts: message.artifacts,
  }));
}

export function AIAdvisorPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [isExpanded, setIsExpanded] = useState(false);
  // A question handed over from elsewhere in the portal (Home's "Ask Vasco
  // about your plan"), put in the box for the client to send.
  const [searchParams] = useSearchParams();
  const [input, setInput] = useState(() => (searchParams.get('ask') ?? '').slice(0, 500));
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  // The chat a question is on its way to ('' while that chat is being made).
  // Until it is answered the screen is ahead of the saved copy.
  const askingRef = useRef<string | null>(null);

  const { streamingContent, streamingStatus, isStreaming, sendStream } = useVascoStream({
    endpoint: '/ai-advisor/chat/stream',
  });

  const { data: apiKeyStatus } = useQuery({
    queryKey: advisorKeys.status(),
    queryFn: async () =>
      api.get<{ configured: boolean; model?: string; keySuffix?: string }>('/ai-advisor/status'),
  });

  const sessionsQuery = useQuery({
    queryKey: advisorKeys.sessions(user?.id),
    enabled: !!user,
    queryFn: async () => api.get<{ sessions: VascoChatSessionSummary[] }>('/ai-advisor/sessions'),
    staleTime: 60 * 1000,
  });

  const sessions = useMemo(
    () => sessionsQuery.data?.sessions ?? [],
    [sessionsQuery.data?.sessions],
  );
  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) || null,
    [sessions, activeSessionId],
  );

  useEffect(() => {
    if (sessions.length === 0) {
      setActiveSessionId(null);
      setMessages([WELCOME_MESSAGE]);
      return;
    }

    if (!activeSessionId || !sessions.some((session) => session.id === activeSessionId)) {
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  const sessionDetailQuery = useQuery({
    queryKey: advisorKeys.session(user?.id, activeSessionId),
    enabled: !!user && !!activeSessionId,
    queryFn: async () =>
      api.get<{
        session: VascoChatSessionSummary;
        messages: Array<{
          role: string;
          content: string;
          timestamp: string;
          citations?: Array<{ title: string; slug: string; url: string }>;
          artifacts?: ChatMessage['artifacts'];
        }>;
      }>(`/ai-advisor/sessions/${activeSessionId}`),
    staleTime: 30 * 1000,
  });

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([WELCOME_MESSAGE]);
      return;
    }

    if (sessionDetailQuery.data && askingRef.current !== activeSessionId) {
      setMessages(mapMessages(sessionDetailQuery.data.messages));
      setError(null);
    }
  }, [activeSessionId, sessionDetailQuery.data]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const createSessionMutation = useMutation({
    mutationFn: async () =>
      api.post<{ session: VascoChatSessionSummary }>('/ai-advisor/sessions', {}),
    onSuccess: ({ session }) => {
      // Listed at once. A chat missing from the list is taken for a deleted
      // one, and the page goes back to the newest chat it does know.
      queryClient.setQueryData<{ sessions: VascoChatSessionSummary[] }>(
        advisorKeys.sessions(user?.id),
        (current) => ({ sessions: [session, ...(current?.sessions ?? [])] }),
      );
      queryClient.invalidateQueries({ queryKey: advisorKeys.sessions(user?.id) });
      setActiveSessionId(session.id);
      setMessages([WELCOME_MESSAGE]);
      setError(null);
    },
    onError: () => {
      toast.error('Failed to create a new chat');
    },
  });

  const clearChatMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      api.delete<{ success: boolean }>(
        `/ai-advisor/history?sessionId=${encodeURIComponent(sessionId)}`,
      ),
    onSuccess: () => {
      setMessages([WELCOME_MESSAGE]);
      queryClient.invalidateQueries({ queryKey: advisorKeys.sessions(user?.id) });
      if (activeSessionId) {
        queryClient.invalidateQueries({ queryKey: advisorKeys.session(user?.id, activeSessionId) });
      }
      toast.success('Current chat cleared');
    },
    onError: () => {
      toast.error('Failed to clear chat history');
    },
  });

  const deleteSessionMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      api.delete<{ success: boolean }>(`/ai-advisor/sessions/${encodeURIComponent(sessionId)}`),
    onSuccess: (_, deletedSessionId) => {
      const remainingSessions = sessions.filter((session) => session.id !== deletedSessionId);
      setActiveSessionId(remainingSessions[0]?.id ?? null);
      setMessages([WELCOME_MESSAGE]);
      queryClient.invalidateQueries({ queryKey: advisorKeys.sessions(user?.id) });
      queryClient.removeQueries({ queryKey: advisorKeys.session(user?.id, deletedSessionId) });
      toast.success('Chat deleted');
    },
    onError: () => {
      toast.error('Failed to delete chat');
    },
  });

  const ensureActiveSession = useCallback(async () => {
    if (activeSessionId) return activeSessionId;
    const created = await createSessionMutation.mutateAsync();
    return created.session.id;
  }, [activeSessionId, createSessionMutation]);

  const handleSendMessage = useCallback(
    async (preset?: string) => {
      const content = (preset || input).trim();
      if (!content || isStreaming || askingRef.current !== null) return;

      askingRef.current = '';
      setError(null);

      let sessionId: string;
      try {
        sessionId = await ensureActiveSession();
      } catch {
        askingRef.current = null; // The mutation has already said so.
        return;
      }
      askingRef.current = sessionId;
      const userMessage: ChatMessage = {
        role: 'user',
        content,
        timestamp: new Date(),
      };

      const updatedMessages = [...messages, userMessage];
      setMessages(updatedMessages);
      setInput('');

      try {
        const chatHistory = updatedMessages
          .filter((message) => !isWelcomeMessage(message))
          .map((message) => ({ role: message.role, content: message.content }));

        // Asked for each time: a sign-in token lasts an hour, a page all day.
        const authToken = (await api.getAccessToken()) ?? undefined;
        const result = await sendStream(chatHistory, sessionId, { authToken });

        const assistantMessage: ChatMessage = {
          role: 'assistant',
          content: result.content,
          timestamp: new Date(),
          citations: result.citations.length > 0 ? result.citations : undefined,
          artifacts: result.artifacts.length > 0 ? result.artifacts : undefined,
        };

        setMessages((prev) => [...prev, assistantMessage]);
        setActiveSessionId(result.sessionId || sessionId);
        queryClient.invalidateQueries({ queryKey: advisorKeys.sessions(user?.id) });
        queryClient.invalidateQueries({
          queryKey: advisorKeys.session(user?.id, result.sessionId || sessionId),
        });
      } catch (err: unknown) {
        const errorMessage =
          err instanceof Error
            ? err.message
            : 'I apologise, but I encountered a temporary issue. Please try again.';
        setError(errorMessage);
        toast.error(errorMessage);
      } finally {
        askingRef.current = null;
      }
    },
    [input, isStreaming, ensureActiveSession, messages, sendStream, queryClient, user?.id],
  );

  // Under each answer: hand it to a person. Not offered on the welcome message,
  // which is not an answer to anything.
  const { sentFor: adviserRequestFor, send: sendToAdviser } = useAdviserRequests(
    user?.id,
    activeSessionId,
  );
  const renderAskAdviser = useCallback(
    (message: ChatMessage) =>
      message.role === 'assistant' && !isWelcomeMessage(message) ? (
        <AskAdviserAction
          sent={adviserRequestFor(message.content)}
          onSend={(note) => sendToAdviser(message.content, note)}
        />
      ) : null,
    [adviserRequestFor, sendToAdviser],
  );

  const showApiKeyWarning =
    apiKeyStatus && (!apiKeyStatus.configured || apiKeyStatus.keySuffix === 'oBEA');

  const apiKeyWarningBanner = showApiKeyWarning ? (
    <Alert className="border-amber-200 bg-amber-50">
      <AlertCircle className="h-4 w-4 text-amber-600" />
      <AlertDescription className="text-sm text-amber-900">
        Vasco is temporarily unavailable. Please try again later, or contact us directly.
      </AlertDescription>
    </Alert>
  ) : null;

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex min-w-0 flex-col gap-1.5">
          <h1 className={H1}>Ask Vasco</h1>
          <p className={LEDE}>
            Your whole financial life, one question away, with your adviser behind it.
          </p>
        </header>

        <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <VascoInlineChatCard
              sessionTitle={activeSession?.title || 'Ask Vasco'}
              sessionSubtitle={
                activeSession
                  ? `Updated ${formatTimestamp(activeSession.updatedAt)}`
                  : 'Your financial navigator'
              }
              messages={messages}
              input={input}
              error={error}
              isLoading={isStreaming}
              streamingContent={streamingContent}
              streamingStatus={streamingStatus}
              apiKeyWarning={apiKeyWarningBanner}
              onInputChange={setInput}
              onSendMessage={() => void handleSendMessage()}
              onExpand={() => setIsExpanded(true)}
              onClear={() => setShowClearConfirm(true)}
              onNewChat={() => createSessionMutation.mutate()}
              disableActions={isStreaming}
              disableClear={!activeSession}
              isWelcomeMessage={isWelcomeMessage}
              renderMessageFooter={renderAskAdviser}
              inputPlaceholder="Ask about your cover, your savings or your plan..."
              inputFooter={
                <p className="text-center text-[10px] text-gray-400">
                  Vasco explains your record and your options. Decisions are made with your adviser.
                </p>
              }
            />
          </div>

          <aside
            aria-label="About Vasco"
            className="grid min-w-0 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-1"
          >
            <section aria-labelledby="vasco-start" className="ds-card min-w-0 overflow-hidden">
              <div className="ds-card-h">
                <div>
                  <h2 id="vasco-start" className="ds-h2">
                    Start with a question
                  </h2>
                  <p className="ds-meta">Vasco answers from your own record</p>
                </div>
              </div>
              <ul className="divide-y divide-nw-line-soft">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <li key={prompt}>
                    <button
                      type="button"
                      onClick={() => void handleSendMessage(prompt)}
                      disabled={isStreaming}
                      className="group flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-sm text-nw-text transition-colors hover:bg-nw-violet-tint hover:text-nw-violet disabled:opacity-60"
                    >
                      {prompt}
                      <ChevronRight
                        aria-hidden="true"
                        className="h-4 w-4 flex-shrink-0 text-nw-muted group-hover:text-nw-violet"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="vasco-reads" className="ds-card min-w-0 overflow-hidden">
              <div className="ds-card-h">
                <div>
                  <h2 id="vasco-reads" className="ds-h2">
                    What Vasco reads
                  </h2>
                  <p className="ds-meta">Before it answers, so you get your own figures</p>
                </div>
              </div>
              <div className="grid gap-3 px-5 py-4 text-sm text-nw-text">
                <ul className="grid gap-2.5">
                  {VASCO_READS.map((item) => (
                    <li key={item.name} className="flex items-center gap-3">
                      <item.icon
                        aria-hidden="true"
                        className="h-4 w-4 flex-shrink-0 text-nw-violet"
                      />
                      <span>{item.name}</span>
                    </li>
                  ))}
                </ul>
                <p className="ds-meta">
                  Your ID number, tax number and bank details are never shown to Vasco.
                </p>
              </div>
            </section>

            <section aria-labelledby="vasco-adviser" className="ds-card min-w-0 overflow-hidden">
              <div className="ds-card-h">
                <h2 id="vasco-adviser" className="ds-h2">
                  Your adviser decides with you
                </h2>
              </div>
              <p className="px-5 py-4 text-sm leading-relaxed text-nw-text">
                Vasco explains and analyses what Navigate Wealth holds for you. It does not give
                financial advice: any decision to buy, change or cancel a product is one to make
                with your Navigate Wealth adviser. Press &ldquo;Ask my adviser to look at
                this&rdquo; under any answer and it goes to them with your question, so they can
                come back to you.
              </p>
            </section>
          </aside>
        </div>
      </div>

      <Dialog open={isExpanded} onOpenChange={setIsExpanded}>
        <DialogContent
          aria-label="Ask Vasco"
          className="h-[92vh] max-w-[96vw] w-[96vw] gap-0 overflow-hidden border-none p-0 shadow-2xl sm:rounded-[28px]"
          hideCloseButton
        >
          <VascoSessionWorkspace
            title="Ask Vasco"
            subtitle="Switch between Ask Vasco chats, start a new thread, or clear the current conversation."
            sessions={sessions}
            activeSessionId={activeSessionId}
            messages={messages}
            input={input}
            isLoading={isStreaming}
            streamingContent={streamingContent}
            streamingStatus={streamingStatus}
            error={error}
            apiKeyWarning={apiKeyWarningBanner}
            footer={
              <p className="text-center text-[10px] text-gray-400">
                Vasco explains your record and your options. Decisions are made with your adviser.
              </p>
            }
            emptyRailLabel="No saved Ask Vasco chats yet. Start a new chat to begin."
            onInputChange={setInput}
            onSendMessage={() => void handleSendMessage()}
            onSelectSession={setActiveSessionId}
            onCreateSession={() => createSessionMutation.mutate()}
            onClearSession={() => setShowClearConfirm(true)}
            onDeleteSession={() => setShowDeleteConfirm(true)}
            onClose={() => setIsExpanded(false)}
            disableSessionActions={isStreaming}
            renderMessageFooter={renderAskAdviser}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        isOpen={showClearConfirm}
        onClose={() => setShowClearConfirm(false)}
        onConfirm={() => {
          if (!activeSessionId) return;
          setShowClearConfirm(false);
          clearChatMutation.mutate(activeSessionId);
        }}
        title="Clear current chat?"
        description="This keeps the chat in your history list but removes all messages inside it."
        confirmLabel="Clear chat"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={clearChatMutation.isPending}
      />

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          if (!activeSessionId) return;
          setShowDeleteConfirm(false);
          deleteSessionMutation.mutate(activeSessionId);
        }}
        title="Delete this chat?"
        description="This removes the current Ask Vasco thread from your chat history."
        confirmLabel="Delete chat"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={deleteSessionMutation.isPending}
      />
    </div>
  );
}

export default AIAdvisorPage;
