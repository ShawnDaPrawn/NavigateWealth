/**
 * The Link in Bio tab: what each button sends to the server, and what the admin
 * sees when that fails. The API client is mocked, so nothing leaves the test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { CATEGORY_LABELS, QUICK_ADD_TEMPLATES, validateLinkForm } from '../linktree/linktreeModel';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { LinktreeTab } from '../LinktreeTab';

beforeEach(() => {
  vi.resetAllMocks();
  // Resolve with empty data so the component exits loading state and shows chrome.
  api.get.mockResolvedValue({ data: [] });
});

const news = {
  id: 'news',
  title: 'Newsletter',
  url: 'https://example.test/news',
  description: 'Every month',
  enabled: true,
  order: 0,
  clicks: 7,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
};
const book = { ...news, id: 'book', title: 'Book a call', order: 1, clicks: 5, enabled: false };
const settings = {
  title: 'Navigate Wealth',
  bio: 'Advice',
  theme: 'navy',
  showBranding: true,
  socialProfiles: { linkedin: 'https://linkedin.test/firm' },
};

/** The tab with two links and one social profile. */
async function openTab() {
  api.get.mockImplementation(async (path: string) => ({
    data: path.endsWith('/links') ? [book, news] : settings,
  }));
  render(<LinktreeTab />);
  await screen.findByText('Newsletter');
}
const press = (name: string | RegExp, inside = screen.getByRole('dialog')) =>
  fireEvent.click(within(inside).getByRole('button', { name }));

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('LinktreeTab', () => {
  it('renders without throwing', async () => {
    const { container } = render(<LinktreeTab />);
    await waitFor(() => {
      expect(api.get).toHaveBeenCalled();
    });
    expect(container).toBeTruthy();
  });

  it('shows the public page address and the empty state', async () => {
    render(<LinktreeTab />);
    await waitFor(() => {
      expect(screen.getByText('Your public link page:')).toBeTruthy();
      expect(screen.getByText('No links yet')).toBeTruthy();
    });
  });

  it('validates the add-link form inline before saving', async () => {
    render(<LinktreeTab />);
    await waitFor(() => expect(screen.getByText('No links yet')).toBeTruthy());
    fireEvent.click(screen.getAllByRole('button', { name: /^add link$/i })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('URL *'), { target: { value: 'not a url' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^add link$/i }));
    expect(await within(dialog).findByText('Add a title')).toBeTruthy();
    expect(
      within(dialog).getByText('Enter a full web address starting with https://'),
    ).toBeTruthy();
  });

  it('shows the Add Link and Copy URL buttons', async () => {
    render(<LinktreeTab />);
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /add link/i }).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /copy url/i })).toBeTruthy();
    });
  });
});

