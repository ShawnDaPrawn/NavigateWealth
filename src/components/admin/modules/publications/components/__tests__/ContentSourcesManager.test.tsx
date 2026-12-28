/**
 * ContentSourcesManager — Render / Characterization Test (Phase 4)
 * =================================================================
 *
 * Locks the "Content Sources" heading and the Add Source button for this
 * 1,024-line Phase 6 decomposition target.
 *
 * PublicationsAPI.AutoContent is mocked so the loading gate exits quickly
 * and the full chrome is visible.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';

vi.mock('@/components/admin/modules/publications/api', () => ({
  PublicationsAPI: {
    AutoContent: {
      getContentSources: vi.fn().mockResolvedValue([]),
      updateContentSource: vi.fn(),
      addContentSource: vi.fn(),
      deleteContentSource: vi.fn(),
      triggerSource: vi.fn(),
      discoverFeeds: vi.fn(),
    },
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ContentSourcesManager } from '../ContentSourcesManager';
import { PublicationsAPI } from '@/components/admin/modules/publications/api';
import type { ContentSource } from '../../types';

const { AutoContent } = PublicationsAPI;

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ContentSourcesManager', () => {
  it('shows the "Content Sources" heading after loading', async () => {
    render(<ContentSourcesManager />);

    await waitFor(() => {
      expect(screen.getByText('Content Sources')).toBeTruthy();
    });
  });

  it('shows the Add Source button after loading', async () => {
    render(<ContentSourcesManager />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add source/i })).toBeTruthy();
    });
  });

  it('takes every article again once the keywords are emptied', async () => {
    const source = {
      id: 's1',
      name: 'Moneyweb',
      url: 'https://example.com/feed',
      type: 'rss' as const,
      pipelines: ['news_commentary' as const],
      isActive: true,
      filterKeywords: ['tax', 'rand'],
    } as unknown as ContentSource;
    vi.mocked(AutoContent.getContentSources).mockResolvedValue([source]);
    vi.mocked(AutoContent.updateContentSource).mockResolvedValue({ ...source, filterKeywords: [] });
    render(<ContentSourcesManager />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Moneyweb' }));
    const form = within(screen.getByRole('dialog'));
    const keywords = form.getByDisplayValue('tax, rand');
    fireEvent.change(keywords, { target: { value: '' } });
    fireEvent.click(form.getByRole('button', { name: /save|update/i }));
    await waitFor(() => expect(AutoContent.updateContentSource).toHaveBeenCalled());
    const [id, sent] = vi.mocked(AutoContent.updateContentSource).mock.lastCall!;
    expect(id).toBe('s1');
    expect(JSON.parse(JSON.stringify(sent)).filterKeywords).toEqual([]);
  });
});
