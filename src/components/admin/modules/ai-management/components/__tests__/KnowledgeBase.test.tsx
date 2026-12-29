import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { KBEntry, KnowledgeIndexStatus } from '../../types';

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderKB(url = '/admin?module=ai-management&tab=knowledge') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <KnowledgeBase />
        <Search />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const hooks = vi.hoisted(() => ({
  entries: [] as KBEntry[] | undefined,
  entriesLoading: false,
  refetchEntries: vi.fn(),
  indexStatus: null as KnowledgeIndexStatus | null,
  updateMutate: vi.fn(),
  rebuildMutate: vi.fn(),
  refreshMutate: vi.fn(),
  uploadMutate: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { error: hooks.toastError, success: vi.fn() } }));

vi.mock('../../hooks', () => ({
  useKBEntries: () => ({
    data: hooks.entries,
    isLoading: hooks.entriesLoading,
    refetch: hooks.refetchEntries,
  }),
  useRagIndexStatus: () => ({ data: hooks.indexStatus, isLoading: false }),
  useTriggerReindex: () => ({ mutate: hooks.rebuildMutate, isPending: false }),
  useCreateKBEntry: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateKBEntry: () => ({ mutate: hooks.updateMutate, isPending: false }),
  useDeleteKBEntry: () => ({ mutate: vi.fn(), isPending: false }),
  useRefreshKBLink: () => ({ mutate: hooks.refreshMutate, isPending: false }),
  useCreateKBEntryInParts: () => ({ mutate: vi.fn(), isPending: false, progress: null }),
  useUploadToLibrary: () => ({ mutate: hooks.uploadMutate, isPending: false, progress: null }),
}));

vi.mock('../KBEntryPage', () => ({
  KBEntryPage: ({ entry, onClose }: { entry: KBEntry | null; onClose: () => void }) => (
    <div data-testid="kb-entry-page">
      {entry ? entry.title : 'new entry'}
      <button type="button" onClick={onClose}>
        Back to knowledge
      </button>
    </div>
  ),
}));

import { KnowledgeBase } from '../KnowledgeBase';

