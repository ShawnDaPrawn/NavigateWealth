/**
 * The client's needs analysis form keeps what they type. The page says "Your
 * progress is saved as you go. You can leave and return anytime to finish":
 * these tests hold it to that, with the real forms and only the intake API
 * replaced. A save replaces everything the server holds for the form.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import type { FnaIntakeDomain, FnaIntakeSession } from '@/services/fna-intake-api';

const api = vi.hoisted(() => ({
  getIntakeDraft: vi.fn(),
  saveIntakeDraft: vi.fn(),
  submitIntakeSession: vi.fn(),
}));
vi.mock('@/services/fna-intake-api', async (original) => ({
  ...(await original<typeof import('@/services/fna-intake-api')>()),
  ...api,
}));
// Staff may have the forms filled in from the client's record; a client is refused.
const prefill = vi.hoisted(() => ({ resolveFormPrefill: vi.fn(), logPrefillAudit: vi.fn() }));
vi.mock('@/services/form-prefill-api', () => prefill);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClientFNAIntakeWizard } from '../ClientFNAIntakeWizard';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

const session = (domain: FnaIntakeDomain, inputs: object, extra: object = {}) =>
  ({
    id: 'session-1',
    clientId: 'client-1',
    domain,
    status: 'client_draft',
    inputs,
    ...extra,
  }) as unknown as FnaIntakeSession;

const onComplete = vi.fn();
const onCancel = vi.fn();
function open(domain: FnaIntakeDomain, props: { readOnly?: boolean } = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ClientFNAIntakeWizard
        clientId="client-1"
        domain={domain}
        onComplete={onComplete}
        onCancel={onCancel}
        {...props}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getIntakeDraft.mockResolvedValue(null);
  api.saveIntakeDraft.mockImplementation(async (_client, domain, inputs) =>
    session(domain, inputs),
  );
  api.submitIntakeSession.mockResolvedValue({});
  prefill.resolveFormPrefill.mockRejectedValue(new Error('Unauthorized access to client intake'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The box under a label; these forms draw the label above it. */
const box = async (label: string) =>
  within((await screen.findByText(label)).parentElement!).getByRole('textbox') as HTMLInputElement;
