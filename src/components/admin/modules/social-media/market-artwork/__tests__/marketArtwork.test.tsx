import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { channelAssetsApi } from '../../api';
import { marketArtworkApi, type MarketArtwork, type MarketArtworkRun } from '../marketArtworkApi';
import { countWaiting, eventsOf } from '../marketArtworkModel';
import { MarketArtworkNotice } from '../MarketArtworkNotice';
import { MarketArtworkView } from '../MarketArtworkView';

vi.mock('../../api', () => ({
  channelAssetsApi: { upload: vi.fn(), remove: vi.fn(async () => undefined) },
}));
vi.mock('../marketArtworkApi', () => ({
  marketArtworkApi: {
    overview: vi.fn(),
    setEnabled: vi.fn(async () => undefined),
    run: vi.fn(async () => undefined),
    draw: vi.fn(),
    redraw: vi.fn(async () => undefined),
    approve: vi.fn(async () => undefined),
    discard: vi.fn(async () => undefined),
  },
}));
const picture = vi.hoisted(() => ({
  canvasRef: { current: null },
  showCanvas: false,
  failed: false,
  toBlob: async () => new Blob(['finished']),
}));
vi.mock('../../picture/useFinishedPicture', () => ({
  useFinishedPicture: (url: string | null) => ({ ...picture, usable: url !== null }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const artwork = (
  channel: MarketArtwork['channel'],
  over: Partial<MarketArtwork> = {},
): MarketArtwork => ({
  id: `${over.event_no ?? 1}-${channel}`,
  event_no: 1,
  event_title: 'Repo rate cut',
  event_summary: 'The repo rate fell.',
  sources: [{ title: 'SARB', url: 'https://www.resbank.co.za/' }],
  channel,
  headline: 'More room in the budget',
  support: 'At home',
  caption: `For ${channel}`,
  alt_text: 'A couple',
  image_status: 'ready',
  image_attempts: 1,
  image_error: null,
  image_url: 'https://pics.test/a.jpg',
  status: 'draft',
  ...over,
});
const run = (
  artworks: MarketArtwork[],
  over: Partial<MarketArtworkRun> = {},
): MarketArtworkRun => ({
  id: 'r1',
  status: 'ready',
  period_from: '2026-12-18',
  period_to: '2027-01-01',
  error: null,
  artworks,
  ...over,
});
const three = () => [artwork('x'), artwork('instagram'), artwork('linkedin')];

function open(runs: MarketArtworkRun[], enabled = true, screenShown = <MarketArtworkView />) {
  vi.mocked(marketArtworkApi.overview).mockResolvedValue({
    schedule: { enabled, everyDays: 14, nextRunAt: enabled ? '2999-01-15T06:25:00Z' : null },
    runs,
  });
  render(<QueryClientProvider client={new QueryClient()}>{screenShown}</QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(channelAssetsApi.upload).mockImplementation(
    async (channel) => ({ id: `asset-${channel}` }) as never,
  );
  vi.mocked(marketArtworkApi.draw).mockResolvedValue({ drawn: 0, failed: 0, left: 0 });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('an event', () => {
  const stateOf = (...artworks: MarketArtwork[]) => eventsOf([run(artworks)])[0].state;

  it('waits once one picture can be looked at, and is saved when none is a draft', () => {
    const pending = artwork('x', { image_status: 'pending' });
    expect(stateOf(pending)).toBe('drawing');
    expect(stateOf(pending, artwork('linkedin'))).toBe('waiting');
    expect(stateOf(artwork('x', { image_status: 'failed', image_attempts: 3 }))).toBe('waiting');
    const saved = artwork('linkedin', { status: 'approved' });
    expect(stateOf(saved, artwork('x', { status: 'discarded' }))).toBe('saved');
    expect(stateOf(artwork('x', { status: 'discarded' }))).toBe('discarded');
  });

  it('is counted once, however many pictures it has', () => {
    expect(countWaiting([run([...three(), artwork('x', { event_no: 2 })])])).toBe(2);
    expect(countWaiting([])).toBe(0);
  });
});

it('says on the Assets tab that artwork waits, and opens it', async () => {
  const onOpen = vi.fn();
  open([run(three())], true, <MarketArtworkNotice onOpen={onOpen} />);
  await screen.findByText('Artwork about a market event waits for your approval.');
  fireEvent.click(screen.getByRole('button', { name: 'Look at it' }));
  expect(onOpen).toHaveBeenCalled();
});

describe('the screen', () => {
  it('saves the chosen pictures with their edited words, and leaves the others a draft', async () => {
    open([run(three())]);
    fireEvent.change(await screen.findByLabelText('Headline'), { target: { value: 'Calm' } });
    fireEvent.change(screen.getAllByLabelText('Post text')[0], { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'X (Twitter)' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save 2 pictures to Assets' }));
    await waitFor(() => expect(marketArtworkApi.approve).toHaveBeenCalledTimes(2));
    expect(vi.mocked(channelAssetsApi.upload).mock.calls[0]).toMatchObject([
      'linkedin',
      { name: 'navigate-wealth-linkedin-market.jpg' },
      { caption: 'Mine', width: 1536, height: 800, source: 'market-artwork' },
    ]);
    expect(marketArtworkApi.approve).toHaveBeenCalledWith('1-linkedin', {
      assetId: 'asset-linkedin',
      headline: 'Calm',
      support: 'At home',
      caption: 'Mine',
    });
    expect(marketArtworkApi.discard).not.toHaveBeenCalled();
  });

  it('approves nothing that did not reach the shelf', async () => {
    vi.mocked(channelAssetsApi.upload).mockRejectedValue(new Error('Full'));
    open([run(three())]);
    const save = await screen.findByRole('button', { name: 'Save 3 pictures to Assets' });
    fireEvent.click(save);
    await waitFor(() => expect(save.textContent).toMatch(/^Save 3/));
    await waitFor(() => expect(channelAssetsApi.upload).toHaveBeenCalledTimes(1));
    expect(marketArtworkApi.approve).not.toHaveBeenCalled();
  });

  it('takes a picture off the shelf again when it could not be approved', async () => {
    vi.mocked(marketArtworkApi.approve).mockRejectedValueOnce(new Error('No answer'));
    open([run([artwork('x')])]);
    fireEvent.click(await screen.findByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(channelAssetsApi.remove).toHaveBeenCalledWith('asset-x'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No answer'));
  });

  it('draws what waits until nothing is left', async () => {
    vi.mocked(marketArtworkApi.draw)
      .mockResolvedValueOnce({ drawn: 3, failed: 0, left: 2 })
      .mockResolvedValueOnce({ drawn: 2, failed: 0, left: 0 });
    open([run([artwork('x', { image_status: 'pending', image_url: null })])]);
    expect(await screen.findByText('Being drawn', { selector: 'p' })).toBeTruthy();
    await waitFor(() => expect(marketArtworkApi.draw).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(marketArtworkApi.draw).toHaveBeenCalledTimes(2);
  });

  it('draws one picture again when asked', async () => {
    open([run([artwork('x', { image_status: 'failed', image_error: 'No.', image_url: null })])]);
    expect(await screen.findByText(/No\. It is tried again within the hour/)).toBeTruthy();
    expect(marketArtworkApi.draw).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Draw again' }));
    await waitFor(() => expect(marketArtworkApi.draw).toHaveBeenCalled());
    expect(vi.mocked(marketArtworkApi.redraw).mock.lastCall?.[0]).toBe('1-x');
  });

  it('asks before it discards', async () => {
    open([run(three())]);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(marketArtworkApi.discard).not.toHaveBeenCalled();
    const buttons = await screen.findAllByRole('button', { name: 'Discard' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(marketArtworkApi.discard).toHaveBeenCalledTimes(3));
  });

  it('says when the next run is, why the last one failed, and can be switched off', async () => {
    open([run([], { status: 'failed', error: 'OpenAI did not answer.' })]);
    expect(await screen.findByText('Next: 15 January 2999')).toBeTruthy();
    expect(screen.getByText(/OpenAI did not answer/)).toBeTruthy();
    expect(screen.getByText('No artwork yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() =>
      expect(vi.mocked(marketArtworkApi.setEnabled).mock.lastCall?.[0]).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Look for events now' }));
    await waitFor(() => expect(marketArtworkApi.run).toHaveBeenCalled());
  });
});
