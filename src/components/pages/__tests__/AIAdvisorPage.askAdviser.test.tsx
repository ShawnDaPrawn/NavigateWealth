/**
 * The client's Ask Vasco page offers "Ask my adviser to look at this" under
 * each answer, sends the answer the client pressed it on, and then shows that
 * answer as sent. The pieces have their own tests; this is the page wiring.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

vi.mock('../../../utils/api', () => ({ api }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }),
}));
vi.mock('../../shared/vasco-chat/useVascoStream', () => ({
  VascoStreamError: class extends Error {},
  useVascoStream: () => ({
    streamingContent: '',
    streamingStatus: '',
    isStreaming: false,
    sendStream: vi.fn(),
    abort: vi.fn(),
  }),
}));

import { AIAdvisorPage } from '../AIAdvisorPage';
import { answerDigest } from '../../../shared/vasco-adviser-request';

Element.prototype.scrollTo = vi.fn();
window.scrollTo = vi.fn();

const ANSWER = 'You have R 35,000 a month of income protection.';
const SESSION = {
  id: 's-1',
  title: 'Cover',
  createdAt: '2026-12-04T09:00:00.000Z',
  updatedAt: '2026-12-04T09:01:00.000Z',
  lastMessagePreview: ANSWER,
  messageCount: 2,
};
const SENT = {
  id: 'r-1',
  sessionId: 's-1',
  answerDigest: answerDigest(ANSWER),
  createdAt: '2026-12-04T12:32:00.000Z',
  sentTo: 'Thabo',
};

/** Routes the page's reads; `sent` is what the server says was already sent. */
function serve({ sessions = [SESSION], sent = [] as Array<typeof SENT> } = {}) {
  api.get.mockImplementation(async (path: string) => {
    if (path === '/ai-advisor/status') return { configured: true };
    if (path === '/ai-advisor/sessions') return { sessions };
    if (path === '/ai-advisor/sessions/s-1') {
      return {
        session: SESSION,
        messages: [
          { role: 'user', content: 'Am I covered?', timestamp: '2026-12-04T09:00:00.000Z' },
          { role: 'assistant', content: ANSWER, timestamp: '2026-12-04T09:00:05.000Z' },
        ],
      };
    }
    if (path.startsWith('/ai-advisor/adviser-requests')) return { requests: sent };
    throw new Error(`unexpected GET ${path}`);
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AIAdvisorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.delete.mockReset();
});

describe('Ask Vasco, client portal: handing an answer to the adviser', () => {
  it('offers the button under an answer', async () => {
    serve();
    renderPage();

    expect(
      await screen.findByRole('button', { name: 'Ask my adviser to look at this' }),
    ).toBeTruthy();
  });

  it('does not offer it on the welcome message, before anything has been asked', async () => {
    serve({ sessions: [] });
    renderPage();

    await screen.findByText(/Where would you like to start/);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ai-advisor/sessions'));
    expect(screen.queryByRole('button', { name: 'Ask my adviser to look at this' })).toBeNull();
  });

  it('sends the answer the client pressed it on, with their note, then shows it as sent', async () => {
    serve();
    api.post.mockResolvedValue({ request: SENT, alreadySent: false });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ask my adviser to look at this' }));
    fireEvent.change(screen.getByLabelText('A note for your adviser (optional)'), {
      target: { value: 'Call me after 5.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send to my adviser' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/ai-advisor/adviser-requests', {
        sessionId: 's-1',
        answer: ANSWER,
        note: 'Call me after 5.',
      }),
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/^Sent to your adviser, Thabo on /);
    expect(screen.queryByRole('button', { name: 'Ask my adviser to look at this' })).toBeNull();
  });

  it('shows an answer sent on an earlier visit as sent, with no button to send it again', async () => {
    serve({ sent: [SENT] });
    renderPage();

    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/^Sent to your adviser, Thabo on /);
    expect(screen.queryByRole('button', { name: 'Ask my adviser to look at this' })).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/ai-advisor/adviser-requests?sessionId=s-1');
  });

  it('keeps the answer unsent and says why when the server refuses', async () => {
    serve();
    api.post.mockRejectedValue(
      new Error('You have sent your adviser 5 questions in the last day.'),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ask my adviser to look at this' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to my adviser' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('You have sent your adviser 5 questions in the last day.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('tells the client the button exists, beside the note on advice', async () => {
    serve();
    renderPage();

    const note = (await screen.findByText('Your adviser decides with you')).closest(
      'div',
    )!.parentElement!;
    expect(within(note).getByText(/Ask my adviser to look at\s+this/)).toBeTruthy();
  });
});

describe('Ask Vasco, client portal: layout', () => {
  it('puts the conversation first and the questions beside it, each a full-size tap', async () => {
    serve({ sessions: [] });
    renderPage();

    await screen.findByText(/Where would you like to start/);
    const rail = screen.getByRole('complementary', { name: 'About Vasco' });
    const chatBox = screen.getByPlaceholderText(/Ask about your cover/);
    // On a phone the rail stacks under the chat, not above it.
    expect(chatBox.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const start = within(rail).getByRole('region', { name: 'Start with a question' });
    const asks = within(start).getAllByRole('button');
    expect(asks).toHaveLength(6);
    for (const ask of asks) expect(ask.className).toContain('min-h-[44px]');
    expect(within(rail).getByRole('region', { name: 'What Vasco reads' })).toBeTruthy();
  });
});
