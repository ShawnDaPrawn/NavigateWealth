import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { AutoContentPanel } from '../AutoContentPanel';

const api = vi.hoisted(() => ({
  getConfigs: vi.fn(),
  updateConfig: vi.fn(),
  triggerPipeline: vi.fn(),
  triggerAll: vi.fn(),
  getRunHistory: vi.fn(),
  getCalendarEvents: vi.fn(),
  getContentSources: vi.fn(),
  triggerSource: vi.fn(),
  addContentSource: vi.fn(),
  updateContentSource: vi.fn(),
  discoverFeeds: vi.fn(),
}));
vi.mock('../../api', () => ({ PublicationsAPI: { AutoContent: api } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

const id = 'market_commentary';
const config = {
  id,
  name: 'Markets',
  description: 'Market updates',
  enabled: true,
  scheduleIntervalHours: 168,
};
const generated = vi.fn();
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const click = (label: string) => fireEvent.click(screen.getByText(label));
const feed = { title: 'Money weekly', url: 'https://finance.example.test/feed', type: 'rss' };
const source = {
  id: 'rss1',
  name: feed.title,
  url: feed.url,
  pipelines: [id],
  filterKeywords: ['tax'],
  isActive: true,
};

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.getConfigs.mockResolvedValue([
    config,
    { id: 'calendar_content', name: 'Seasonal', enabled: false },
  ]);
  api.getContentSources.mockResolvedValue([]);
  api.getRunHistory.mockResolvedValue([]);
});
async function open() {
  render(<AutoContentPanel categories={[]} onArticlesGenerated={generated} />);
  await screen.findByText('Market updates');
  await screen.findByText('Add Source');
}

it('only applies automatic publication and scheduling changes after confirmation', async () => {
  await open();
  click(config.description);
  await screen.findByText(/No runs yet/);
  const publish = screen.getByRole('switch');
  const schedule = screen.getByRole<HTMLSelectElement>('combobox');
  expect(schedule.selectedOptions[0].textContent).toBe('Every week');
  api.updateConfig.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(publish);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to update auto-publish setting'),
  );
  expect(publish.getAttribute('aria-checked')).toBe('false');
  for (const autoPublish of [true, false]) {
    fireEvent.click(publish);
    await waitFor(() => expect(publish.getAttribute('aria-checked')).toBe(String(autoPublish)));
    expect(api.updateConfig).toHaveBeenLastCalledWith(id, { autoPublish });
  }
  for (const hours of [24, 6, 48, 336, 0]) {
    change(schedule, String(hours));
    await waitFor(() => expect(schedule.value).toBe(String(hours)));
    expect(api.updateConfig).toHaveBeenLastCalledWith(id, { scheduleIntervalHours: hours });
  }
  api.updateConfig.mockResolvedValueOnce({ ...config, enabled: false });
  fireEvent.click(screen.getByTitle('Disable pipeline'));
  expect(
    (await screen.findByRole<HTMLButtonElement>('button', { name: 'Run All (0)' })).disabled,
  ).toBe(true);
  expect(api.triggerAll).not.toHaveBeenCalled();
});

it.each([
  ['success', 2, 'success'],
  ['partial', 1, 'success'],
  ['skipped', 0, 'info'],
  ['error', 0, 'error'],
] as const)(
  'reports a %s result and reloads the run history',
  async (status, articlesGenerated, notice) => {
    const result = {
      pipelineId: id,
      status,
      articlesGenerated,
      summary: 'Provider report',
      errors: status === 'error' ? ['Feed unavailable'] : [],
      durationMs: 2500,
    };
    api.triggerPipeline.mockResolvedValue(result);
    api.getRunHistory
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { ...result, id: 'run', summary: 'Recent update', completedAt: '2026-04-02' },
      ]);
    await open();
    click(config.description);
    await screen.findByText(/No runs yet/);
    fireEvent.click(screen.getAllByText('Run Now')[0]);
    await screen.findByText('Recent update');
    expect(api.triggerPipeline).toHaveBeenCalledWith(id);
    expect(api.getRunHistory).toHaveBeenLastCalledWith(id, 10);
    expect(screen.getAllByText('2.5s')).toHaveLength(2);
    expect(Boolean(screen.queryByText('Feed unavailable'))).toBe(status === 'error');
    expect(generated).toHaveBeenCalledTimes(articlesGenerated ? 1 : 0);
    expect(toast[notice]).toHaveBeenCalledOnce();
    click(config.description);
    expect(screen.queryByText('Provider report')).toBeNull();
  },
);

