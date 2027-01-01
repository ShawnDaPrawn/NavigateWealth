import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Suspense, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SocialAnalyticsPanel, SocialMediaModule, SocialMediaSkeleton } from '../index';
import { AIBrandTemplates } from '../components/AIBrandTemplates';
import { AIArticleRepurposer } from '../components/AIArticleRepurposer';
import { AIBundleGenerator } from '../components/AIBundleGenerator';
import { AIImageGenerator } from '../components/AIImageGenerator';
import { LinkedInConnector } from '../components/LinkedInConnector';
import { AIAnalyticsDashboard } from '../components/AIAnalyticsDashboard';
import { socialMediaAIApi, analyticsApi } from '../api';

vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ can: () => false, isLoading: false }),
}));
vi.mock('@/utils/api', () => ({
  api: {
    get: async () => ({
      data: [
        { id: 'a', title: 'Saving early', excerpt: 'Compound returns' },
        { id: 'b', title: 'Healthcare' },
      ],
    }),
  },
}));
vi.mock('../api', () => {
  const image = {
    images: [{ signedUrl: '/preview.jpg', storagePath: 'images/1', platform: 'linkedin' }],
  };
  const text = {
    posts: [
      {
        content: 'Save early',
        platform: 'linkedin',
        hashtags: ['#plan'],
        characterCount: 10,
        characterLimit: 3000,
      },
    ],
  };
  const answer = (data: unknown) => vi.fn(async () => ({ success: true, data }));
  return {
    linkedinApi: { getStatus: answer({ connected: false }) },
    analyticsApi: {
      getSummary: vi.fn(async () => ({ metrics: [], totals: { impressions: 125 } })),
    },
    socialMediaAIApi: {
      getStatus: answer({ configured: true }),
      getHistory: answer([]),
      getImageHistory: answer([]),
      getAllCustomTemplates: answer([]),
      getAIAnalyticsSummary: answer(null),
      generatePostText: answer(text),
      generateImage: answer(image),
      generateBundle: answer({ text, image }),
    },
  };
});
function openTool(component: ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/?period=7']}>{component}</MemoryRouter>
    </QueryClientProvider>,
  );
}

it('resolves the lazy marketing module to a permission notice for unauthorised roles', async () => {
  openTool(
    <Suspense fallback={<SocialMediaSkeleton />}>
      <SocialMediaModule />
    </Suspense>,
  );
  expect(await screen.findByRole('heading', { name: /access to Social & Marketing/ })).toBeTruthy();
});

it('reports a disconnected LinkedIn account to its parent and offers connection', async () => {
  const change = vi.fn();
  openTool(<LinkedInConnector onStatusChange={change} />);
  expect(await screen.findByText('Not Connected')).toBeTruthy();
  expect(change).toHaveBeenCalledWith(false);
  expect(screen.getByRole('button', { name: /connect/i })).toBeTruthy();
});

it('separates a quiet period from unavailable analytics', async () => {
  openTool(
    <>
      <AIAnalyticsDashboard />
      <SocialAnalyticsPanel />
    </>,
  );
  expect(await screen.findByText('No Analytics Data')).toBeTruthy();
  expect(await screen.findByText(/Buffer has no metrics/)).toBeTruthy();
  expect(analyticsApi.getSummary).toHaveBeenCalledWith(7);
});

it('matches article excerpts case-insensitively and exposes settings only after selection', async () => {
  openTool(<AIArticleRepurposer />);
  fireEvent.change(await screen.findByPlaceholderText('Search articles...'), {
    target: { value: 'COMPOUND' },
  });
  expect(screen.queryByText('Healthcare')).toBeNull();
  expect(screen.queryByText(/Generate with Branded Image/)).toBeNull();
  fireEvent.click(await screen.findByText('Saving early'));
  expect(screen.getByText(/Generate with Branded Image/)).toBeTruthy();
});

it('uses the market template platform and tone defaults with the editor’s chosen topic', async () => {
  openTool(<AIBrandTemplates />);
  fireEvent.click(await screen.findByText('Market Update'));
  fireEvent.change(screen.getByPlaceholderText(/market update topic/), {
    target: { value: 'Rand outlook' },
  });
  fireEvent.click(screen.getByText('Generate from Template'));
  await waitFor(() =>
    expect(socialMediaAIApi.generatePostText).toHaveBeenCalledWith(
      expect.objectContaining({
        platforms: ['linkedin', 'x'],
        tone: 'authoritative',
        topic: 'Rand outlook',
      }),
    ),
  );
});

it('requires an image subject and returns the resulting asset and channel', async () => {
  const use = vi.fn();
  openTool(<AIImageGenerator onUseImage={use} />);
  const button = await screen.findByRole('button', { name: 'Draw the picture' });
  expect(button.hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText('What the picture shows'), {
    target: { value: '  A team  ' },
  });
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole('button', { name: 'Use in a post' }));
  expect(socialMediaAIApi.generateImage).toHaveBeenCalledWith(
    expect.objectContaining({ subject: 'A team', quality: 'standard' }),
  );
  expect(use).toHaveBeenCalledWith('/preview.jpg', 'images/1', 'linkedin');
});

it('defaults the image subject to the topic and transfers both results into a single post', async () => {
  const use = vi.fn();
  openTool(<AIBundleGenerator onUseBoth={use} />);
  fireEvent.change(await screen.findByPlaceholderText(/Tax-free savings/), {
    target: { value: 'Saving' },
  });
  fireEvent.click(screen.getByText('Generate Text + Image'));
  fireEvent.click(await screen.findByText('Use Both in Post'));
  expect(socialMediaAIApi.generateBundle).toHaveBeenCalledWith(
    expect.objectContaining({ image: expect.objectContaining({ subject: 'Saving' }) }),
  );
  expect(use).toHaveBeenCalledWith('linkedin', 'Save early', ['#plan'], '/preview.jpg', 'images/1');
});
