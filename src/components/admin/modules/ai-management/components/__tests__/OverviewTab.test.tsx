import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AnalyticsSummary, KnowledgeIndexStatus, VascoSurfacesOverview } from '../../types';

const hooks = vi.hoisted(() => ({
  enabled: false,
  toggle: vi.fn(),
  analytics: null as AnalyticsSummary | null,
  index: null as KnowledgeIndexStatus | null,
  newLeads: [] as unknown[] | undefined,
  analyticsLoading: false,
  surfaces: null as VascoSurfacesOverview | null,
  surfacesFailed: false,
  refetchSurfaces: vi.fn(),
  configFailed: false,
  analyticsFailed: false,
}));

vi.mock('../../hooks', () => ({
  useVascoConfig: () => ({
    data: hooks.configFailed
      ? undefined
      : { enabled: hooks.enabled, updatedAt: '2026-01-01T00:00:00Z', updatedBy: 'x' },
    isLoading: false,
    isError: hooks.configFailed,
    refetch: vi.fn(),
  }),
  useToggleVasco: () => ({ mutate: hooks.toggle, isPending: false }),
  useAnalyticsSummary: () => ({
    data: hooks.analytics,
    isLoading: hooks.analyticsLoading,
    isError: hooks.analyticsFailed,
  }),
  useRagIndexStatus: () => ({ data: hooks.index }),
  useHandoffs: () => ({ data: hooks.newLeads }),
  useVascoSurfaces: () => ({
    data: hooks.surfacesFailed ? undefined : hooks.surfaces,
    isLoading: false,
    isError: hooks.surfacesFailed,
    refetch: hooks.refetchSurfaces,
  }),
}));

// The will builder's switch has its own test.
vi.mock('../WillBuilderSwitch', () => ({
  WillBuilderSwitch: () => <section aria-label="Will builder switch" />,
}));

// recharts measures its container; jsdom has no layout. Stub the chart.
vi.mock('recharts', () => {
  const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return {
    ResponsiveContainer: Passthrough,
    AreaChart: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="area-chart">{children}</div>
    ),
    Area: Nothing,
    XAxis: Nothing,
    YAxis: Nothing,
    CartesianGrid: Nothing,
    Tooltip: Nothing,
    Legend: Nothing,
  };
});

import { OverviewTab } from '../OverviewTab';

