import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { ConsultationModal } from '../ConsultationModal';
import { GetQuoteModal } from '../GetQuoteModal';
import { PolicyDetailModal } from '../PolicyDetailModal';

const { post, session } = vi.hoisted(() => ({ post: vi.fn(), session: vi.fn() }));
vi.mock('../../../utils/api/client', () => ({ api: { post } }));
vi.mock('../../../utils/supabase/info', () => ({ projectId: 'example', publicAnonKey: 'anon' }));
vi.mock('../../../utils/supabase/client', () => ({
  getSupabaseClient: () => ({ auth: { getSession: session } }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('motion/react', () => {
  const content = ({ children }: { children: ReactNode }) => <>{children}</>;
  return { AnimatePresence: content, motion: { div: content } };
});

const click = (text: string | RegExp) => fireEvent.click(screen.getByText(text));
const input = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(label), { target: { value } });
const close = vi.fn();
const load = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', load.mockReset());
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'open').mockReturnValue(null);
  post.mockReset().mockResolvedValue({ success: true });
  session.mockReset().mockResolvedValue({ data: { session: { access_token: 'test-session' } } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(['Provider One', 'No Preference'])(
  'checks quote inputs and sends the chosen provider (%s) on retry',
  async (provider) => {
    render(
      <GetQuoteModal
        isOpen
        onClose={close}
        productName="Life cover"
        providers={[{ id: 'p1', name: 'Provider One', logo: 'data:,' }]}
      />,
    );
    click('Next');
    for (const label of ['First name', 'Last name', 'Email', 'Phone number'])
      expect(screen.getByText(label + ' is required')).toBeTruthy();
    input(/first name/, ' Kim ');
    input(/last name/, ' Example ');
    input(/email address/, 'invalid');
    input(/phone number/, '123');
    click('Next');
    expect(screen.getByText('Email is invalid')).toBeTruthy();
    expect(screen.getByText(/at least 7 digits/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    input(/email address/, 'kim@example.test');
    input(/phone number/, '+27 12 345 6789');
    click('Next');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    click('Next');
    click('Previous');
    click('Next');
    click(provider);
    post.mockRejectedValueOnce(new Error('Unable to save quote'));
    click('Submit Request');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unable to save quote'));
    expect(close).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/quote-request/submit',
      {
        firstName: 'Kim',
        lastName: 'Example',
        email: 'kim@example.test',
        phone: '+27 12 345 6789',
        preferredProvider: provider,
        coverage: 1050000,
        productName: 'Life cover',
        website: '',
      },
      { retryTransientFailures: false },
    );
    click('Submit Request');
    fireEvent.click(await screen.findByText('Finish'));
    expect(close).toHaveBeenCalledOnce();
    expect((screen.getByPlaceholderText(/first name/) as HTMLInputElement).value).toBe('');
  },
);

it('books an eligible SAST slot and allows the applicant to correct a blocked email', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-01-05T10:00:00Z'));
  render(<ConsultationModal open onOpenChange={close} />);
  const proceed = () => click('Continue');
  const blocked = () =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
  click('Telephonic Meeting');
  proceed();
  blocked();
  expect(screen.getByText('6').closest('button')?.disabled).toBe(true);
  click('8');
  proceed();
  blocked();
  click('2:30 PM');
  proceed();
  blocked();
  input('e.g. John Smith', 'Kim Example');
  input(/john@example/, 'kim@sub.test.com');
  input(/345 6789/, '0123456789');
  input(/Tell us/, 'Review cover');
  proceed();
  click('Confirm Booking');
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('sub.test.com'));
  expect(post).not.toHaveBeenCalled();
  click('Back');
  input(/john@example/, 'kim@example.test');
  proceed();
  post.mockRejectedValueOnce(new Error('Slot unavailable'));
  click('Confirm Booking');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Slot unavailable'));
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/consultation/request',
    expect.objectContaining({
      meetingType: 'telephonic',
      name: 'Kim Example',
      phone: '0123456789',
      email: 'kim@example.test',
      additionalNotes: 'Review cover',
      preferredDate1: '2026-01-08',
      preferredTime1: '14:30',
    }),
    { retryTransientFailures: false },
  );
  post.mockResolvedValueOnce({ success: true, emailsSent: { acknowledgment: false } });
  click('Confirm Booking');
  expect(await screen.findByText('2:30 PM (SAST)')).toBeTruthy();
  expect(screen.getByText(/request but couldn't send a confirmation to/).textContent).toContain(
    'kim@example.test',
  );
  fireEvent.click(await screen.findByText('Done'));
  expect(close).toHaveBeenCalledWith(false);
});

const file = {
  fileName: 'cover.pdf',
  fileSize: 2048,
  mimeType: 'application/pdf',
  documentType: 'policy_schedule',
  uploadDate: '2026-01-01',
};
function documents(record: Record<string, unknown>) {
  render(
    <PolicyDetailModal
      isOpen
      onClose={close}
      providerName="Old Mutual"
      categoryName="Risk"
      fields={[]}
      policyRecord={record}
    />,
  );
  click('Documents');
}
it('indicates missing attachments and keeps download unavailable', () => {
  documents({});
  expect(screen.getByText('No Documents Attached')).toBeTruthy();
  expect(screen.queryByText('Download')).toBeNull();
});
it('requires the policy and client references before asking for a document', () => {
  documents({ document: file });
  click('Download');
  expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/missing policy/));
  expect(session).not.toHaveBeenCalled();
});

it('opens only a successful document response, using the active session on each attempt', async () => {
  const tab = { opener: window, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  const open = vi.mocked(window.open).mockReturnValue(tab as unknown as Window);
  documents({ id: 'p1', clientId: 'c1', document: file });
  expect(screen.getByText('Policy Schedule')).toBeTruthy();
  expect(screen.getByText('2.0 KB')).toBeTruthy();
  const url = 'https://example.test/cover';
  load
    .mockResolvedValueOnce(new Response('Unavailable', { status: 403 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ url }));
  for (const attempt of [1, 2]) {
    click('Download');
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(attempt));
    expect(toast.error).toHaveBeenLastCalledWith(
      expect.stringMatching(/Unable to download document/),
    );
    expect(tab.close).toHaveBeenCalledTimes(attempt);
  }
  expect(tab.location.replace).not.toHaveBeenCalled();
  click('Download');
  // With the press itself: a browser may block a tab opened after the answer.
  expect(open).toHaveBeenCalledTimes(3);
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledExactlyOnceWith(url));
  expect(session).toHaveBeenCalledTimes(3);
  expect(load).toHaveBeenLastCalledWith(
    expect.stringContaining('/policy-documents/download?policyId=p1&clientId=c1'),
    { headers: { Authorization: 'Bearer test-session' } },
  );
});
