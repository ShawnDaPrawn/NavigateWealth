import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../../utils/api', () => ({ api }));

import { useAdviserRequests } from '../useAdviserRequests';
import { answerDigest } from '../../../../shared/vasco-adviser-request';

const ANSWER = 'You have R 35,000 a month of income protection.';

const summary = (answer: string, id = 'r-1') => ({
  id,
  sessionId: 's-1',
  answerDigest: answerDigest(answer),
  createdAt: '2026-12-04T12:32:00.000Z',
  sentTo: 'Thabo',
});

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.get.mockResolvedValue({ requests: [] });
});

describe('useAdviserRequests', () => {
  it('asks for the requests of the open chat only', async () => {
    renderHook(() => useAdviserRequests('u-1', 's 1'), { wrapper });

    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/ai-advisor/adviser-requests?sessionId=s%201'),
    );
  });

  it('asks for nothing until there is a client and a chat', () => {
    renderHook(() => useAdviserRequests(undefined, 's-1'), { wrapper });
    renderHook(() => useAdviserRequests('u-1', null), { wrapper });

    expect(api.get).not.toHaveBeenCalled();
  });

  it('recognises an answer that was sent before, whichever copy the page holds', async () => {
    api.get.mockResolvedValue({ requests: [summary(ANSWER)] });
    const { result } = renderHook(() => useAdviserRequests('u-1', 's-1'), { wrapper });

    await waitFor(() => expect(result.current.sentFor(ANSWER)).not.toBeNull());

    expect(result.current.sentFor(`${ANSWER}  \r\n`)).toMatchObject({ id: 'r-1' });
    expect(result.current.sentFor('A different answer.')).toBeNull();
  });

  it('sends the chat, the answer and the note, and marks the answer as sent at once', async () => {
    api.post.mockResolvedValue({ request: summary(ANSWER, 'r-2'), alreadySent: false });
    const { result } = renderHook(() => useAdviserRequests('u-1', 's-1'), { wrapper });
    await waitFor(() => expect(api.get).toHaveBeenCalled());

    await act(async () => {
      await result.current.send(ANSWER, '  Call me after 5.  ');
    });

    expect(api.post).toHaveBeenCalledWith('/ai-advisor/adviser-requests', {
      sessionId: 's-1',
      answer: ANSWER,
      note: 'Call me after 5.',
    });
    await waitFor(() => expect(result.current.sentFor(ANSWER)).toMatchObject({ id: 'r-2' }));
    // Marked from the response, not from a second read.
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('sends no note as null rather than an empty string', async () => {
    api.post.mockResolvedValue({ request: summary(ANSWER), alreadySent: false });
    const { result } = renderHook(() => useAdviserRequests('u-1', 's-1'), { wrapper });

    await act(async () => {
      await result.current.send(ANSWER, '   ');
    });

    expect(api.post.mock.calls[0]![1]).toMatchObject({ note: null });
  });

  it('does not list one request twice when the server says it was already sent', async () => {
    api.get.mockResolvedValue({ requests: [summary(ANSWER)] });
    api.post.mockResolvedValue({ request: summary(ANSWER), alreadySent: true });
    const { result } = renderHook(() => useAdviserRequests('u-1', 's-1'), { wrapper });
    await waitFor(() => expect(result.current.sentFor(ANSWER)).not.toBeNull());

    await act(async () => {
      await result.current.send(ANSWER, '');
    });

    expect(result.current.sentFor(ANSWER)).toMatchObject({ id: 'r-1' });
  });

  it('passes the server’s refusal on, and leaves the answer unsent', async () => {
    api.post.mockRejectedValue(new Error('You have sent your adviser 5 questions.'));
    const { result } = renderHook(() => useAdviserRequests('u-1', 's-1'), { wrapper });

    await expect(result.current.send(ANSWER, '')).rejects.toThrow(
      'You have sent your adviser 5 questions.',
    );
    expect(result.current.sentFor(ANSWER)).toBeNull();
  });

  it('refuses to send before a chat exists, without calling the server', async () => {
    const { result } = renderHook(() => useAdviserRequests('u-1', null), { wrapper });

    await expect(result.current.send(ANSWER, '')).rejects.toThrow('Open a chat first');
    expect(api.post).not.toHaveBeenCalled();
  });
});