function analytics(overrides: Partial<AnalyticsSummary> = {}): AnalyticsSummary {
  return {
    totalSessions: 12,
    totalMessages: 40,
    totalFeedbackPositive: 8,
    totalFeedbackNegative: 2,
    totalHandoffs: 1,
    totalRagHits: 5,
    totalRateLimited: 0,
    totalTopicBlocked: 0,
    totalCircuitBreakerBlocked: 0,
    totalGuardrailFailures: 0,
    totalEstimatedPublicTokens: 0,
    last7Days: [
      {
        date: '2026-01-01',
        sessions: 3,
        messages: 10,
        uniqueIps: [],
        feedbackPositive: 1,
        feedbackNegative: 0,
        handoffs: 0,
        ragHits: 1,
        rateLimited: 0,
        topicBlocked: 0,
        circuitBreakerBlocked: 0,
        guardrailFailures: 0,
        estimatedPublicTokens: 0,
      },
    ],
    topTopics: [
      { topic: 'Retirement', count: 6 },
      { topic: 'Tax', count: 3 },
    ],
    lastUpdated: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function index(overrides: Partial<KnowledgeIndexStatus> = {}): KnowledgeIndexStatus {
  return {
    indexed: true,
    articles: [{ articleId: 'a', title: 'A', slug: 'a', chunkCount: 1, indexedAt: 'x' }],
    kbEntries: [],
    totalChunks: 1,
    lastFullIndex: null,
    lastUpdated: 'x',
    publishedArticleCount: 1,
    activeKbCount: 0,
    pendingArticles: 0,
    pendingKbEntries: 0,
    staleSources: 0,
    ...overrides,
  };
}

function surfaces(overrides: Partial<VascoSurfacesOverview> = {}): VascoSurfacesOverview {
  return {
    configured: true,
    libraries: { general: 12, advanced: 4, team: 2 },
    surfaces: [
      {
        id: 'public',
        agentId: 'vasco-public',
        name: 'Website',
        audience: 'Anyone visiting navigatewealth.co.za',
        promise: 'General financial information and a route to an adviser. No personal data.',
        reads: ['The Navigate Wealth library'],
        libraries: ['general'],
        modelSetting: 'OPENAI_VASCO_PUBLIC_MODEL',
        model: 'gpt-fast',
      },
      {
        id: 'portal',
        agentId: 'vasco-authenticated',
        name: 'Client portal',
        audience: 'One signed-in client',
        promise: 'Their whole financial life, one question away, with their adviser behind it.',
        reads: ["The client's own record", 'The Navigate Wealth library'],
        libraries: ['general', 'advanced'],
        modelSetting: 'OPENAI_VASCO_PORTAL_MODEL',
        model: 'gpt-best',
      },
      {
        id: 'team',
        agentId: 'advice-engine',
        name: 'Team',
        audience: 'Navigate Wealth staff in the admin panel',
        promise: 'The practice co-pilot: the book, the day and every client, one question away.',
        reads: ['Book figures', 'The to-do list', 'Any client record'],
        libraries: ['general', 'advanced', 'team'],
        modelSetting: 'OPENAI_VASCO_TEAM_MODEL',
        model: null,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  hooks.configFailed = false;
  hooks.analyticsFailed = false;
  hooks.analyticsLoading = false;
  hooks.enabled = false;
  hooks.toggle.mockReset();
  hooks.analytics = analytics();
  hooks.index = index();
  hooks.newLeads = [];
  hooks.surfaces = surfaces();
  hooks.surfacesFailed = false;
  hooks.refetchSurfaces.mockReset();
});

describe('OverviewTab', () => {
  it('states the Vasco switch position in a full sentence and toggles it', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('Vasco is switched off on the public website')).toBeDefined();

    fireEvent.click(screen.getByRole('switch', { name: /Vasco public website chat/ }));
    expect(hooks.toggle).toHaveBeenCalledWith(true);
  });

  it('shows the live sentence when enabled', () => {
    hooks.enabled = true;
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('Vasco is live on the public website')).toBeDefined();
  });

  it('has the will builder switch under the Vasco switch', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    const willBuilder = screen.getByRole('region', { name: 'Will builder switch' });
    const vasco = screen.getByRole('switch', { name: 'Vasco public website chat' });
    expect(
      vasco.compareDocumentPosition(willBuilder) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('turns feedback into a helpfulness percentage', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('80%')).toBeDefined();
    expect(screen.getByText('from 10 ratings')).toBeDefined();
  });

  it('shows a dash rather than 0% when nothing has been rated', () => {
    hooks.analytics = analytics({ totalFeedbackPositive: 0, totalFeedbackNegative: 0 });
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('—')).toBeDefined();
    expect(screen.getByText('No ratings yet')).toBeDefined();
  });

  it('routes the admin to the tab where each number can be acted on', () => {
    const onNavigate = vi.fn();
    hooks.newLeads = [{ id: 'h1' }, { id: 'h2' }];
    render(<OverviewTab onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole('button', { name: /Leads waiting for a call/ }));
    fireEvent.click(screen.getByRole('button', { name: /Knowledge Vasco can use/ }));
    fireEvent.click(screen.getByRole('button', { name: /Answers rated helpful/ }));
    const website = screen.getByRole('article', { name: 'Website' });
    fireEvent.click(within(website).getByRole('button', { name: /House instructions/ }));
    fireEvent.click(within(website).getByRole('button', { name: /Libraries/ }));

    expect(onNavigate.mock.calls.map((c) => c[0])).toEqual([
      'leads',
      'knowledge',
      'feedback',
      'prompts',
      'knowledge',
    ]);
    expect(screen.getByRole('button', { name: /Leads waiting for a call/ }).textContent).toContain(
      '2',
    );
  });

  it('warns on the knowledge tile when sources are waiting to be indexed', () => {
    hooks.index = index({ pendingKbEntries: 3, activeKbCount: 3 });
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('3 sources waiting to be indexed')).toBeDefined();
  });

  it('shows the three places Vasco works, each with what it promises and can look up', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(
      screen.getAllByRole('article').map((card) => card.getAttribute('aria-labelledby')),
    ).toEqual(['surface-public', 'surface-portal', 'surface-team']);

    const portal = screen.getByRole('article', { name: 'Client portal' });
    expect(
      within(portal).getByText(
        'Their whole financial life, one question away, with their adviser behind it.',
      ),
    ).toBeDefined();
    expect(within(portal).getByText("The client's own record")).toBeDefined();
    expect(within(portal).getByText('gpt-best')).toBeDefined();
    expect(within(portal).getByText('OPENAI_VASCO_PORTAL_MODEL')).toBeDefined();
  });

  it('shows which of your libraries reach each place, with how much is live in each', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    const website = screen.getByRole('article', { name: 'Website' });
    expect(within(website).getByText('General').textContent).toBe('General12');
    expect(within(website).queryByText('Advanced')).toBeNull();
    expect(within(website).queryByText('Team only')).toBeNull();

    const team = screen.getByRole('article', { name: 'Team' });
    expect(within(team).getByText('Advanced').textContent).toBe('Advanced4');
    expect(within(team).getByText('Team only').textContent).toBe('Team only2');
  });

  it('says so when a place has no model it can answer with', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    const team = screen.getByRole('article', { name: 'Team' });
    expect(within(team).getByText('Could not be worked out')).toBeDefined();
  });

  it('warns, with the fix, when no OpenAI key is set', () => {
    hooks.surfaces = surfaces({ configured: false });
    render(<OverviewTab onNavigate={vi.fn()} />);
    const warning = screen.getByRole('alert');
    expect(warning.textContent).toContain('No OpenAI key is set');
    expect(warning.textContent).toContain('OPENAI_API_KEY');
  });

  it('offers a retry instead of empty cards when the places could not be loaded', () => {
    hooks.surfacesFailed = true;
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.queryByRole('article')).toBeNull();
    const section = screen.getByRole('region', { name: 'Where Vasco works' });
    fireEvent.click(within(section).getByRole('button', { name: 'Try again' }));
    expect(hooks.refetchSurfaces).toHaveBeenCalled();
  });

  it('lists the most asked-about topics', () => {
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText('Retirement')).toBeDefined();
    expect(screen.getByText('Tax')).toBeDefined();
    expect(screen.getByTestId('area-chart')).toBeDefined();
  });

  it('does not say "no ratings" or "nobody is waiting" before the answers are there', () => {
    hooks.analytics = null;
    hooks.analyticsLoading = true;
    hooks.newLeads = undefined;
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.queryByText('No ratings yet')).toBeNull();
    expect(screen.queryByText('Nobody is waiting right now')).toBeNull();
  });

  it('does not claim Vasco is off when its state failed to load, and locks the switch', () => {
    hooks.configFailed = true;
    hooks.analyticsFailed = true;
    render(<OverviewTab onNavigate={vi.fn()} />);
    expect(screen.getByText("Couldn't check whether Vasco is on")).toBeDefined();
    expect(screen.queryByText('Vasco is switched off on the public website')).toBeNull();
    const toggle = screen.getByRole('switch', { name: 'Vasco public website chat' });
    expect(toggle.hasAttribute('disabled') || toggle.getAttribute('data-disabled') !== null).toBe(
      true,
    );
    expect(screen.getByText("Couldn't load the conversation figures.")).toBeDefined();
  });
});
