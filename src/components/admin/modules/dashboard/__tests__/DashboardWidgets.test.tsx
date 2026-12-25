import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlatformFeaturesCard, VascoAnalyticsCard, useDashboardKPIs } from '../index';
import { NewsletterKPICard } from '../components/NewsletterKPICard';
import { PublicationsCard } from '../components/PublicationsCard';
import { RecentNotesWidget } from '../components/RecentNotesWidget';

vi.mock('@/utils/api', () => ({
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/vasco/config':
          return { success: true, config: { enabled: true } };
        case '/vasco/index':
          return { indexed: false };
        case '/vasco/analytics':
          return {
            totalMessages: 17,
            totalSessions: 9,
            totalFeedbackPositive: 3,
            totalFeedbackNegative: 1,
            last7Days: [],
            topTopics: [],
          };
        case '/vasco/handoffs':
          return { handoffs: [] };
        case '/newsletter/admin/stats':
          return { success: true, data: { activeSubscribers: 53 } };
        default:
          throw new Error('Unexpected route ' + path);
      }
    },
  },
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'editor' } }) }));
vi.mock('../../notes', () => ({
  useNotes: () => ({
    data: [
      { id: 'old', isArchived: true, title: 'Past review' },
      { id: 'new', title: 'Call Maya', updatedAt: '2026-03-01' },
    ],
  }),
}));
vi.mock('../../newsletter', () => ({
  useStudioDashboard: () => ({ data: { recentCampaigns: [] } }),
}));
vi.mock('../../publications', () => ({
  StatsAPI: { getStats: async () => ({ by_status: { published: 7 } }) },
  useArticles: () => ({
    articles: [
      { id: 'old', title: 'First', status: 'draft', created_at: '2026-01-01' },
      { id: 'new', title: 'Second', status: 'published', created_at: '2026-02-01' },
    ],
  }),
}));

it('keeps all four dashboard slots while loading and reports the client count from the completed query', () => {
  const { result, rerender } = renderHook(
    (loading: boolean) =>
      useDashboardKPIs({
        loading,
        stats: loading
          ? null
          : {
              total_clients: 31,
              pending_applications: 2,
              pending_tasks: 1,
              new_this_month: 7,
              new_last_month: 5,
            },
        metrics: null,
      }),
    { initialProps: true },
  );
  expect(result.current.kpis).toHaveLength(4);
  expect(result.current.loading).toBe(true);
  rerender(false);
  expect(result.current.kpis[0]).toMatchObject({ title: 'Total clients', value: 31 });
});

it('shows live Vasco with no index and calculates satisfaction from ratings only', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlatformFeaturesCard />
      <VascoAnalyticsCard />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Live')).toBeTruthy();
  expect(await screen.findByText('Not indexed')).toBeTruthy();
  expect(await screen.findByText('75%')).toBeTruthy();
  expect(screen.getByText('4 ratings')).toBeTruthy();
});

it('excludes archived notes before truncating and routes to the notes module', () => {
  const open = vi.fn();
  render(<RecentNotesWidget maxNotes={1} onModuleChange={open} />);
  expect(screen.queryByText('Past review')).toBeNull();
  fireEvent.click(screen.getByText('Call Maya'));
  expect(open).toHaveBeenCalledWith('notes');
});

it('routes recent articles and newsletter subscribers to their respective modules', async () => {
  const open = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PublicationsCard maxArticles={1} onModuleChange={open} />
      <NewsletterKPICard onModuleChange={open} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Second'));
  expect(screen.queryByText('First')).toBeNull();
  expect(await screen.findByText('53')).toBeTruthy();
  fireEvent.click(screen.getByText('Open'));
  expect(open.mock.calls).toEqual([['publications'], ['newsletter']]);
});