async function type(label: string, value: string) {
  fireEvent.change(await box(label), { target: { value } });
}
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
/** Everything saved so far, oldest first. */
const saves = () => api.saveIntakeDraft.mock.calls.map(([, , inputs]) => inputs);
/** Gives a save that should not happen the time to happen. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('opening the form', () => {
  it('shows the saved answers', async () => {
    api.getIntakeDraft.mockResolvedValue(session('estate', { planningNotes: 'Two properties' }));
    open('estate');
    expect((await box('Additional notes')).value).toBe('Two properties');
    expect(api.getIntakeDraft).toHaveBeenCalledWith('client-1', 'estate');
  });

  it('never offers an empty form when the saved answers could not be loaded', async () => {
    api.getIntakeDraft.mockRejectedValueOnce(new Error('Network down'));
    open('estate');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not load your saved answers/i);
    // Saving an empty form here would replace everything typed before.
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();

    api.getIntakeDraft.mockResolvedValue(session('estate', { planningNotes: 'Two properties' }));
    await press('Try again');
    expect((await box('Additional notes')).value).toBe('Two properties');
    expect(api.saveIntakeDraft).not.toHaveBeenCalled();
  });

  it('says what the adviser asked for', async () => {
    api.getIntakeDraft.mockResolvedValue(
      session('estate', {}, { requestInfoAt: '2026-12-01T08:00:00Z' }),
    );
    open('estate');
    expect(await screen.findByText(/your adviser needs more information/i)).toBeTruthy();
  });

  it('shows submitted answers without a way to change them', async () => {
    api.getIntakeDraft.mockResolvedValue(session('estate', { note: 'x' }, { status: 'submitted' }));
    open('estate');
    expect(await screen.findByText('Estate planning discovery')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /continue/i })).toBeNull();
  });
});

describe('leaving the form', () => {
  it('"Continue later" keeps what was typed', async () => {
    open('estate');
    await type('Additional notes', 'My sister is my executor');
    await press('Continue later');
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(saves()).toEqual([
      expect.objectContaining({ planningNotes: 'My sister is my executor' }),
    ]);
  });

  it('"Continue later" stays on the form, answers and all, when they cannot be saved', async () => {
    api.saveIntakeDraft.mockRejectedValueOnce(new Error('Please try again in a minute'));
    open('estate');
    await type('Additional notes', 'My sister is my executor');
    await press('Continue later');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Please try again in a minute'));
    expect(onCancel).not.toHaveBeenCalled();
    expect((await box('Additional notes')).value).toBe('My sister is my executor');
  });

  it('"Continue later" waits for a save on its way, and tries again when it fails', async () => {
    let fail = () => {};
    api.saveIntakeDraft.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = () => reject(new Error('Network down')))),
    );
    open('estate');
    await type('Additional notes', 'A trust');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(saves()).toHaveLength(1));
    await press('Continue later');
    await settle();
    expect(onCancel).not.toHaveBeenCalled();

    await act(async () => fail());
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(saves()).toHaveLength(2);
    expect(saves()[1]).toMatchObject({ planningNotes: 'A trust' });
  });

  // Opening a form and leaving it must not start a draft: the adviser would
  // see an analysis in progress that the client never began.
  const DOMAINS: FnaIntakeDomain[] = [
    'risk',
    'medical',
    'retirement',
    'investment',
    'tax',
    'estate',
  ];
  it.each(DOMAINS)('leaving the %s form untouched saves nothing', async (domain) => {
    const first = open(domain);
    await screen.findAllByRole('textbox');
    await press('Continue later');
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    first.unmount();
    // The same with answers that were saved before.
    api.getIntakeDraft.mockResolvedValue(session(domain, { currentAge: 40, planningNotes: 'x' }));
    const again = open(domain);
    await screen.findAllByRole('textbox');
    again.unmount();
    await settle();
    expect(api.saveIntakeDraft).not.toHaveBeenCalled();
    // Nor did it ask for what only staff may read, and show the refusal.
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each<[FnaIntakeDomain, string, string, object]>([
    ['estate', 'Additional notes', 'A trust', { planningNotes: 'A trust' }],
    ['investment', 'Anything else we should know?', 'A trust', { planningNotes: 'A trust' }],
    ['tax', 'Medical Scheme Members', '4', { medicalSchemeMembers: 4 }],
  ])('going to another page keeps the %s answers', async (domain, label, value, kept) => {
    const { unmount } = open(domain);
    await type(label, value);
    unmount();
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining(kept)]));
  });

  it('switching to another app keeps the answers, once', async () => {
    open('estate');
    await type('Additional notes', 'A trust');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(document, new Event('visibilitychange'));
    await settle();
    expect(saves()).toEqual([expect.objectContaining({ planningNotes: 'A trust' })]);
  });

  it('keeps the answers while the client goes on working', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open('estate');
    await type('Additional notes', 'A trust');
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(saves()).toEqual([expect.objectContaining({ planningNotes: 'A trust' })]);
  });

  it('saves nothing more once the answers were saved, or sent', async () => {
    const { unmount } = open('estate');
    await type('Additional notes', 'A trust');
    await press('Save draft');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Progress saved'));
    unmount();
    await settle();
    expect(saves()).toHaveLength(1);
  });
});

describe('saving while the client types on', () => {
  it('leaves what was typed in the meantime alone', async () => {
    let arrive = () => {};
    api.saveIntakeDraft.mockImplementationOnce(
      (_client, domain, inputs) =>
        new Promise((resolve) => (arrive = () => resolve(session(domain, inputs)))),
    );
    api.getIntakeDraft.mockResolvedValue(session('risk', { currentAge: 40, spouseFullName: '' }));
    open('risk');
    const age = (await screen.findByLabelText(/current age/i)) as HTMLInputElement;
    fireEvent.change(age, { target: { value: '41' } });
    await press('Save progress');
    fireEvent.change(age, { target: { value: '42' } });
    await act(async () => arrive());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Progress saved'));
    expect((screen.getByLabelText(/current age/i) as HTMLInputElement).value).toBe('42');
  });

  it('sends one save after the other, so an older one cannot land last', async () => {
    const arrivals: Array<() => void> = [];
    api.saveIntakeDraft.mockImplementation(
      (_client, domain, inputs) =>
        new Promise((resolve) => arrivals.push(() => resolve(session(domain, inputs)))),
    );
    open('estate');
    await type('Additional notes', 'First');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(saves()).toHaveLength(1));
    await type('Additional notes', 'Second');
    await press('Continue');
    await settle();
    expect(saves()).toHaveLength(1);
    await act(async () => arrivals[0]!());
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1]).toMatchObject({ planningNotes: 'Second' });
  });
});

describe('sending the answers to the adviser', () => {
  /** Agrees to the consent text, which sends the answers. */
  async function consent() {
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit for review' }));
  }

  it('saves them, asks for consent, submits that session and closes', async () => {
    const { unmount } = open('estate');
    await type('Additional notes', 'A trust');
    await press('Continue');
    await consent();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(saves()).toEqual([expect.objectContaining({ planningNotes: 'A trust' })]);
    expect(api.submitIntakeSession).toHaveBeenCalledWith('session-1');
    unmount();
    await settle();
    expect(saves()).toHaveLength(1);
  });

  it('does not ask for consent when the answers could not be saved', async () => {
    api.saveIntakeDraft.mockRejectedValueOnce(new Error('Too many saves'));
    open('estate');
    await press('Continue');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too many saves'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says why sending failed and can be tried again', async () => {
    api.submitIntakeSession.mockRejectedValueOnce(new Error('Already submitted today'));
    open('estate');
    await press('Continue');
    await consent();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Already submitted today'));
    expect(onComplete).not.toHaveBeenCalled();
    await consent();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it('keeps the retirement answers in one shape, saved or continued', async () => {
    api.getIntakeDraft.mockResolvedValue(
      session('retirement', {
        currentAge: 40,
        retirementAge: 65,
        currentGrossMonthlyIncome: 50000,
        currentMonthlyIncome: 38000,
      }),
    );
    open('retirement');
    await press('Save progress');
    await waitFor(() => expect(saves()).toHaveLength(1));
    await press('Continue to submit');
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[0]).toEqual(saves()[1]);
    expect(saves()[0]).toMatchObject({ currentAge: 40, assumptions: expect.any(Object) });
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});
