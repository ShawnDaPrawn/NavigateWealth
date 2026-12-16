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

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Alert, AlertDescription } from '../ui/alert';
import { Dialog, DialogContent } from '../ui/dialog';
import {
  Sparkles,
  Zap,
  AlertCircle,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Compass,
  Shield,
  TrendingUp,
  FileText,
} from 'lucide-react';
import { api } from '../../utils/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { advisorKeys } from '../../utils/queryKeys';
import { PortalPageHeader } from '../portal/PortalPageHeader';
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
  const [authToken, setAuthToken] = useState<string | null>(null);

  useEffect(() => {
    async function getToken() {
      try {
        const { createClient } = await import('../../utils/supabase/client');
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          setAuthToken(session.access_token);
        }
      } catch {
        // Fall back to anon auth inside useVascoStream.
      }
    }

    void getToken();
  }, [user]);

  const { streamingContent, streamingStatus, isStreaming, sendStream } = useVascoStream({
    endpoint: '/ai-advisor/chat/stream',
    authToken: authToken || undefined,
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

    if (sessionDetailQuery.data) {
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
      queryClient.invalidateQueries({ queryKey: advisorKeys.sessions(user?.id) });
      setActiveSessionId(session.id);
      setMessages([WELCOME_MESSAGE]);
      setError(null);
      setInput('');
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
      if (!content || isStreaming) return;

      setError(null);

      const sessionId = await ensureActiveSession();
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

        const result = await sendStream(chatHistory, sessionId);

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
    <div className="min-h-screen bg-[#f8f9fb]">
      <PortalPageHeader
        title="Ask Vasco"
        subtitle="Your whole financial life, one question away — with your adviser behind it"
        icon={Sparkles}
        compact
      />

      <div className="mx-auto max-w-screen-2xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
          <div className="space-y-6 lg:col-span-1">
            <Card className="border-gray-200 bg-gradient-to-br from-purple-50 to-white shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Compass className="h-4 w-4 text-[#6d28d9]" />
                  One place to ask
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed text-gray-600">
                  Vasco reads your own record before answering, so you get your figures, joined up
                  across cover, savings and planning, in plain language.
                </p>
                <ul className="space-y-3">
                  {VASCO_READS.map((item) => (
                    <li key={item.name} className="flex items-center gap-3 text-sm text-gray-600">
                      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white">
                        <item.icon className="h-4 w-4 text-[#6d28d9]" />
                      </div>
                      <span>{item.name}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs leading-relaxed text-gray-500">
                  Your ID number, tax number and bank details are never shown to Vasco.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-200 shadow-sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Zap className="h-4 w-4 text-amber-500" />
                  Start with a question
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => void handleSendMessage(prompt)}
                      disabled={isStreaming}
                      className="group flex w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-gray-50 p-2.5 text-left text-xs text-gray-600 transition-colors hover:border-purple-100 hover:bg-purple-50 hover:text-[#6d28d9]"
                    >
                      {prompt}
                      <ChevronRight className="h-3 w-3 flex-shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
              <div className="mb-2 flex gap-2">
                <AlertCircle className="h-4 w-4 flex-shrink-0 text-gray-400" />
                <h4 className="text-xs font-semibold text-gray-700">
                  Your adviser decides with you
                </h4>
              </div>
              <p className="text-[11px] leading-relaxed text-gray-500">
                Vasco explains and analyses what Navigate Wealth holds for you. It does not give
                financial advice: any decision to buy, change or cancel a product is one to make
                with your Navigate Wealth adviser. Press &ldquo;Ask my adviser to look at
                this&rdquo; under any answer and it goes to them with your question, so they can
                come back to you.
              </p>
            </div>
          </div>

          <div className="lg:col-span-3">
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
        </div>
      </div>

      <Dialog open={isExpanded} onOpenChange={setIsExpanded}>
        <DialogContent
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
