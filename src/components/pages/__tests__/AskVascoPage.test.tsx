import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { AskVascoPage } from '../AskVascoPage';
import { SUGGESTED_PROMPTS, VASCO_VISITOR_ID_KEY } from '../askVascoData';

const io = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  stream: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('@/utils/supabase/info', () => ({ projectId: 'fixture', publicAnonKey: 'test' }));
vi.mock('@/utils/api', () => ({ api: io }));
vi.mock('sonner', () => ({ toast: io }));
vi.mock('../../seo/SEO', () => ({ SEO: () => null, createWebPageSchema: () => ({}) }));
vi.mock(
  '../../admin/modules/publications',
  () => import('../../admin/modules/publications/components/ConfirmDialog'),
);

const session = 'vasco_session_id';
const history = 'vasco_session_messages';
const citation = { title: 'Savings guide', slug: 'savings', url: '/resources/article/savings' };
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.getByPlaceholderText<HTMLTextAreaElement>(/Ask Vasco about/);
const request = (index = 0) => JSON.parse(io.stream.mock.calls[index][1].body);
const openChat = () =>
  renderWithQueryClient(
    <MemoryRouter>
      <AskVascoPage />
    </MemoryRouter>,
  );

function ask(value: string, shiftKey = false) {
  fireEvent.change(input(), { target: { value } });
  fireEvent.keyDown(input(), { key: 'Enter', shiftKey });
}

function response(events: object[], remaining?: number) {
  return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
    headers: remaining === undefined ? {} : { 'X-Vasco-Remaining': String(remaining) },
  });
}

function reply(remaining?: number) {
  return response(
    [
      { type: 'chunk', content: 'Save ' },
      { type: 'chunk', content: 'regularly.' },
      { type: 'done', sessionId: 's1', citations: [citation] },
    ],
    remaining,
  );
}

function fillContact() {
  fireEvent.change(screen.getByLabelText(/Full Name/), { target: { value: '  Sam Lee ' } });
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'sam@example.test' } });
  fireEvent.change(screen.getByLabelText(/like to discuss/), { target: { value: ' Tax ' } });
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: vi.fn(), configurable: true });
  return () => {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  };
});

