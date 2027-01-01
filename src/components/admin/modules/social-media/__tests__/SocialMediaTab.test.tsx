import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import type { ComposeRequest } from '../types';

const posts = vi.hoisted(() => ({ createPost: vi.fn() }));
/** What came of reading Buffer's posts and the weekly batches. */
const read = vi.hoisted(() => ({
  posts: {} as { loading?: boolean; error?: string },
  batches: { data: [] } as { data?: unknown[]; error?: Error },
}));
const assets = vi.hoisted(() => ({ markUsed: vi.fn() }));
const assetsTab = vi.hoisted(() => ({
  onCreatePost: null as ((asset: unknown) => void) | null,
}));
const composer = vi.hoisted(() => ({
  onSubmit: null as
    ((request: ComposeRequest, assetIds: string[]) => Promise<unknown> | unknown) | null,
  onSent: undefined as (() => void) | undefined,
  selectedProfiles: [] as string[],
  initialMedia: [] as Array<{ id: string; url: string; type: string }>,
  initialContent: undefined as string | undefined,
}));

const PROFILES = [
  { id: 'li-1', platform: 'linkedin', name: 'LinkedIn', username: 'nw', isConnected: true },
  { id: 'ig-1', platform: 'instagram', name: 'Instagram', username: 'nw', isConnected: true },
];
vi.mock('../hooks/useSocialProfiles', () => ({
  useSocialProfiles: () => ({
    profiles: PROFILES,
    connectedProfiles: PROFILES,
    loading: false,
    error: null,
  }),
  useBufferStatus: () => ({ data: { configured: true } }),
}));
vi.mock('../hooks/useSocialPosts', () => ({
  defaultPostRange: () => ({
    start: new Date(Date.now() - 14 * 86_400_000),
    end: new Date(Date.now() + 63 * 86_400_000),
  }),
  useSocialPosts: () => ({
    ...read.posts,
    posts: [],
    range: {
      start: new Date(Date.now() - 14 * 86_400_000),
      end: new Date(Date.now() + 63 * 86_400_000),
    },
    setRange: vi.fn(),
    createPost: posts.createPost,
    isCreating: false,
    deletePost: vi.fn(),
    getPostsByStatus: () => [
      { id: 'p', scheduledAt: new Date(Date.now() + 86_400_000), status: 'scheduled' },
    ],
  }),
}));
vi.mock('../hooks/useSocialAssets', () => ({
  useSocialBatches: () => read.batches,
}));
vi.mock('../hooks/useChannelAssets', () => ({
  useMarkChannelAssetsUsed: () => ({ mutate: assets.markUsed }),
}));
vi.mock('../hooks/useSocialAnalytics', () => ({
  useSocialAnalytics: () => ({
    data: { totals: { postCount: 9, reactions: 4, comments: 2, shares: 1 } },
    error: null,
  }),
}));
vi.mock('../channel-assets/ChannelAssetsTab', () => ({
  ChannelAssetsTab: (props: { onCreatePost?: (asset: unknown) => void }) => {
    assetsTab.onCreatePost = props.onCreatePost ?? null;
    return <div>Assets tab body</div>;
  },
}));
vi.mock('../assets/WeeklyPipelineTab', () => ({
  WeeklyPipelineTab: () => <div>Weekly pipeline body</div>,
}));

vi.mock('../assets/AutomationSettingsPage', () => ({
  AutomationSettingsPage: (props: { onBack: () => void }) => (
    <div>
      <h1>Automation settings &amp; playbooks</h1>
      <button onClick={props.onBack}>back-to-weekly</button>
    </div>
  ),
}));
vi.mock('../components/AIContentGenerator', () => ({
  AIContentGenerator: () => <div>AI text</div>,
}));
vi.mock('../components/AIImageGenerator', () => ({ AIImageGenerator: () => <div>AI image</div> }));
vi.mock('../components/AIBundleGenerator', () => ({
  AIBundleGenerator: () => <div>AI bundle</div>,
}));
vi.mock('../components/AIArticleRepurposer', () => ({
  AIArticleRepurposer: () => <div>AI repurpose</div>,
}));
vi.mock('../components/AIBrandTemplates', () => ({
  AIBrandTemplates: () => <div>AI templates</div>,
}));
vi.mock('../components/AIGenerationHistory', () => ({
  AIGenerationHistory: () => <div>AI history</div>,
}));
vi.mock('../components/AIAnalyticsDashboard', () => ({
  AIAnalyticsDashboard: () => <div>AI analytics</div>,
}));
vi.mock('../market-artwork/MarketArtworkNotice', () => ({
  MarketArtworkNotice: ({ onOpen }: { onOpen: () => void }) => (
    <button onClick={onOpen}>Open market artwork</button>
  ),
}));
vi.mock('../market-artwork/MarketArtworkView', () => ({
  MarketArtworkView: () => <div>Market artwork body</div>,
}));
vi.mock('../LinktreeTab', () => ({ LinktreeTab: () => <div>Link in bio body</div> }));
vi.mock('../ChannelsPanel', () => ({ ChannelsPanel: () => <div>Channels body</div> }));

