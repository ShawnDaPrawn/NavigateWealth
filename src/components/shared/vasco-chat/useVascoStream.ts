/**
 * useVascoStream — Reusable SSE streaming hook for Vasco chat endpoints
 *
 * Handles the full lifecycle of sending a message to a streaming endpoint:
 *   1. POST the messages array to the endpoint
 *   2. Read SSE chunks and accumulate the response
 *   3. Surface `status` events — what Vasco is looking up before it answers
 *   4. Parse the `done` event for session ID and citations
 *   5. Turn an `error` event into a thrown VascoStreamError
 *   6. Do the same when the connection drops, before the answer or part-way
 *
 * Works with every Vasco surface: `/vasco/chat/stream` (website),
 * `/ai-advisor/chat/stream` (client portal) and `/ai-intelligence/chat/stream`
 * (team).
 *
 * @module shared/vasco-chat/useVascoStream
 */

import { useCallback, useRef, useState } from 'react';
import type { VascoCitation, VascoChatArtifact } from './types';
import { projectId, publicAnonKey } from '../../../utils/supabase/info';

const BASE_URL = `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379`;

export interface UseVascoStreamOptions {
  /** Endpoint path relative to base URL (e.g. '/vasco/chat/stream') */
  endpoint: string;
  /** Auth token — defaults to publicAnonKey */
  authToken?: string;
  /** Merged into the JSON POST body (e.g. `{ clientUserId }` for admin proxy) */
  extraBody?: Record<string, unknown>;
}

export interface StreamResult {
  content: string;
  sessionId: string | null;
  citations: VascoCitation[];
  artifacts: VascoChatArtifact[];
  remaining?: number;
}

export class VascoStreamError extends Error {
  status?: number;
  code?: string;
  remaining?: number;
  limitReached?: boolean;
}

/**
 * A dropped connection, in words the person can act on. The browser's own are
 * "Failed to fetch" or "Load failed". A stream that was aborted is left alone.
 */
function connectionError(error: unknown, signal: AbortSignal, message: string): unknown {
  return signal.aborted ? error : new VascoStreamError(message);
}

const UNREACHABLE = 'We could not reach Vasco. Please check your connection and try again.';
const INTERRUPTED = 'Vasco was interrupted before finishing. Please try again.';

export interface VascoStreamCallOverrides {
  authToken?: string;
  extraBody?: Record<string, unknown>;
}

export interface UseVascoStreamReturn {
  /** Current accumulated streaming content (empty when idle) */
  streamingContent: string;
  /**
   * What Vasco is doing right now, in the server's words ("Reading your
   * policies"). Empty when idle and once the answer starts arriving.
   */
  streamingStatus: string;
  /** Whether a stream is currently in progress */
  isStreaming: boolean;
  /** Send a message and stream the response */
  sendStream: (
    chatHistory: Array<{ role: string; content: string }>,
    sessionId: string | null,
    /** For this call only: a token fetched just now, or body fields that vary per message. */
    overrides?: VascoStreamCallOverrides,
  ) => Promise<StreamResult>;
  /** Abort an in-progress stream */
  abort: () => void;
}