it('totals successful runs and loads calendar details only on demand', async () => {
  api.triggerAll
    .mockResolvedValueOnce([{ articlesGenerated: 1 }, { articlesGenerated: 2 }])
    .mockResolvedValueOnce([]);
  api.getCalendarEvents.mockResolvedValue([
    {
      id: 1,
      name: 'Tax year end',
      day: 28,
      month: 2,
      isActive: true,
      recurring: true,
      lastGeneratedYear: 2025,
    },
    { id: 2, name: 'Budget', day: 1, month: 3 },
  ]);
  await open();
  click('Run All (1)');
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('3 draft article(s) generated across 2 pipeline(s)'),
  );
  click('Run All (1)');
  await waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
  expect(generated).toHaveBeenCalledOnce();
  expect(api.getCalendarEvents).not.toHaveBeenCalled();
  click('Financial Calendar');
  await screen.findByText('Tax year end');
  for (const term of ['Annual', 'Once', 'Generated 2025'])
    expect(screen.getByText(term)).toBeTruthy();
});

it('says what failed instead of calling a failed run a quiet one', async () => {
  const failed = {
    status: 'error',
    articlesGenerated: 0,
    summary: 'No news could be read from the feeds',
    errors: [],
  };
  api.triggerAll.mockResolvedValue([{ status: 'skipped', articlesGenerated: 0 }, failed]);
  api.getContentSources.mockResolvedValue([source]);
  api.triggerSource.mockResolvedValue({ totalGenerated: 0, results: [failed] });
  await open();
  click('Run All (1)');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(failed.summary));
  fireEvent.click(await screen.findByTitle('Trigger article generation'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  expect(toast.info).not.toHaveBeenCalled();
});

it('validates a new source and saves the selected RSS URL and trimmed keywords', async () => {
  api.discoverFeeds.mockResolvedValue([feed, { ...feed, title: 'Other' }]);
  api.addContentSource.mockResolvedValue(source);
  await open();
  click('Add Source');
  const dialog = within(await screen.findByRole('dialog'));
  const save = () => fireEvent.click(dialog.getByRole('button', { name: 'Add Source' }));
  const url = dialog.getByLabelText('Website or Feed URL');
  save();
  expect(toast.error).toHaveBeenCalledWith('Source name is required');
  change(url, 'bad');
  click('Detect Feeds');
  expect(toast.error).toHaveBeenCalledWith('Invalid URL format');
  expect(api.discoverFeeds).not.toHaveBeenCalled();
  change(url, 'https://finance.example.test');
  click('Detect Feeds');
  fireEvent.click(await dialog.findByText(feed.title));
  save();
  expect(toast.error).toHaveBeenCalledWith('Select at least one pipeline');
  expect(api.addContentSource).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByText('Market Commentary'));
  change(dialog.getByPlaceholderText(/FSCA/), ' tax,  , rates ');
  save();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('Money weekly')).toBeTruthy();
  expect(api.addContentSource).toHaveBeenCalledWith(
    expect.objectContaining({
      name: feed.title,
      url: feed.url,
      filterKeywords: ['tax', 'rates'],
      pipelines: [id],
    }),
  );
});

it('filters sources and triggers only the selected feed', async () => {
  api.getContentSources.mockResolvedValue([
    source,
    {
      ...source,
      id: 'rss3',
      name: 'Bulletin',
      url: 'https://news.example.test',
      pipelines: ['regulatory_monitor'],
    },
    {
      ...source,
      id: 'rss2',
      name: 'Other',
      url: 'https://other.example.test',
      pipelines: ['news_commentary'],
      filterKeywords: [],
      isActive: false,
    },
  ]);
  api.triggerSource.mockResolvedValue({ totalGenerated: 1 });
  await open();
  const filter = await screen.findByPlaceholderText(/Search sources/);
  change(filter, 'unmatched');
  expect(screen.queryByText(source.name)).toBeNull();
  click('Clear filters');
  expect(screen.getByText('Other')).toBeTruthy();
  change(filter, 'market commentary');
  expect(screen.queryByText('Other')).toBeNull();
  fireEvent.click(screen.getByTitle('Trigger article generation'));
  await waitFor(() => expect(generated).toHaveBeenCalledOnce());
  expect(api.triggerSource).toHaveBeenCalledWith('rss1');
});
