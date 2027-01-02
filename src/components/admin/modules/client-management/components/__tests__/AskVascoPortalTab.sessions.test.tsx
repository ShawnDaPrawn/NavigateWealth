import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { toast } from 'sonner';
import type { Client } from '../../types';
import { AskVascoPortalTab } from '../AskVascoPortalTab';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  getAccessToken: vi.fn(),
}));
vi.mock('@/utils/api', async (original) => ({
  ...(await original<typeof import('@/utils/api')>()),
  api,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const stream = vi.fn();
const client = { id: 'u+1', firstName: 'Ava', lastName: 'Chen' } as Client;
const base = '/ai-advisor/admin/sessions';
const owner = '?clientUserId=u%2B1';
const first = { id: 's/1', title: 'SAVINGS', updatedAt: '2026-02-13T12:00:00Z', messageCount: 1 };
const second = { id: 's2', title: '', createdAt: first.updatedAt, messageCount: 0 };
const saved = { role: 'user', content: 'Review cover', timestamp: first.updatedAt };
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const open = () => renderWithQueryClient(<AskVascoPortalTab selectedClient={client} />);
function ask(value: string) {
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

const scrollTo = Element.prototype.scrollTo;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', stream);
  Element.prototype.scrollTo = vi.fn();
  api.getAccessToken.mockResolvedValue('staff-test');
  api.get.mockImplementation(async (url: string) => {
    if (url.endsWith('/status')) return { configured: false };
    if (url === base + owner) return { sessions: [first, second] };
    if (url === base + '/s%2F1' + owner) return { messages: [saved] };
    if (url === base + '/s2' + owner) return { messages: [] };
    throw new Error('Unexpected request ' + url);
  });
});
afterEach(async () => {
  cleanup();
  await new Promise<void>((done) => requestAnimationFrame(() => done()));
  vi.unstubAllGlobals();
  Element.prototype.scrollTo = scrollTo;
});

it('retries a failed detail request, then switches to the empty chat without showing the old messages', async () => {
  const get = api.get.getMockImplementation()!;
  let failed = false;
  api.get.mockImplementation(async (url: string) => {
    if (!failed && url.includes('/s%2F1')) {
      failed = true;
      throw new Error('Offline');
    }
    return get(url);
  });
  open();
  await screen.findByText(/Couldn't load this chat/);
  click('Try again');
  await screen.findByText(saved.content);
  expect(
    screen.getByRole('button', { name: /SAVINGS.*1 message$/ }).getAttribute('aria-current'),
  ).toBe('true');
  click(/Untitled chat.*0 messages/);
  await waitFor(() => expect(screen.queryByText(saved.content)).toBeNull());
  expect(api.get).toHaveBeenCalledWith(base + '/s2' + owner);
  expect(screen.getByText(/OpenAI API key needs/)).toBeTruthy();
});

it('locks the chat during streaming and sends only role and content for the active client', async () => {
  let reader!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      reader = controller;
    },
  });
  stream.mockResolvedValue(new Response(body));
  open();
  await screen.findByText(saved.content);
  ask('   ');
  expect(stream).not.toHaveBeenCalled();
  ask('  Any gaps? ');
  await waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
  const [url, init] = stream.mock.calls[0];
  expect(url).toMatch(/\/ai-advisor\/admin\/chat\/stream$/);
  expect(init.headers.Authorization).toBe('Bearer staff-test');
  expect(JSON.parse(init.body)).toEqual({
    clientUserId: client.id,
    sessionId: first.id,
    messages: [
      { role: 'user', content: saved.content },
      { role: 'user', content: 'Any gaps?' },
    ],
  });
  expect(screen.getByRole('button', { name: 'Delete' }).hasAttribute('disabled')).toBe(true);
  reader.enqueue(
    new TextEncoder().encode('data: {"type":"chunk","content":"Review disability cover"}\n'),
  );
  await screen.findByText('Review disability cover');
  reader.enqueue(new TextEncoder().encode('data: {"type":"done","sessionId":"s/1"}\n'));
  reader.close();
  await waitFor(() => expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(false));
  expect(screen.getByText('Review disability cover')).toBeTruthy();
});

it('creates the first chat on send, omits the welcome text and surfaces quota errors in full screen', async () => {
  api.get.mockResolvedValue({ configured: true, sessions: [] });
  api.post.mockResolvedValue({ session: first });
  stream.mockResolvedValue(Response.json({ error: 'Limit reached' }, { status: 429 }));
  open();
  click('Full screen');
  ask('Summary');
  await within(screen.getByRole('dialog')).findByText('Limit reached');
  expect(api.post).toHaveBeenCalledWith(base, { clientUserId: client.id });
  expect(JSON.parse(stream.mock.calls[0][1].body)).toMatchObject({
    sessionId: first.id,
    messages: [{ role: 'user', content: 'Summary' }],
  });
  fireEvent.click(screen.getByTitle('Close'));
  expect(screen.getByText('Limit reached')).toBeTruthy();
});

it('opens the new chat instead of going back to the one that was open', async () => {
  const get = api.get.getMockImplementation()!;
  const created = { ...second, id: 'new', title: 'New chat' };
  let sessions = [first, second];
  api.get.mockImplementation(async (url: string) => {
    if (url === base + owner) return { sessions };
    if (url === base + '/new' + owner) return { messages: [] };
    return get(url);
  });
  api.post.mockImplementation(async () => {
    sessions = [created, ...sessions];
    return { session: created };
  });
  open();
  await screen.findByText(saved.content);
  click('New chat');
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(base + '/new' + owner));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /^New chat.*0 messages/ }).getAttribute('aria-current'),
    ).toBe('true'),
  );
  expect(screen.queryByText(saved.content)).toBeNull();
});

it('makes one chat of several quick presses', async () => {
  api.post.mockReturnValue(new Promise(() => {}));
  open();
  await screen.findByText(saved.content);
  for (const _press of [1, 2, 3]) {
    click('New chat');
    await new Promise((next) => setTimeout(next, 50));
  }
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('keeps the current chat if a new thread cannot be created', async () => {
  api.post.mockRejectedValue(new Error('Offline'));
  open();
  await screen.findByText(saved.content);
  click('New chat');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to create a new chat'));
  expect(screen.getByText(saved.content)).toBeTruthy();
});

it.each([
  ['Clear', '/ai-advisor/admin/history' + owner + '&sessionId=s%2F1', 'Cleared'],
  ['Delete', base + '/s%2F1' + owner, 'Deleted'],
])('requires confirmation to %s and keeps the thread on failure', async (action, path, verb) => {
  api.delete.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ success: true });
  open();
  await screen.findByText(saved.content);
  click(action);
  click('Cancel');
  expect(api.delete).not.toHaveBeenCalled();
  click(action);
  click(action + ' chat');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to ' + action.toLowerCase() + ' chat'),
  );
  expect(screen.getByText(saved.content)).toBeTruthy();
  expect(api.delete).toHaveBeenCalledWith(path);
  api.get.mockResolvedValue({
    sessions: action === 'Clear' ? [first, second] : [second],
    messages: [],
  });
  click(action);
  click(action + ' chat');
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining(verb)));
  expect(screen.queryByText(saved.content)).toBeNull();
  expect(
    screen
      .getByRole('button', { name: action === 'Clear' ? /SAVINGS/ : /Untitled chat/ })
      .getAttribute('aria-current'),
  ).toBe('true');
});
