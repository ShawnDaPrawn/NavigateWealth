import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, takeKeyboardFrom, waitFor, within } from '@/test/utils';
import { toast } from 'sonner';
import { WillChatInterface } from '../WillChatInterface';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const pdf = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../willChat/willTextPdf', () => ({ generateTextPdf: pdf }));
beforeAll(() => {
  const original = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  return () => {
    HTMLElement.prototype.scrollTo = original;
  };
});
beforeEach(() => {
  vi.resetAllMocks();
});

const path = '/will-chat/sessions/s1';
const createdAt = '2026-01-01T10:00:00Z';
const session = { id: 's1', createdAt, willReady: false, status: 'active', messageCount: 2 };
const outputPack = {
  willDraft: 'Draft clauses',
  issueRegister: 'Check address',
  executionChecklist: 'Arrange witnesses',
  confirmationSummary: 'Family confirmed',
};
const select = (name: string) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const confirm = (name: string) =>
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));
function show(ready = false) {
  api.get
    .mockResolvedValueOnce({ configured: true })
    .mockResolvedValueOnce({ success: true, data: [{ ...session, willReady: ready }] });
  const saved = vi.fn();
  render(
    <WillChatInterface clientId="c1" clientName="Lee" onClose={vi.fn()} onWillSaved={saved} />,
  );
  return saved;
}

it('resumes privately, removes unsent replies and saves a completed interview only after confirmation', async () => {
  const saved = show();
  const prompt =
    'Private details. Are you ready to start helping me with my Last Will & Testament drafting?';
  const messages = [
    { role: 'user', content: prompt, timestamp: createdAt },
    { role: 'assistant', content: 'Choose an executor', timestamp: createdAt },
  ];
  api.get.mockResolvedValueOnce({ success: true, data: { ...session, messages } });
  api.post
    .mockResolvedValueOnce({ success: false, error: 'Please retry' })
    .mockResolvedValueOnce({
      success: true,
      data: { assistantReply: 'Recorded', willReady: true, outputPack },
    })
    .mockResolvedValueOnce({ success: false, error: 'Record locked' })
    .mockResolvedValueOnce({ success: true, data: { willId: 'w1' } });
  fireEvent.click(await screen.findByText('Resume'));
  await screen.findByText('Choose an executor');
  expect(screen.queryByText(/Private details/)).toBeNull();
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'First choice' } });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(api.post).not.toHaveBeenCalled();
  input.focus();
  fireEvent.keyDown(input, { key: 'Enter' });
  const { focus, restore } = takeKeyboardFrom(input);
  await screen.findByText('Please retry');
  expect(focus).toHaveBeenCalledOnce();
  restore();
  // It was not sent, so it is not part of the interview and stands in the box again.
  expect(screen.getByText('First choice')).toBe(input);
  fireEvent.change(input, { target: { value: '  Jo Example  ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText('Will Ready');
  expect(api.post).toHaveBeenLastCalledWith(path + '/send', { message: 'Jo Example' });
  select('Will');
  expect(screen.getByText(outputPack.willDraft)).toBeTruthy();
  select('Issues');
  expect(screen.getByText(outputPack.issueRegister)).toBeTruthy();
  select('Checklist');
  expect(screen.getByText(outputPack.executionChecklist)).toBeTruthy();
  expect(screen.getByText(outputPack.confirmationSummary)).toBeTruthy();
  click('PDF');
  expect(pdf).toHaveBeenCalledWith(outputPack.willDraft, 'Lee');
  click('Save Will');
  confirm('Cancel');
  expect(api.post).toHaveBeenCalledTimes(2);
  click('Save Will');
  confirm('Save Will');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Record locked'));
  expect(saved).not.toHaveBeenCalled();
  click('Save Will');
  confirm('Save Will');
  const done = await screen.findByRole<HTMLButtonElement>('button', { name: 'Saved' });
  expect(done.disabled).toBe(true);
  expect(api.post).toHaveBeenLastCalledWith(path + '/save');
  expect(saved).toHaveBeenCalledOnce();
});

it('returns from a completed will and refreshes the session list only after deletion succeeds', async () => {
  show(true);
  const data = { messages: [], willReady: true, outputPack: { willDraft: 'Draft clauses' } };
  api.get
    .mockResolvedValueOnce({ success: true, data })
    .mockResolvedValueOnce({ success: true, data: [session] })
    .mockResolvedValueOnce({ success: true, data: [] });
  api.delete
    .mockResolvedValueOnce({ success: false, error: 'Protected' })
    .mockResolvedValueOnce({ success: true });
  fireEvent.click(await screen.findByText('View'));
  await screen.findByText('Will Ready');
  select('Issues');
  expect(screen.getByText('No issues or risks identified.')).toBeTruthy();
  select('Checklist');
  expect(screen.queryByText('Client Confirmation Summary')).toBeNull();
  click('Sessions');
  await screen.findByText('In Progress');
  click('Delete this interview');
  confirm('Delete Session');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Protected'));
  expect(screen.getByText('Previous Sessions')).toBeTruthy();
  click('Delete this interview');
  confirm('Delete Session');
  await waitFor(() => expect(screen.queryByText('Previous Sessions')).toBeNull());
  expect(api.delete).toHaveBeenLastCalledWith(path);
  expect(api.get).toHaveBeenLastCalledWith('/will-chat/sessions/client/c1');
});

it('says when the earlier interviews could not be loaded, and does not call the service unset', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockReset();
  api.get
    .mockRejectedValueOnce(new Error('no connection'))
    .mockRejectedValueOnce(new Error('no connection'))
    .mockResolvedValueOnce({ success: true, data: [session] });
  render(<WillChatInterface clientId="c1" clientName="Lee" onClose={vi.fn()} />);
  await screen.findByText('Unable to load the earlier interviews');
  expect(screen.queryByText(/API key is not configured/)).toBeNull();
  click('Try again');
  await screen.findByText('Resume');
  expect(screen.queryByText('Unable to load the earlier interviews')).toBeNull();
});