beforeEach(() => {
  vi.stubGlobal('fetch', io.stream.mockReset());
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal('scrollTo', vi.fn());
  io.get.mockResolvedValue({ enabled: true });
  io.post.mockReset().mockResolvedValue({ success: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  for (const key of [session, history, VASCO_VISITOR_ID_KEY]) localStorage.removeItem(key);
});

describe('Legacy public Ask Vasco', () => {
  it('offers alternatives and hides chat when disabled by the server', async () => {
    io.get.mockResolvedValueOnce({ enabled: false });
    openChat();
    await screen.findByText('Vasco is Coming Soon');
    expect(io.get).toHaveBeenCalledWith('/vasco/status');
    expect(screen.getByRole('link', { name: 'Explore Services' }).getAttribute('href')).toBe(
      '/services',
    );
    expect(screen.getByRole('link', { name: 'Contact Us' }).getAttribute('href')).toBe('/contact');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(io.stream).not.toHaveBeenCalled();
  });

  it('trims questions, prevents duplicate submissions and saves a cited answer without the welcome', async () => {
    let finish!: (result: Response) => void;
    io.stream.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    openChat();
    expect(screen.queryByTitle('Helpful')).toBeNull();
    ask('  ');
    ask('Plan?', true);
    expect(io.stream).not.toHaveBeenCalled();
    ask('  Plan? ');
    expect(input().value).toBe('');
    expect(input().disabled).toBe(true);
    expect(button('Clear').disabled).toBe(true);
    click(SUGGESTED_PROMPTS[0]);
    expect(io.stream).toHaveBeenCalledTimes(1);
    expect(io.stream).toHaveBeenCalledWith(
      expect.stringMatching(/\/vasco\/chat\/stream$/),
      expect.objectContaining({ method: 'POST' }),
    );
    const question = { role: 'user', content: 'Plan?' };
    const visitorId = localStorage.getItem(VASCO_VISITOR_ID_KEY);
    expect(visitorId).toBeTruthy();
    expect(request()).toEqual({ visitorId, sessionId: null, messages: [question] });
    finish(reply(8));
    await screen.findByText('Save regularly.');
    expect(screen.getByText('8 free questions left')).toBeDefined();
    expect(screen.getByRole('link', { name: citation.title }).getAttribute('href')).toBe(
      citation.url,
    );
    expect(input().disabled).toBe(false);
    expect(localStorage.getItem(session)).toBe('s1');
    expect(JSON.parse(localStorage.getItem(history)!)).toMatchObject([
      question,
      { role: 'assistant', content: 'Save regularly.', citations: [citation] },
    ]);
    fireEvent.click(screen.getByTitle('Helpful'));
    fireEvent.click(screen.getByTitle('Not helpful'));
    expect(io.post).toHaveBeenCalledTimes(1);
    expect(io.post).toHaveBeenCalledWith('/vasco/feedback', {
      sessionId: 's1',
      messageContent: 'Save regularly.',
      rating: 'positive',
    });
  });

  it('resumes a saved session, sending only the dialogue, then clears on confirmation only', async () => {
    io.stream.mockResolvedValueOnce(reply(9)).mockResolvedValueOnce(reply(0));
    const view = openChat();
    const prompt = SUGGESTED_PROMPTS[1];
    fireEvent.click(screen.getAllByRole('button', { name: prompt })[1]);
    await screen.findByText('Save regularly.');
    view.unmount();
    openChat();
    expect(screen.getByText('Save regularly.')).toBeDefined();
    expect(screen.queryByText('Try asking')).toBeNull();
    ask('How often?');
    await screen.findByText('Free questions used');
    expect(request(1)).toEqual({
      visitorId: request().visitorId,
      sessionId: 's1',
      messages: [
        { role: 'user', content: prompt },
        { role: 'assistant', content: 'Save regularly.' },
        { role: 'user', content: 'How often?' },
      ],
    });
    expect(input().disabled).toBe(true);
    click(prompt);
    expect(io.stream).toHaveBeenCalledTimes(2);
    click('Clear');
    click('Cancel');
    expect(screen.getByText('How often?')).toBeDefined();
    click('Clear');
    click('Clear chat');
    expect(screen.getByText('Try asking')).toBeDefined();
    expect(input().disabled).toBe(false);
    expect(localStorage.getItem(session)).toBeNull();
    expect(localStorage.getItem(history)).toBeNull();
    expect(localStorage.getItem(VASCO_VISITOR_ID_KEY)).toBe(request().visitorId);
  });

  it('keeps chat usable when browser storage cannot be read, persisted or cleared', async () => {
    const blocked = () => {
      throw new Error('Storage unavailable');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    io.stream.mockResolvedValueOnce(reply());
    openChat();
    ask('Options?');
    await screen.findByText('Save regularly.');
    expect(request()).toMatchObject({ visitorId: 'anonymous', sessionId: null });
    click('Clear');
    click('Clear chat');
    expect(screen.queryByText('Options?')).toBeNull();
    expect(input().disabled).toBe(false);
  });

  it('discards an interrupted answer and allows a fresh question and anonymous feedback', async () => {
    io.stream
      .mockResolvedValueOnce(
        response([
          { type: 'chunk', content: 'Partial answer' },
          { type: 'error', message: 'Interrupted' },
        ]),
      )
      .mockResolvedValueOnce(
        response([{ type: 'chunk', content: 'Second answer' }, { type: 'done' }]),
      );
    io.post.mockRejectedValueOnce(new Error('Offline'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    openChat();
    fireEvent.click(screen.getAllByRole('button', { name: SUGGESTED_PROMPTS[0] })[0]);
    await screen.findByText('Interrupted');
    expect(screen.queryByText('Partial answer')).toBeNull();
    expect(io.error).toHaveBeenCalledWith('Interrupted');
    ask('Retry?');
    await screen.findByText('Second answer');
    expect(screen.queryByText('Interrupted')).toBeNull();
    fireEvent.click(screen.getByTitle('Not helpful'));
    await waitFor(() =>
      expect(log).toHaveBeenCalledWith('Failed to submit feedback:', expect.any(Error)),
    );
    expect(io.post).toHaveBeenCalledWith('/vasco/feedback', {
      sessionId: 'unknown',
      messageContent: 'Second answer',
      rating: 'negative',
    });
    expect(screen.getByText('Second answer')).toBeDefined();
  });

  it('offers adviser help on a quota rejection with no numeric balance', async () => {
    io.stream.mockResolvedValueOnce(
      Response.json({ limitReached: true, error: 'Try tomorrow' }, { status: 429 }),
    );
    openChat();
    ask('Limits?');
    await screen.findByText('Try tomorrow');
    expect(screen.getByText('0 left')).toBeDefined();
    expect(input().disabled).toBe(true);
    click('Get in Touch');
    expect(button('Request Callback').disabled).toBe(true);
  });

  it('requires contact fields, retains them after failure and accepts a retry without phone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    io.post.mockRejectedValueOnce(new Error('Unavailable'));
    openChat();
    click('Talk to an Adviser');
    const submit = button('Request Callback');
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form!);
    expect(io.post).not.toHaveBeenCalled();
    fillContact();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(io.error).toHaveBeenCalledWith('Failed to submit request. Please try again.'),
    );
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(button('Submitting').disabled).toBe(true);
    await screen.findByText('Request Submitted');
    expect(io.post).toHaveBeenLastCalledWith('/vasco/handoff', {
      sessionId: 'unknown',
      name: 'Sam Lee',
      email: 'sam@example.test',
      phone: undefined,
      topic: 'Tax',
      conversationSummary: '',
    });
    expect(io.success).toHaveBeenCalledTimes(1);
    click('Back to Chat');
    expect(screen.queryByText('Request Submitted')).toBeNull();
  });

  it('includes only the last five questions in the adviser summary', async () => {
    const timestamp = '2026-01-01T00:00:00Z';
    const messages = Array.from({ length: 6 }, (_, i) => ({
      role: 'user',
      content: 'Q' + i,
      timestamp,
    }));
    localStorage.setItem(session, 'saved');
    localStorage.setItem(
      history,
      JSON.stringify([...messages, { role: 'assistant', content: 'Advice', timestamp }]),
    );
    openChat();
    click('Get in Touch');
    fillContact();
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: ' 0123456789 ' } });
    click('Request Callback');
    await screen.findByText('Request Submitted');
    expect(io.post).toHaveBeenCalledWith(
      '/vasco/handoff',
      expect.objectContaining({
        sessionId: 'saved',
        phone: '0123456789',
        conversationSummary: 'Q1 | Q2 | Q3 | Q4 | Q5',
      }),
    );
  });

  it('wraps keyboard focus inside expanded chat, then restores the trigger and page scroll', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    openChat();
    const trigger = button('Expand chat');
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Ask Vasco chat' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    await waitFor(() => expect(document.activeElement).toBe(input()));
    const first = button('Clear');
    const last = screen.getByRole('link', { name: /Sign up for personalised/ });
    first.focus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe('');
  });

  it('suspends the chat focus trap while confirming a clear', () => {
    openChat();
    click('Expand chat');
    const dialog = screen.getByRole('dialog');
    expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(false);
    click('Clear');
    expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(true);
    fireEvent.keyDown(button('Cancel'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBe(dialog);
    click('Collapse chat');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
