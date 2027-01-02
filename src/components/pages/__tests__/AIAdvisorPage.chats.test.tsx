/**
 * The client's Ask Vasco page: starting a chat, and what stays on screen while
 * Vasco answers. The page, the stream hook and the cache are real; only the
 * server is faked, and it answers in the order the real one does.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), getAccessToken: vi.fn() },
}));
vi.mock('../../../utils/api', () => ({ api }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'an-hour-ago' } } }) },
  }),
}));

import { AIAdvisorPage } from '../AIAdvisorPage';

const at = '2026-12-04T09:00:00.000Z';
const chat = (id: string) => ({
  id,
  title: `Chat ${id}`,
  createdAt: at,
  updatedAt: at,
  lastMessagePreview: '',
  messageCount: 0,
});

/** What the server holds. */
let sessions: Array<ReturnType<typeof chat>>;
let messages: Record<string, Array<{ role: string; content: string; timestamp: string }>>;
const stream = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', stream);
  vi.stubGlobal('scrollTo', vi.fn());
  Element.prototype.scrollTo = vi.fn();
  sessions = [];
  messages = {};
  api.getAccessToken.mockResolvedValue('current');
  api.get.mockImplementation(async (path: string) => {
    if (path === '/ai-advisor/status') return { configured: true };
    if (path === '/ai-advisor/sessions') return { sessions: [...sessions] };
    if (path.startsWith('/ai-advisor/adviser-requests')) return { requests: [] };
    const id = path.replace('/ai-advisor/sessions/', '');
    return { session: sessions.find((s) => s.id === id), messages: messages[id] ?? [] };
  });
  api.post.mockImplementation(async () => {
    const created = chat('new');
    sessions = [created, ...sessions];
    return { session: created };
  });
});
afterEach(async () => {
  cleanup();
  await new Promise<void>((done) => requestAnimationFrame(() => done()));
  vi.unstubAllGlobals();
});

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AIAdvisorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
function ask(question: string) {
  const box = screen.getByRole('textbox');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
}
const settled = () => new Promise((done) => setTimeout(done, 50));

it('makes one chat of several quick presses', async () => {
  sessions = [chat('old')];
  api.post.mockReturnValue(new Promise(() => {}));
  open();
  const button = await screen.findByRole('button', { name: 'New chat' });
  for (const _press of [1, 2, 3]) {
    fireEvent.click(button);
    await settled();
  }
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('opens the new chat, and sends the next question to it', async () => {
  sessions = [chat('old')];
  messages.old = [{ role: 'user', content: 'Am I covered?', timestamp: at }];
  stream.mockReturnValue(new Promise(() => {}));
  open();
  await screen.findByText('Am I covered?');

  fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/ai-advisor/sessions', {}));
  await settled();

  expect(screen.queryByText('Am I covered?')).toBeNull();
  ask('What does my will say?');
  await waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
  expect(JSON.parse(stream.mock.calls[0][1].body)).toEqual({
    sessionId: 'new',
    messages: [{ role: 'user', content: 'What does my will say?' }],
  });
});

it('keeps the first question on screen while Vasco answers it', async () => {
  stream.mockReturnValue(new Promise(() => {}));
  open();
  await screen.findByText(/Where would you like to start/);

  ask('Am I on track for retirement at 60?');
  await waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
  await settled();

  expect(screen.getByText('Am I on track for retirement at 60?')).toBeTruthy();
});

it('signs a question with the sign-in as it is now, not as it was when the page opened', async () => {
  stream.mockReturnValue(new Promise(() => {}));
  open();
  await screen.findByText(/Where would you like to start/);
  await settled();

  ask('Where are the gaps in my cover?');
  await waitFor(() => expect(stream).toHaveBeenCalledTimes(1));

  // A sign-in token lasts an hour; a page can stay open all day.
  expect(stream.mock.calls[0][1].headers.Authorization).toBe('Bearer current');
});