it('saves the next interview and a later version of the same will too', async () => {
  show(true);
  const ready = { success: true, data: { messages: [], willReady: true, outputPack } };
  const sessions = { success: true, data: [{ ...session, willReady: true }] };
  api.get.mockResolvedValueOnce(ready).mockResolvedValueOnce(sessions).mockResolvedValueOnce(ready);
  api.post.mockResolvedValueOnce({ success: true, data: { willId: 'w1' } }).mockResolvedValueOnce({
    success: true,
    data: { assistantReply: 'Changed', willReady: true, outputPack },
  });
  fireEvent.click(await screen.findByText('View'));
  await screen.findByText('Will Ready');
  click('Save Will');
  confirm('Save Will');
  await screen.findByRole('button', { name: 'Saved' });

  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Another executor' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByRole('button', { name: 'Save Will' });

  api.post.mockResolvedValueOnce({ success: true, data: { willId: 'w2' } });
  click('Save Will');
  confirm('Save Will');
  await screen.findByRole('button', { name: 'Saved' });
  click('Sessions');
  fireEvent.click(await screen.findByText('View'));
  await screen.findByRole('button', { name: 'Save Will' });
});

it('says that a PDF is there only once it is', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  show(true);
  api.get.mockResolvedValueOnce({
    success: true,
    data: { messages: [], willReady: true, outputPack },
  });
  pdf.mockRejectedValueOnce(new Error('No space')).mockResolvedValueOnce(undefined);
  fireEvent.click(await screen.findByText('View'));
  await screen.findByText('Will Ready');
  click('PDF');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to generate PDF'));
  expect(toast.success).not.toHaveBeenCalled();
  click('PDF');
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('PDF downloaded'));
});
