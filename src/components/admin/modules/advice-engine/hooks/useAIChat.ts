/**
 * useAIChat Hook
 *
 * The team's conversation with Vasco: messages, sending, history, and whether
 * the service is configured. Answers arrive as a stream, with a status line
 * while Vasco looks something up (the book figures, a client's record, the
 * to-do list).
 *
 * @module advice-engine/hooks/useAIChat
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { aiIntelligenceApi } from '../api';
import { ENDPOINTS } from '../constants';
import { buildConversationHistory } from '../utils';
import { api } from '../../../../../utils/api';
import { useVascoStream } from '../../../../shared/vasco-chat/useVascoStream';
import { adviceEngineKeys } from './queryKeys';
import type { Message, UseAIChatOptions, UseAIChatReturn } from '../types';

/**
 * Welcome message displayed on initial load
 */
const WELCOME_MESSAGE: Message = {
  role: 'assistant',
  content: `**Welcome to Ask Vasco, your practice co-pilot.**

The book, your day and every client are one question away. I look things up across the platform, so you don't have to open five modules to get an answer.

- **The book**: assets under management, life, disability and severe illness cover, by age, gender, province, adviser and more
- **Your day**: tasks, calendar, reminders and website leads waiting for a call
- **Any client**: name them, or pin one above, and I read their record
- **How to**: where something lives in the platform, and our own reference material`,
  timestamp: new Date(),
};

/**
 * Hook for AI chat functionality
 *
 * @param options - Configuration options
 * @returns Chat state and actions
 *
 * @example
 * const { messages, sendMessage, clearChat, isLoading } = useAIChat({
 *   autoLoadHistory: true,
 *   maxHistoryLength: 10
 * });
 *
 * await sendMessage('What are the client\'s active policies?', 'client-123');
 */
