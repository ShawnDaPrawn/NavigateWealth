/**
 * A newsletter is sent, tested, scheduled and published as it is stored. A title corrected
 * in the form but not saved used to stay behind without a word: "Send now" went out with
 * the older wording, and the correction was gone once the page was left.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  asksBeforeClosing,
  cleanup,
  fireEvent,
  renderWithQueryClient,
  screen,
  waitFor,
  within,
} from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { newsletterStudioApi } from '../../api';
import { useStudioCampaign } from '../../hooks/useNewsletterStudio';
import type { NewsletterCampaign } from '../../types';
import { NewsletterDetail } from '../NewsletterDetail';

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'staff-1', email: 'thandi@example.test' } }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../api', () => ({
  newsletterStudioApi: {
    getCampaign: vi.fn(),
    getLists: vi.fn(async () => []),
    getDashboard: vi.fn(async () => ({ processor: null })),
    updateCampaign: vi.fn(),
    sendTest: vi.fn(async () => [{ email: 'thandi@example.test', ok: true }]),
  },
}));
const api = vi.mocked(newsletterStudioApi);

const stored = {
  id: 'c1',
  title: 'September isue',
  description: 'What mattered.',
  fromName: 'Navigate Wealth',
  listIds: ['sys_newsletter_contacts'],
  listNames: ['Newsletter Contacts'],
  pdf: { storagePath: 'c1/x.pdf', fileName: 'x.pdf', sizeBytes: 100, uploadedAt: '2026-09-01' },
  source: 'admin',
  issueMonth: '2026-09',
  status: 'draft',
  recipientCount: 0,
} as unknown as NewsletterCampaign;

function Page() {
  const { data } = useStudioCampaign('c1');
  return data ? (
    <NewsletterDetail
      campaign={data}
      caps={{ create: true, send: true, delete: true }}
      onDeleted={vi.fn()}
    />
  ) : null;
}

beforeEach(async () => {
  api.getCampaign.mockResolvedValue(stored);
  api.updateCampaign.mockImplementation(async (_id, patch) => {
    const saved = { ...stored, ...patch } as NewsletterCampaign;
    api.getCampaign.mockResolvedValue(saved);
    return saved;
  });
  renderWithQueryClient(<Page />, { wrapper: DataRouter });
  await screen.findByLabelText('Title');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const title = () => screen.getByLabelText<HTMLInputElement>('Title');
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const GOES_OUT = ['Send now', 'Send myself a test', 'Schedule', 'Publish on the website'];
const canGoOut = () => GOES_OUT.filter((name) => !button(name).disabled);

it('goes out only once a correction is saved', async () => {
  expect(canGoOut()).toEqual(GOES_OUT);
  fireEvent.change(title(), { target: { value: 'September issue' } });
  expect(canGoOut()).toEqual([]);
  expect(screen.getByText('Save your changes first')).toBeTruthy();

  fireEvent.click(button('Save changes'));
  await waitFor(() => expect(canGoOut()).toEqual(GOES_OUT));
  expect(api.updateCampaign).toHaveBeenCalledWith('c1', {
    title: 'September issue',
    description: 'What mattered.',
    listIds: ['sys_newsletter_contacts'],
  });
  expect(title().value).toBe('September issue');
  expect(screen.queryByText('Save your changes first')).toBeNull();
});

it('asks before a correction is left behind, and not without one', async () => {
  expect(asksBeforeClosing()).toBe(false);
  fireEvent.change(title(), { target: { value: 'September issue' } });
  expect(asksBeforeClosing()).toBe(true);
  fireEvent.click(button('Discard changes'));
  expect(title().value).toBe('September isue');
  expect(asksBeforeClosing()).toBe(false);
});

it('keeps what is typed while the save is under way', async () => {
  let answer = (_campaign: NewsletterCampaign) => {};
  api.updateCampaign.mockImplementationOnce(
    () => new Promise((resolve) => (answer = resolve as typeof answer)),
  );
  fireEvent.change(title(), { target: { value: 'September issue' } });
  fireEvent.click(button('Save changes'));
  await waitFor(() => expect(api.updateCampaign).toHaveBeenCalled());
  fireEvent.change(title(), { target: { value: 'The September issue' } });
  api.getCampaign.mockResolvedValue({ ...stored, title: 'September issue' });
  await act(async () => answer({ ...stored, title: 'September issue' }));
  expect(title().value).toBe('The September issue');
  expect(canGoOut()).toEqual([]);
});

it('offers the address of whoever is signed in for the test', async () => {
  fireEvent.click(button('Send myself a test'));
  const window = within(await screen.findByRole('dialog'));
  expect(window.getByLabelText<HTMLInputElement>('Send to').value).toBe('thandi@example.test');
  fireEvent.click(window.getByRole('button', { name: 'Send test' }));
  await waitFor(() => expect(api.sendTest).toHaveBeenCalledWith('c1', ['thandi@example.test']));
});