function entry(overrides: Partial<KBEntry> = {}): KBEntry {
  return {
    id: 'kb-1',
    title: 'TFSA annual limit',
    type: 'qa',
    status: 'active',
    content: '',
    question: 'How much can I put in a TFSA?',
    answer: 'R36,000 per year.',
    category: 'Tax Planning',
    tags: [],
    agentScope: 'all',
    priority: 5,
    createdBy: 'admin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function status(overrides: Partial<KnowledgeIndexStatus> = {}): KnowledgeIndexStatus {
  return {
    indexed: true,
    articles: [],
    kbEntries: [],
    totalChunks: 0,
    lastFullIndex: null,
    lastUpdated: '2026-01-02T00:00:00.000Z',
    publishedArticleCount: 0,
    activeKbCount: 0,
    pendingArticles: 0,
    pendingKbEntries: 0,
    staleSources: 0,
    ...overrides,
  };
}

beforeEach(() => {
  hooks.entries = [];
  hooks.entriesLoading = false;
  hooks.refetchEntries.mockReset();
  hooks.indexStatus = status();
  hooks.updateMutate.mockReset();
  hooks.rebuildMutate.mockReset();
  hooks.refreshMutate.mockReset();
  hooks.uploadMutate.mockReset();
  hooks.toastError.mockReset();
});

describe('KnowledgeBase (Knowledge tab)', () => {
  it('shows a linked page by its site, says when its last check failed, and refreshes it', () => {
    hooks.entries = [
      entry({
        id: 'kb-link',
        title: 'SARS income tax tables',
        type: 'link',
        question: undefined,
        answer: undefined,
        content: 'Taxable income | Rates of tax',
        sourceUrl: 'https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/',
        refreshIntervalDays: 30,
        lastFetchedAt: '2026-12-01T08:00:00.000Z',
        fetchStatus: 'error',
        fetchError: 'The site answered 503.',
      }),
    ];
    renderKB();

    const site = screen.getByRole('link', { name: /sars\.gov\.za/ });
    expect(site.getAttribute('href')).toContain('rates-of-tax-for-individuals');
    expect(site.getAttribute('target')).toBe('_blank');
    const failure = screen.getByText(/The previous copy is still in use/);
    expect(failure.textContent).toContain('Last check failed');
    expect(failure.textContent).toContain('The site answered 503.');

    const menu = screen.getByRole('button', { name: /more actions for sars income tax tables/i });
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    fireEvent.click(screen.getByRole('menuitem', { name: /refresh now/i }));
    expect(hooks.refreshMutate).toHaveBeenCalledWith('kb-link');
  });

  it('offers no refresh for an entry that is not a linked page', () => {
    hooks.entries = [entry()];
    renderKB();
    const menu = screen.getByRole('button', { name: /more actions for tfsa annual limit/i });
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getByRole('menuitem', { name: /preview/i })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: /refresh now/i })).toBeNull();
  });

  it('leads with what Vasco can draw on and offers a rebuild', () => {
    renderKB();
    expect(screen.getByText('What Vasco can draw on')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /rebuild index/i }));
    expect(hooks.rebuildMutate).toHaveBeenCalledTimes(1);
  });

  it('explains the empty state in plain words with a single call to action', () => {
    renderKB();
    expect(screen.getByText('No entries yet')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /add your first entry/i }));
    expect(screen.getByTestId('kb-entry-page').textContent).toContain('new entry');
    expect(screen.getByTestId('search').textContent).toContain('entry=new');
  });

  it('says that the entries are on their way, or could not be loaded, never that none match', () => {
    hooks.entries = undefined;
    hooks.entriesLoading = true;
    const { unmount } = renderKB();
    expect(screen.getByLabelText('Loading entries')).toBeDefined();
    expect(screen.queryByText('0 live')).toBeNull();
    unmount();
    hooks.entriesLoading = false;
    renderKB();
    expect(screen.getByRole('alert').textContent).toContain('Unable to load the entries');
    expect(screen.queryByText('No entries match these filters')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(hooks.refetchEntries).toHaveBeenCalled();
  });

  it('shows status counts on the segmented filter and filters by it', () => {
    hooks.entries = [
      entry(),
      entry({
        id: 'kb-2',
        title: 'Office hours',
        status: 'draft',
        type: 'snippet',
        content: '8–5',
      }),
    ];
    renderKB();

    const draftFilter = screen.getByRole('tab', { name: /^Draft/ });
    expect(draftFilter.textContent).toContain('1');
    fireEvent.mouseDown(draftFilter);
    fireEvent.click(draftFilter);
    expect(screen.getByTestId('search').textContent).toContain('status=draft');

    expect(screen.getByText('Office hours')).toBeDefined();
    expect(screen.queryByText('TFSA annual limit')).toBeNull();
    expect(screen.getByText(/1 entry match/)).toBeDefined();
  });

  it('each live entry has a Live switch that turns it into a draft', () => {
    hooks.entries = [entry()];
    renderKB();

    const toggle = screen.getByRole('switch', { name: /TFSA annual limit: available to Vasco/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);

    expect(hooks.updateMutate).toHaveBeenCalledWith({ id: 'kb-1', input: { status: 'draft' } });
  });

  it('archived entries have no Live switch', () => {
    hooks.entries = [entry({ status: 'archived' })];
    renderKB();
    expect(screen.queryByRole('switch')).toBeNull();
    // "Archived" appears on the status filter and again as the card's badge.
    expect(screen.getAllByText('Archived').length).toBeGreaterThan(1);
    expect(screen.getByRole('button', { name: /more actions for/i })).toBeDefined();
  });

  it('searches question text as well as titles', () => {
    hooks.entries = [
      entry(),
      entry({ id: 'kb-2', title: 'Something else', question: 'estate duty?' }),
    ];
    renderKB();

    fireEvent.change(screen.getByPlaceholderText(/search entries/i), {
      target: { value: 'estate' },
    });
    expect(screen.getByText('Something else')).toBeDefined();
    expect(screen.queryByText('TFSA annual limit')).toBeNull();
  });

  it('flags high importance and names the library on the card', () => {
    hooks.entries = [entry({ priority: 10, agentScope: ['vasco-authenticated', 'advice-engine'] })];
    renderKB();
    expect(screen.getByText(/Essential importance/)).toBeDefined();
    const card = screen.getByText('TFSA annual limit').closest('div');
    expect(within(card as HTMLElement).getByText('Advanced')).toBeDefined();
  });

  it('shows the three libraries with who each reaches and how much is live', () => {
    hooks.entries = [
      entry({ id: 'a', title: 'Fees', agentScope: 'all' }),
      entry({ id: 'b', title: 'Draft fees', agentScope: 'all', status: 'draft' }),
      entry({
        id: 'c',
        title: 'Estate strategy',
        agentScope: ['vasco-authenticated', 'advice-engine'],
      }),
      entry({ id: 'd', title: 'Onboarding steps', agentScope: ['advice-engine'] }),
    ];
    renderKB();
    const general = screen.getByRole('button', { name: /^General/ });
    expect(general.textContent).toContain('1 live · 1 not live');
    expect(general.textContent).toContain('Website, client portal and team');
    expect(screen.getByRole('button', { name: /^Advanced/ }).textContent).toContain('1 live');
    expect(screen.getByRole('button', { name: /^Team only/ }).textContent).toContain('Team');
  });

  it('choosing a library shows only what is in it, keeps it in the address, and clears again', () => {
    hooks.entries = [
      entry({ id: 'a', title: 'Fees', agentScope: 'all' }),
      entry({ id: 'd', title: 'Onboarding steps', agentScope: ['advice-engine'] }),
    ];
    renderKB();
    fireEvent.click(screen.getByRole('button', { name: /^Team only/ }));

    expect(screen.getByText('Onboarding steps')).toBeDefined();
    expect(screen.queryByText('Fees')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Team only library' })).toBeDefined();
    expect(screen.getByTestId('search').textContent).toContain('library=team');

    fireEvent.click(screen.getByRole('button', { name: /^Team only/ }));
    expect(screen.getByText('Fees')).toBeDefined();
    expect(screen.getByTestId('search').textContent).not.toContain('library=');
  });

  it('uploads Markdown into the library being viewed', () => {
    renderKB('/admin?module=ai-management&tab=knowledge&library=advanced');
    fireEvent.click(screen.getByRole('button', { name: 'Upload Markdown' }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog)
        .getByRole('radio', { name: /^Advanced/ })
        .getAttribute('aria-checked'),
    ).toBe('true');

    const file = new File(['# Retirement annuities\n\nHouse view.'], 'ra.md', {
      type: 'text/markdown',
    });
    fireEvent.change(within(dialog).getByLabelText('Markdown files'), {
      target: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload 1 file to Advanced' }));

    expect(hooks.uploadMutate).toHaveBeenCalledTimes(1);
    expect(hooks.uploadMutate.mock.calls[0][0]).toEqual({
      files: [file],
      library: 'advanced',
      status: 'active',
    });
  });

  it('keeps the status filter in the address', () => {
    hooks.entries = [entry(), entry({ id: 'kb-2', title: 'Office hours', status: 'draft' })];
    renderKB('/admin?module=ai-management&tab=knowledge&status=draft');
    expect(screen.getByRole('tab', { name: /^Draft/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('TFSA annual limit')).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByTestId('search').textContent).not.toContain('status=');
    expect(screen.getByText('TFSA annual limit')).toBeDefined();
  });

  it('opens New entry as a page with its own address, and goes back to the list', () => {
    hooks.entries = [entry()];
    renderKB();
    fireEvent.click(screen.getByRole('button', { name: /new entry/i }));
    expect(screen.getByTestId('kb-entry-page')).toBeDefined();
    expect(screen.queryByText('What Vasco can draw on')).toBeNull();
    expect(screen.getByTestId('search').textContent).toContain('entry=new');

    fireEvent.click(screen.getByRole('button', { name: 'Back to knowledge' }));
    expect(screen.getByText('What Vasco can draw on')).toBeDefined();
    expect(screen.getByTestId('search').textContent).not.toContain('entry=');
  });

  it('opens the entry named in the address for editing', () => {
    hooks.entries = [entry()];
    renderKB('/admin?module=ai-management&tab=knowledge&entry=kb-1');
    expect(screen.getByTestId('kb-entry-page').textContent).toContain('TFSA annual limit');
  });

  it('says so and shows the list when the address names an entry that does not exist', () => {
    hooks.entries = [entry()];
    renderKB('/admin?module=ai-management&tab=knowledge&entry=gone');
    expect(hooks.toastError).toHaveBeenCalledWith('Entry not found');
    expect(screen.queryByTestId('kb-entry-page')).toBeNull();
    expect(screen.getByTestId('search').textContent).not.toContain('entry=');
  });
});