export function useVascoStream({
  endpoint,
  authToken,
  extraBody,
}: UseVascoStreamOptions): UseVascoStreamReturn {
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingStatus, setStreamingStatus] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setStreamingContent('');
    setStreamingStatus('');
  }, []);

  const sendStream = useCallback(
    async (
      chatHistory: Array<{ role: string; content: string }>,
      sessionId: string | null,
      overrides?: VascoStreamCallOverrides,
    ): Promise<StreamResult> => {
      // Abort any in-progress stream
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsStreaming(true);
      setStreamingContent('');
      setStreamingStatus('');

      const token = overrides?.authToken || authToken || publicAnonKey;

      const response = await fetch(`${BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: chatHistory,
          sessionId,
          ...(extraBody ?? {}),
          ...(overrides?.extraBody ?? {}),
        }),
        signal: controller.signal,
      }).catch((error: unknown) => {
        if (abortRef.current === controller) setIsStreaming(false);
        throw connectionError(error, controller.signal, UNREACHABLE);
      });

      if (!response.ok) {
        setIsStreaming(false);
        const errorBody = await response.json().catch(() => ({}));
        const isRateLimited = response.status === 429;
        const bodyError =
          typeof (errorBody as { error?: string }).error === 'string'
            ? (errorBody as { error: string }).error
            : undefined;
        const errorMsg = isRateLimited
          ? bodyError || "You've reached the message limit. Please try again later."
          : bodyError || 'I apologise, but I encountered a temporary issue. Please try again.';
        const streamError = new VascoStreamError(errorMsg);
        streamError.status = response.status;
        streamError.code =
          typeof (errorBody as { code?: string }).code === 'string'
            ? (errorBody as { code: string }).code
            : undefined;
        streamError.remaining =
          typeof (errorBody as { remaining?: number }).remaining === 'number'
            ? (errorBody as { remaining: number }).remaining
            : undefined;
        streamError.limitReached =
          typeof (errorBody as { limitReached?: boolean }).limitReached === 'boolean'
            ? (errorBody as { limitReached: boolean }).limitReached
            : isRateLimited && streamError.remaining === 0;
        throw streamError;
      }

      // Parse X-Vasco-Remaining header
      const remainingHeader = response.headers.get('X-Vasco-Remaining');
      const remaining = remainingHeader ? parseInt(remainingHeader, 10) : undefined;

      // Process SSE stream
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let accumulatedContent = '';
      let receivedSessionId = sessionId;
      let receivedCitations: VascoCitation[] = [];
      let receivedArtifacts: VascoChatArtifact[] = [];
      let buffer = '';
      let finished = false;

      try {
        while (true) {
          const { done, value } = await reader.read().catch((error: unknown) => {
            throw connectionError(error, controller.signal, INTERRUPTED);
          });
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data: ')) continue;

            let data: {
              type?: string;
              content?: string;
              label?: string;
              message?: string;
              sessionId?: string | null;
              citations?: VascoCitation[];
              artifacts?: unknown;
            };
            try {
              data = JSON.parse(trimmed.slice(6));
            } catch {
              // Skip malformed SSE lines
              continue;
            }

            if (data.type === 'chunk' && data.content) {
              accumulatedContent += data.content;
              setStreamingContent(accumulatedContent);
              setStreamingStatus('');
            } else if (data.type === 'status' && typeof data.label === 'string') {
              setStreamingStatus(data.label);
            } else if (data.type === 'done') {
              finished = true;
              receivedSessionId = data.sessionId || receivedSessionId;
              receivedCitations = data.citations || [];
              receivedArtifacts = Array.isArray(data.artifacts)
                ? (data.artifacts as VascoChatArtifact[])
                : [];
            } else if (data.type === 'error') {
              // The server gave up part-way. Say so, instead of presenting
              // whatever arrived before it as a finished answer.
              throw new VascoStreamError(
                data.message ||
                  'I apologise, but I encountered a temporary issue. Please try again.',
              );
            }
          }
        }
        // Every complete answer ends with `done`. Without it the server or the
        // line went away part-way, and nothing of the answer was saved.
        if (!finished) throw new VascoStreamError(INTERRUPTED);
      } finally {
        setIsStreaming(false);
        setStreamingContent('');
        setStreamingStatus('');
        abortRef.current = null;
      }

      return {
        content:
          accumulatedContent ||
          'I apologise, I was unable to generate a response. Please try again.',
        sessionId: receivedSessionId,
        citations: receivedCitations,
        artifacts: receivedArtifacts,
        remaining,
      };
    },
    [endpoint, authToken, extraBody],
  );

  return { streamingContent, streamingStatus, isStreaming, sendStream, abort };
}