export function useAIChat(options: UseAIChatOptions = {}): UseAIChatReturn {
  const {
    initialMessages = [],
    autoLoadHistory = true,
    defaultClientId,
    maxHistoryLength = 20,
  } = options;

  // State
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [error, setError] = useState<string | null>(null);
  const [_shouldAutoScroll, setShouldAutoScroll] = useState(true);

  // Refs
  const hasLoadedHistory = useRef(false);
  const queryClient = useQueryClient();
  const { streamingContent, streamingStatus, sendStream } = useVascoStream({
    endpoint: ENDPOINTS.AI_CHAT_STREAM,
  });

  // Initialize with initial messages if provided
  useEffect(() => {
    if (initialMessages.length > 0 && messages.length === 1) {
      setMessages([WELCOME_MESSAGE, ...initialMessages]);
    }
  }, [initialMessages, messages.length]);

  // ============================================================================
  // API Key Status
  // ============================================================================

  const {
    data: apiKeyStatus = null,
    error: statusError,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: adviceEngineKeys.ai.status(),
    queryFn: async () => {
      return await aiIntelligenceApi.getStatus();
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchOnMount: false, // API key status is stable — only changes via admin action
  });

  // ============================================================================
  // Chat History
  // ============================================================================

  const {
    data: historyData,
    error: historyError,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: adviceEngineKeys.ai.history(),
    queryFn: async () => {
      return await aiIntelligenceApi.getHistory();
    },
    enabled: autoLoadHistory,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  // Load history once on mount
  useEffect(() => {
    if (
      historyData &&
      historyData.messages &&
      historyData.messages.length > 0 &&
      !hasLoadedHistory.current
    ) {
      const parsedMessages = historyData.messages.flatMap((msg) => [
        {
          role: 'user' as const,
          content: msg.query,
          timestamp: new Date(msg.timestamp),
          clientId: msg.clientId,
        },
        {
          role: 'assistant' as const,
          content: msg.reply,
          timestamp: new Date(msg.timestamp),
          clientId: msg.clientId,
        },
      ]);

      setMessages([WELCOME_MESSAGE, ...parsedMessages]);
      hasLoadedHistory.current = true;
    }
  }, [historyData]);

  // ============================================================================
  // Send Message Mutation
  // ============================================================================

  const sendMessageMutation = useMutation({
    mutationFn: async ({ content, clientId }: { content: string; clientId?: string }) => {
      // The greeting is this screen's, not part of what was said.
      const conversationHistory = buildConversationHistory(
        messages.filter((message) => message !== WELCOME_MESSAGE),
        maxHistoryLength,
      );

      const token = await api.getAccessToken();
      const result = await sendStream(
        [...conversationHistory.messages, { role: 'user', content }],
        null,
        {
          authToken: token ?? undefined,
          extraBody: { clientId: clientId || defaultClientId || null },
        },
      );

      return { response: { reply: result.content }, clientId };
    },
    onMutate: async ({ content, clientId }) => {
      // Clear error
      setError(null);
      setShouldAutoScroll(true);

      // Add user message optimistically
      const userMessage: Message = {
        role: 'user',
        content,
        timestamp: new Date(),
        clientId,
      };

      setMessages((prev) => [...prev, userMessage]);

      return { userMessage };
    },
    onSuccess: (data) => {
      // Add assistant message
      const assistantMessage: Message = {
        role: 'assistant',
        content: data.response.reply,
        timestamp: new Date(),
        clientId: data.clientId,
      };

      setMessages((prev) => [...prev, assistantMessage]);

      // Don't invalidate history to prevent race conditions
      // History is only loaded on initial mount
    },
    onError: (error: Error, _variables, context) => {
      // Check if this is a rate limit error (429)
      const is429RateLimit =
        (error as { status?: number }).status === 429 ||
        error.message.includes('rate limit') ||
        error.message.includes('429') ||
        error.message.includes('quota');

      if (is429RateLimit) {
        // Show a professional toast for rate limit errors
        toast.error('OpenAI Rate Limit Reached', {
          description:
            'The OpenAI API has reached its usage limit. Please inform your administrator to add more credits to continue using the AI Intelligence features.',
          duration: 8000,
        });
      }

      // Set error
      setError(error.message);

      // Remove the optimistic user message
      if (context?.userMessage) {
        setMessages((prev) => prev.slice(0, -1));
      }
    },
  });

  // ============================================================================
  // Clear Chat Mutation
  // ============================================================================

  const clearChatMutation = useMutation({
    mutationFn: async () => {
      await aiIntelligenceApi.clearHistory();
    },
    onSuccess: () => {
      setMessages([WELCOME_MESSAGE]);
      setError(null);
      hasLoadedHistory.current = false;
      queryClient.setQueryData(['ai-intelligence', 'history'], { messages: [] });
    },
    onError: (error: Error) => {
      console.error('Failed to clear chat:', error);
      setError('Failed to clear chat history');
    },
  });

  // ============================================================================
  // Public API
  // ============================================================================

  /**
   * Send a message to the AI
   */
  const sendMessage = useCallback(
    async (content: string, clientId?: string): Promise<void> => {
      if (!content.trim()) {
        setError('Message cannot be empty');
        return;
      }

      if (content.trim().length > 4000) {
        setError('Message is too long (max 4000 characters)');
        return;
      }

      await sendMessageMutation.mutateAsync({ content: content.trim(), clientId });
    },
    [sendMessageMutation],
  );

  /**
   * Clear chat history
   */
  const clearChat = useCallback(async (): Promise<void> => {
    await clearChatMutation.mutateAsync();
  }, [clearChatMutation]);

  // ============================================================================
  // Return
  // ============================================================================

  return {
    messages,
    isLoading: sendMessageMutation.isPending,
    streamingContent,
    streamingStatus,
    error,
    sendMessage,
    clearChat,
    apiKeyStatus,
    isConfigured: apiKeyStatus?.configured ?? false,
    /** Status or history failed to load (not a missing key). */
    loadError: ((statusError || historyError) as Error | null) ?? null,
    retryLoad: () => {
      void refetchStatus();
      if (autoLoadHistory) void refetchHistory();
    },
  };
}
