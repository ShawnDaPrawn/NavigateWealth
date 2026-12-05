/**
 * Book insights: totals, one breakdown at a time, and the trend.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type {
  BookDimension,
  BookGroup,
  BookInsightsReport,
  BookMeasure,
  BookScope,
} from '../../types';

const book = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../api', () => ({ bookInsightsApi: book }));

// recharts measures its container; jsdom has no layout. Stub the chart.
vi.mock('recharts', () => {
  const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return {
    ResponsiveContainer: Passthrough,
    LineChart: ({ data }: { data: unknown[] }) => (
      <div data-testid="trend-chart" data-points={data.length} />
    ),
    Line: Nothing,
    XAxis: Nothing,
    YAxis: Nothing,
    CartesianGrid: Nothing,
    Tooltip: Nothing,
  };
});

import { BookInsights } from '../BookInsights';

const MEASURE_LABELS: Record<BookMeasure, string> = {
  assetsUnderManagement: 'Assets under management',
  retirementAssets: 'Retirement assets',
  investmentAssets: 'Investment assets',
  lifeCover: 'Life cover',
  disabilityCover: 'Disability cover',
  severeIllnessCover: 'Severe illness cover',
  incomeProtection: 'Income protection',
  monthlyPremiums: 'Monthly premiums',
  monthlyContributions: 'Monthly contributions',
};

const DIMENSION_LABELS: Record<BookDimension, string> = {
  ageBand: 'Age band',
  gender: 'Gender',
  maritalStatus: 'Marital status',
  province: 'Province',
  employmentStatus: 'Employment status',
  incomeBand: 'Income band',
  relationship: 'Relationship',
  adviser: 'Adviser',
};

const measures = (
  over: Partial<Record<BookMeasure, number>> = {},
): Record<BookMeasure, number> => ({
  assetsUnderManagement: 0,
  retirementAssets: 0,
  investmentAssets: 0,
  lifeCover: 0,
  disabilityCover: 0,
  severeIllnessCover: 0,
  incomeProtection: 0,
  monthlyPremiums: 0,
  monthlyContributions: 0,
  ...over,
});

const group = (
  label: string,
  people: number,
  over: Partial<Record<BookMeasure, number>> = {},
): BookGroup => ({
  label,
  people,
  withPolicies: people,
  policies: people * 2,
  measures: measures(over),
});

function report(over: Partial<BookInsightsReport> = {}): BookInsightsReport {
  const dimensions = Object.keys(DIMENSION_LABELS) as BookDimension[];
  return {
    generatedAt: '2026-12-05T08:00:00.000Z',
    scope: 'all',
    totals: {
      ...group('Total', 10, {
        assetsUnderManagement: 12_400_000,
        retirementAssets: 8_000_000,
        investmentAssets: 4_400_000,
        lifeCover: 30_000_000,
        disabilityCover: 9_500_000,
        severeIllnessCover: 2_000_000,
        incomeProtection: 180_000,
      }),
      withPolicies: 7,
      policies: 21,
    },
    counts: { people: 10, clients: 6, applicants: 4 },
    breakdowns: {
      ...(Object.fromEntries(dimensions.map((id) => [id, []])) as unknown as Record<
        BookDimension,
        BookGroup[]
      >),
      ageBand: [
        group('35–44', 4, { assetsUnderManagement: 9_300_000, lifeCover: 20_000_000 }),
        group('45–54', 3, { assetsUnderManagement: 3_100_000, lifeCover: 10_000_000 }),
        group('Not recorded', 3),
      ],
      gender: [group('Female', 6, { assetsUnderManagement: 7_000_000 })],
    },
    completeness: {
      ...(Object.fromEntries(dimensions.map((id) => [id, 10])) as Record<BookDimension, number>),
      ageBand: 7,
    },
    history: [],
    opportunities: [],
    labels: { measures: MEASURE_LABELS, dimensions: DIMENSION_LABELS },
    ...over,
  };
}

function show(path = '/admin?module=reporting&view=book') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <BookInsights />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  book.get.mockReset();
  book.get.mockImplementation(async (scope: BookScope) => report({ scope }));
});

describe('BookInsights', () => {
  it('shows a loading state, then the headline totals', async () => {
    show();
    expect(screen.getByLabelText('Loading the book figures')).toBeDefined();

    const totals = await screen.findByRole('region', { name: 'Totals' });
    expect(within(totals).getByText('R 12.4 m')).toBeDefined();
    expect(within(totals).getByText('R 8 m retirement · R 4.4 m investments')).toBeDefined();
    expect(within(totals).getByText('R 30 m')).toBeDefined();
    expect(within(totals).getByText('R 9.5 m')).toBeDefined();
    expect(within(totals).getByText('7 with a policy · 21 policies')).toBeDefined();
    // The exact figure is one hover away from the short one.
    expect(within(totals).getByText('R 12.4 m').getAttribute('title')).toBe('R 12 400 000');
  });

  it('breaks the chosen figure down by age band, with each group’s share', async () => {
    show();
    const table = await screen.findByRole('table');
    expect(
      screen.getByRole('heading', { name: 'Assets under management by age band' }),
    ).toBeDefined();

    const row = within(table).getByRole('row', { name: /^35–44/ });
    expect(within(row).getByText('R 9.3 m')).toBeDefined();
    expect(within(row).getByText('75%')).toBeDefined();
    expect(within(table).getByRole('row', { name: /^Total/ }).textContent).toContain(
      'R 12 400 000',
    );
  });

  it('says how complete the demographic is when some profiles do not record it', async () => {
    show();
    expect(await screen.findByText(/Age band is recorded for 7 of 10 people/)).toBeDefined();
  });

  it('opens on the breakdown named in the link, and stays quiet when it is complete', async () => {
    show('/admin?module=reporting&view=book&by=gender');
    expect(
      await screen.findByRole('heading', { name: 'Assets under management by gender' }),
    ).toBeDefined();
    expect(screen.getByRole('row', { name: /^Female/ })).toBeDefined();
    expect(screen.queryByText(/is recorded for/)).toBeNull();
  });

  it('says so when a breakdown has nobody in it', async () => {
    show('/admin?module=reporting&view=book&by=province');
    expect(await screen.findByText('Nobody in this group yet.')).toBeDefined();
  });

  it('asks the server again when the scope changes', async () => {
    show();
    const clients = await screen.findByRole('tab', { name: /^Clients/ });
    expect(clients.textContent).toContain('6');
    fireEvent.mouseDown(clients);
    fireEvent.click(clients);
    await waitFor(() => expect(book.get).toHaveBeenCalledWith('clients'));
  });

  it('reads the scope from the link', async () => {
    show('/admin?module=reporting&view=book&scope=applicants');
    await screen.findByRole('table');
    expect(book.get).toHaveBeenCalledWith('applicants');
  });

  it('explains that the trend starts today until there are two days to join', async () => {
    show();
    expect(await screen.findByText(/The trend starts here/)).toBeDefined();
    expect(screen.queryByTestId('trend-chart')).toBeNull();
  });

  it('draws the trend once two days are recorded, skipping days without the figure', async () => {
    book.get.mockResolvedValue(
      report({
        history: [
          {
            date: '2026-12-03',
            recordedAt: '2026-12-03T06:00:00Z',
            people: 9,
            clients: 5,
            applicants: 4,
            measures: { assetsUnderManagement: 11_000_000 },
          },
          {
            date: '2026-12-04',
            recordedAt: '2026-12-04T06:00:00Z',
            people: 10,
            clients: 6,
            applicants: 4,
            measures: { lifeCover: 30_000_000 },
          },
          {
            date: '2026-12-05',
            recordedAt: '2026-12-05T06:00:00Z',
            people: 10,
            clients: 6,
            applicants: 4,
            measures: { assetsUnderManagement: 12_400_000 },
          },
        ],
      }),
    );
    show();
    const chart = await screen.findByTestId('trend-chart');
    expect(chart.getAttribute('data-points')).toBe('2');
    expect(
      screen.getByRole('heading', { name: 'Assets under management, whole book, day by day' }),
    ).toBeDefined();
  });

  it('refreshes on request', async () => {
    show();
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(book.get).toHaveBeenCalledTimes(2));
  });

  it('offers a retry when the figures cannot be loaded', async () => {
    book.get.mockRejectedValueOnce(new Error('The server is busy'));
    show();
    expect(await screen.findByText("Couldn't load the book figures")).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByRole('table')).toBeDefined();
  });
});
