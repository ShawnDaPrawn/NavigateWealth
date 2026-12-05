/**
 * The answers a client has sent to their adviser from one Ask Vasco chat, and
 * the call that sends another.
 *
 * An answer is recognised by its fingerprint (`answerDigest`), so one that was
 * sent yesterday still reads as sent when the chat is reopened, whichever copy
 * of it the page is holding.
 */

import { useCallback, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../utils/api';
import { advisorKeys } from '../../../utils/queryKeys';
import { answerDigest, type AdviserRequestSummary } from '../../../shared/vasco-adviser-request';

interface AdviserRequestList {
  requests: AdviserRequestSummary[];
}

export interface UseAdviserRequests {
  /** The request already raised on this answer, if there is one. */
  sentFor: (answer: string) => AdviserRequestSummary | null;
  /** Send this answer to the adviser. Rejects with the server's own wording. */
  send: (answer: string, note: string) => Promise<AdviserRequestSummary>;
}

export function useAdviserRequests(
  userId: string | undefined,
  sessionId: string | null,
): UseAdviserRequests {
  const queryClient = useQueryClient();
  const queryKey = advisorKeys.adviserRequests(userId, sessionId);

  const { data } = useQuery({
    queryKey,
    enabled: Boolean(userId && sessionId),
    queryFn: () =>
      api.get<AdviserRequestList>(
        `/ai-advisor/adviser-requests?sessionId=${encodeURIComponent(sessionId ?? '')}`,
      ),
    staleTime: 60 * 1000,
  });

  const byDigest = useMemo(
    () => new Map((data?.requests ?? []).map((request) => [request.answerDigest, request])),
    [data?.requests],
  );

  // An answer's fingerprint never changes, and the chat re-renders on every
  // streamed word, so each answer is fingerprinted once.
  const digests = useRef(new Map<string, string>());
  const digestOf = useCallback((answer: string) => {
    const known = digests.current.get(answer);
    if (known) return known;
    const digest = answerDigest(answer);
    digests.current.set(answer, digest);
    return digest;
  }, []);

  const sentFor = useCallback(
    (answer: string) => byDigest.get(digestOf(answer)) ?? null,
    [byDigest, digestOf],
  );

  const send = useCallback(
    async (answer: string, note: string) => {
      if (!sessionId) throw new Error('Open a chat first, then send an answer to your adviser.');
      const { request } = await api.post<{ request: AdviserRequestSummary }>(
        '/ai-advisor/adviser-requests',
        { sessionId, answer, note: note.trim() || null },
      );
      queryClient.setQueryData<AdviserRequestList>(
        advisorKeys.adviserRequests(userId, sessionId),
        (current) => ({
          requests: [
            ...(current?.requests ?? []).filter((existing) => existing.id !== request.id),
            request,
          ],
        }),
      );
      return request;
    },
    [queryClient, sessionId, userId],
  );

  return { sentFor, send };
}