vi.mock('../PostComposer', () => ({
  PostComposer: (props: {
    onSubmit: (request: ComposeRequest, assetIds: string[]) => Promise<unknown> | unknown;
    onSent?: () => void;
    selectedProfiles?: string[];
    initialMedia?: Array<{ id: string; url: string; type: string }>;
    initialContent?: string;
  }) => {
    composer.onSubmit = props.onSubmit;
    composer.onSent = props.onSent;
    composer.selectedProfiles = props.selectedProfiles ?? [];
    composer.initialMedia = props.initialMedia ?? [];
    composer.initialContent = props.initialContent;
    return <div>Composer body</div>;
  },
}));

import { SocialMediaTab } from '../SocialMediaTab';

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderTab(search = '') {
  return render(
    <DataRouter initialEntries={[`/admin${search}`]}>
      <SocialMediaTab />
      <Location />
    </DataRouter>,
  );
}

function clickTab(name: string) {
  const tab = screen.getByRole('tab', { name });
  tab.focus();
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe('SocialMediaTab', () => {
  beforeEach(() => {
    read.posts = {};
    read.batches = { data: [] };
  });

  it('renders real stat cards and lands on the Assets tab', () => {
    renderTab();
    expect(screen.getByText('Assets this week')).toBeDefined();
    expect(screen.getByText('Queued in Buffer')).toBeDefined();
    expect(screen.getByText('1')).toBeDefined();
    expect(screen.getByText('9')).toBeDefined();
    expect(screen.getByText('7')).toBeDefined();
    expect(screen.getByText('Assets tab body')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Channels' })).toBeDefined();
  });

  it('does not call a figure 0 while it is being read, or when that failed', () => {
    const tile = (label: string) =>
      screen.getByText(label).closest('.ds-stat')?.textContent?.replace(label, '');
    read.posts = { loading: true };
    read.batches = {};
    const { unmount } = renderTab();
    expect(tile('Assets this week')).toBe('—Loading');
    expect(tile('Queued in Buffer')).toBe('—Loading');
    unmount();

    read.posts = { error: 'Buffer did not answer' };
    read.batches = { error: new Error('no answer') };
    renderTab();
    expect(tile('Assets this week')).toBe('—Could not be loaded');
    expect(tile('Queued in Buffer')).toBe('—Could not be loaded');
  });

  it('has the module header with one primary button and a single row of seven tabs', () => {
    renderTab();
    expect(screen.getByRole('heading', { level: 1, name: 'Social & Marketing' })).toBeDefined();
    expect(screen.getByRole('button', { name: /compose post/i })).toBeDefined();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual([
      'Assets',
      'Weekly pipeline',
      'Calendar',
      'Compose',
      'AI generator',
      'Channels',
      'Link in bio',
    ]);
    expect(screen.queryByRole('tab', { name: 'Publications' })).toBeNull();
  });

  it('opens the market artwork that waits for approval from the Assets tab', () => {
    renderTab('?tab=assets');
    fireEvent.click(screen.getByRole('button', { name: 'Open market artwork' }));
    expect(screen.getByText('Market artwork body')).toBeDefined();
    expect(screen.getByTestId('location').textContent).toBe('?tab=ai-generator&ai=market');
  });

  it('keeps the tab in the address and opens on it', () => {
    renderTab('?tab=linktree');
    expect(screen.getByText('Link in bio body')).toBeDefined();
    // Tiles belong to Assets, Weekly pipeline and Calendar only.
    expect(screen.queryByText('Assets this week')).toBeNull();
    clickTab('Channels');
    expect(screen.getByTestId('location').textContent).toContain('tab=channels');
  });

  it('shows the AI generator views as a segmented control kept in the address', () => {
    renderTab('?tab=ai-generator&ai=history');
    const history = screen.getByRole('tab', { name: 'History' });
    expect(history.getAttribute('aria-selected')).toBe('true');
    clickTab('Branded image');
    expect(screen.getByTestId('location').textContent).toContain('ai=image');
  });

  it('opens automation settings as a page and comes back to the weekly pipeline', () => {
    renderTab('?tab=weekly&page=automation');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Automation settings & playbooks' }),
    ).toBeDefined();
    expect(screen.queryByRole('tab', { name: 'Assets' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'back-to-weekly' }));
    expect(screen.getByText('Weekly pipeline body')).toBeDefined();
    expect(screen.getByTestId('location').textContent).not.toContain('page=');
  });

  it('keeps the draft when a channel fails, for that channel only', async () => {
    renderTab('?tab=composer');
    posts.createPost.mockResolvedValueOnce({
      created: [{ channelId: 'li-1', postId: 'b1' }],
      failed: [{ channelId: 'ig-1', error: 'Instagram said no' }],
    });
    const request = { channelIds: ['li-1', 'ig-1'], text: 'Hello', mode: 'now' } as ComposeRequest;
    await act(async () => void (await composer.onSubmit?.(request, [])));
    // Leaving would drop the text; both channels ticked would post twice on LinkedIn.
    expect(screen.getByText('Composer body')).toBeDefined();
    expect(composer.selectedProfiles).toEqual(['ig-1']);

    posts.createPost.mockResolvedValueOnce({ created: [{ channelId: 'ig-1' }], failed: [] });
    await act(async () => void (await composer.onSubmit?.(request, [])));
    act(() => composer.onSent?.());
    await waitFor(() => expect(screen.queryByText('Composer body')).toBeNull());
    expect(screen.getByTestId('location').textContent).toContain('tab=calendar');
  });

  describe('starting a post from an asset', () => {
    const libraryAsset = {
      id: 'cafe0000-0000-4000-8000-000000000001',
      channel: 'linkedin',
      media_type: 'image',
      storage_path: 'channels/linkedin/a1.png',
      url: 'https://cdn.test/a1.png',
      file_name: 'chart.png',
      byte_size: 2048,
      caption: 'Three numbers worth knowing before you retire',
      alt_text: 'A bar chart',
      status: 'available',
    };

    beforeEach(() => {
      vi.clearAllMocks();
      assetsTab.onCreatePost = null;
      composer.selectedProfiles = [];
      composer.initialMedia = [];
      composer.initialContent = undefined;
    });

    it('carries the asset, its caption and its channel into Compose', async () => {
      // The whole point: the draft opens written, on the right channel, rather
      // than blank with the asset still to be hunted down in a picker.
      renderTab();
      await waitFor(() => expect(assetsTab.onCreatePost).not.toBeNull());
      act(() => assetsTab.onCreatePost!(libraryAsset));

      await waitFor(() => expect(screen.getByText('Composer body')).toBeDefined());
      expect(composer.initialMedia).toEqual([
        expect.objectContaining({
          id: `asset_${libraryAsset.id}`,
          url: 'https://cdn.test/a1.png',
          type: 'image',
        }),
      ]);
      expect(composer.initialContent).toBe('Three numbers worth knowing before you retire');
      // linkedin asset → the connected LinkedIn channel, not Instagram.
      expect(composer.selectedProfiles).toEqual(['li-1']);
    });

    it('leaves the channel alone when none is connected for it', async () => {
      // X is not connected in Buffer yet; clearing the selection would be worse
      // than leaving whatever the person already chose.
      renderTab();
      await waitFor(() => expect(assetsTab.onCreatePost).not.toBeNull());
      act(() => assetsTab.onCreatePost!({ ...libraryAsset, channel: 'x' }));

      await waitFor(() => expect(screen.getByText('Composer body')).toBeDefined());
      expect(composer.selectedProfiles).toEqual([]);
    });
  });

  describe('composing with a library asset', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      composer.onSubmit = null;
    });

    const request = { channelIds: ['li'], text: 'hi', mode: 'now' } as ComposeRequest;

    it('takes the asset off the shelf once Buffer has the post', async () => {
      // Without this the asset stays `available` and the publishing routine
      // queues the same picture a second time.
      posts.createPost.mockResolvedValue({
        created: [{ channelId: 'li', platform: 'linkedin', postId: 'buf1', status: 'scheduled' }],
        failed: [],
      });
      renderTab();
      // Radix activates a tab on focus in its default automatic mode, so a
      // bare click does not switch panels under jsdom.
      const tab = screen.getByRole('tab', { name: 'Compose' });
      tab.focus();
      fireEvent.click(tab);
      await waitFor(() => expect(composer.onSubmit).not.toBeNull());

      await composer.onSubmit!(request, ['asset-1', 'asset-2']);
      expect(assets.markUsed).toHaveBeenCalledWith({
        ids: ['asset-1', 'asset-2'],
        bufferPostId: 'buf1',
      });
    });

    it('leaves the asset alone when Buffer took nothing', async () => {
      posts.createPost.mockResolvedValue({
        created: [],
        failed: [{ channelId: 'li', platform: 'linkedin', error: 'rejected' }],
      });
      renderTab();
      // Radix activates a tab on focus in its default automatic mode, so a
      // bare click does not switch panels under jsdom.
      const tab = screen.getByRole('tab', { name: 'Compose' });
      tab.focus();
      fireEvent.click(tab);
      await waitFor(() => expect(composer.onSubmit).not.toBeNull());

      await composer.onSubmit!(request, ['asset-1']);
      expect(assets.markUsed).not.toHaveBeenCalled();
    });

    it('does not call the endpoint for a post that carried no library asset', async () => {
      posts.createPost.mockResolvedValue({
        created: [{ channelId: 'li', platform: 'linkedin', postId: 'buf2', status: 'sent' }],
        failed: [],
      });
      renderTab();
      // Radix activates a tab on focus in its default automatic mode, so a
      // bare click does not switch panels under jsdom.
      const tab = screen.getByRole('tab', { name: 'Compose' });
      tab.focus();
      fireEvent.click(tab);
      await waitFor(() => expect(composer.onSubmit).not.toBeNull());

      await composer.onSubmit!(request, []);
      expect(assets.markUsed).not.toHaveBeenCalled();
    });
  });
});