describe('LinktreeTab with links', () => {
  it('lists them in the order of the public page, with their clicks', async () => {
    await openTab();
    const titles = screen.getAllByText(/^(Newsletter|Book a call)$/).map((el) => el.textContent);
    expect(titles).toEqual(['Newsletter', 'Book a call']);
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('Hidden')).toBeTruthy();
    expect(screen.getByTitle('LinkedIn').getAttribute('href')).toBe('https://linkedin.test/firm');
  });

  it('sends an emptied description, so that the server takes the old one away', async () => {
    await openTab();
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' }).at(-2)!);
    const dialog = await screen.findByRole('dialog');
    const description = within(dialog).getByLabelText(/description/i);
    expect((description as HTMLTextAreaElement).value).toBe('Every month');
    fireEvent.change(description, { target: { value: '  ' } });
    press('Save changes');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Link updated'));
    const sent = { title: news.title, url: news.url, description: '', enabled: true };
    expect(api.put).toHaveBeenCalledWith('/linktree/links/news', sent);
    expect(api.get).toHaveBeenCalledTimes(4);
  });

  it('keeps the form open when saving fails', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Title *'), { target: { value: ' Podcast ' } });
    fireEvent.change(within(dialog).getByLabelText('URL *'), {
      target: { value: 'https://example.test/podcast' },
    });
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Visible on public page' }));
    press('Add link');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save link'));
    expect(api.post).toHaveBeenCalledWith('/linktree/links', {
      title: 'Podcast',
      url: 'https://example.test/podcast',
      description: '',
      enabled: false,
    });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Title *').value).toBe(' Podcast ');
  });

  it('deletes a link only after the question is answered', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Newsletter' }));
    press('Cancel', await screen.findByRole('alertdialog'));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Newsletter' }));
    press('Delete', await screen.findByRole('alertdialog'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Link deleted'));
    expect(api.delete).toHaveBeenCalledWith('/linktree/links/news');
  });

  it('shows, hides and moves a link', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('switch', { name: 'Show Book a call on the public page' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(4));
    expect(api.put).toHaveBeenCalledWith('/linktree/links/book', { enabled: true });
    expect(await screen.findByRole('button', { name: 'Move Newsletter up' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Move Book a call up' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(6));
    expect(api.put).toHaveBeenLastCalledWith('/linktree/reorder', { orderedIds: ['book', 'news'] });
  });

  describe('two moves in quick succession', () => {
    const podcast = { ...news, id: 'podcast', title: 'Podcast', order: 2 };
    const up = () => fireEvent.click(screen.getByRole('button', { name: 'Move Podcast up' }));
    const shown = () =>
      screen
        .getAllByRole('button', { name: /^Move .* up$/ })
        .map((button) => button.getAttribute('aria-label')?.slice(5, -3));
    const sent = () => api.put.mock.calls.map(([, body]) => body.orderedIds);

    /** A server that answers when the test says so, and stores each order it is given. */
    async function openSlowTab() {
      let stored = [news, book, podcast];
      const answers: Array<(fails?: Error) => void> = [];
      api.get.mockImplementation(async (path: string) => ({
        data: path.endsWith('/links') ? stored : settings,
      }));
      api.put.mockImplementation(
        (_path: string, { orderedIds }: { orderedIds: string[] }) =>
          new Promise<void>((resolve, reject) => {
            answers.push((fails) => {
              if (fails) return reject(fails);
              stored = stored.map((link) => ({ ...link, order: orderedIds.indexOf(link.id) }));
              resolve();
            });
          }),
      );
      render(<LinktreeTab />);
      await screen.findByText('Podcast');
      return async (call: number, fails?: Error) => {
        await waitFor(() => expect(answers).toHaveLength(call));
        await act(async () => answers[call - 1](fails));
      };
    }

    it('saves the second once the first is stored, so that the newest order is the last', async () => {
      const answer = await openSlowTab();
      up();
      up();
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);
      await waitFor(() => expect(sent()).toEqual([['news', 'podcast', 'book']]));

      await answer(1);
      await waitFor(() => expect(sent()).toHaveLength(2));
      expect(sent()[1]).toEqual(['podcast', 'news', 'book']);
      // The list is not read in between: it would put the first order back.
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);
      expect(api.get).toHaveBeenCalledTimes(2);

      await answer(2);
      await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(2));
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);
    });

    it('does not show a list that was read before the second move', async () => {
      const answer = await openSlowTab();
      let release: (value: unknown) => void = () => undefined;
      const slow = new Promise((resolve) => (release = resolve));
      up();
      await waitFor(() => expect(sent()).toHaveLength(1));
      api.get.mockReturnValueOnce(slow);
      await answer(1);
      await waitFor(() => expect(api.get).toHaveBeenCalledTimes(4));

      up();
      const older = [news, { ...podcast, order: 1 }, { ...book, order: 2 }];
      await act(async () => release({ data: older }));
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);

      await answer(2);
      await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(4));
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);
    });

    it('saves the second also when the first one failed', async () => {
      const answer = await openSlowTab();
      up();
      up();
      await answer(1, new Error('offline'));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to reorder'));
      await answer(2);
      await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(2));
      expect(shown()).toEqual(['Podcast', 'Newsletter', 'Book a call']);
      expect(toast.error).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ['toggle link', () => screen.getByRole('switch', { name: /^Show Newsletter/ })],
    ['reorder', () => screen.getByRole('button', { name: 'Move Newsletter down' })],
  ])('says so when it failed to %s', async (action, control) => {
    api.put.mockRejectedValue(new Error('offline'));
    await openTab();
    fireEvent.click(control());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(`Failed to ${action}`));
  });

  it('adds a ready-made link, and marks the ones that are there already', async () => {
    const [website, booking] = QUICK_ADD_TEMPLATES.filter((one) => one.category === 'website');
    api.get.mockResolvedValue({ data: [{ ...news, title: 'Home', url: website.url }] });
    render(<LinktreeTab />);
    await screen.findByText('Home');
    fireEvent.click(screen.getByRole('button', { name: 'Quick add' }));
    const dialog = await screen.findByRole('dialog');
    press(CATEGORY_LABELS.website);
    expect(within(dialog).getAllByText('Added')).toHaveLength(1);
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Add' })[0]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`Added "${booking.title}"`));
    const { icon: _icon, category: _category, ...link } = booking;
    expect(api.post).toHaveBeenCalledWith('/linktree/links', { ...link, enabled: true });
  });

  it('saves the page settings without the profiles that were taken away', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Page Title'), { target: { value: 'Advice' } });
    fireEvent.change(within(dialog).getByLabelText('Bio / Tagline'), { target: { value: 'Hi' } });
    press('Remove LinkedIn');
    fireEvent.change(within(dialog).getByLabelText('Instagram'), {
      target: { value: 'https://instagram.test/firm' },
    });
    press('Save Settings');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Settings saved'));
    expect(api.put).toHaveBeenCalledWith('/linktree/settings', {
      title: 'Advice',
      bio: 'Hi',
      theme: 'navy',
      socialProfiles: { instagram: 'https://instagram.test/firm' },
    });
  });

  it('says why the links could not be loaded, and tries again', async () => {
    api.get.mockRejectedValue(new Error('The server is busy'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<LinktreeTab />);
    expect(await screen.findByText('Unable to load your link page')).toBeTruthy();
    api.get.mockResolvedValue({ data: [] });
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('No links yet')).toBeTruthy();
  });

  it('copies the public address', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Copy URL' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Link copied to clipboard'));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/links`);
    vi.unstubAllGlobals();
  });
});

describe('validateLinkForm', () => {
  it('needs a title and a full web address', () => {
    expect(validateLinkForm('', '')).toEqual({
      title: 'Add a title',
      url: 'Enter a full web address starting with https://',
    });
    expect(validateLinkForm('Book', 'https://navigatewealth.co/book')).toEqual({});
    expect(validateLinkForm('Mail', 'mailto:info@example.com')).toEqual({});
  });
});
