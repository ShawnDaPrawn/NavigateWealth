/**
 * Opportunities: the clients worth a call, the reason, and a list to take away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { BookInsightsReport, BookOpportunity, BookOpportunityPerson } from '../../types';

const book = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../api', () => ({ bookInsightsApi: book }));

// Radix Select does not open in jsdom; a native select exercises the same handler.
vi.mock('../../../../../ui/select', () => {
  const Select = ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <select aria-label="Adviser" value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  );
  const Passthrough = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return {
    Select,
    SelectContent: Passthrough,
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
      <option value={value}>{children}</option>
    ),
  };
});

import { BookOpportunities } from '../BookOpportunities';

const person = (
  clientId: string,
  name: string,
  adviser: string,
  size = 0,
): BookOpportunityPerson => ({
  clientId,
  name,
  adviser,
  size,
  detail: size ? 'Age 58 · R 4.2 m in retirement funds' : 'Age 41 · no life cover captured',
});

const RETIREMENT: BookOpportunity = {
  id: 'approaching-retirement',
  title: 'Within ten years of retirement, with retirement funds here',
  conversation: 'The decisions that shape their retirement income are coming up.',
  sizeLabel: 'Retirement assets',
  people: 2,
  size: 6_200_000,
  notAssessed: 4,
  needs: 'a date of birth',
  clients: [
    person('c1', 'Lerato Mokoena', 'Thandi Nkosi', 4_200_000),
    person('c2', 'Pieter Botha', 'Johan Botha', 2_000_000),
  ],
};

const many = Array.from({ length: 12 }, (_, index) =>
  person(`n${index}`, `Client ${index + 1}`, 'Thandi Nkosi'),
);
const NO_COVER: BookOpportunity = {
  id: 'no-life-cover',
  title: 'No life cover on record',
  conversation: 'They hold other products here, and no life cover has been captured.',
  sizeLabel: null,
  people: 12,
  size: 0,
  notAssessed: 0,
  needs: 'a date of birth',
  clients: many,
};

const APPLICANTS: BookOpportunity = {
  id: 'applicants-waiting',
  title: 'Applicants not yet clients',
  conversation: 'They started an application and have not been approved.',
  sizeLabel: null,
  people: 1,
  size: 0,
  notAssessed: 0,
  needs: null,
  clients: [person('a1', 'Aisha Khan', 'Unassigned')],
};

const NOBODY: BookOpportunity = { ...NO_COVER, id: 'nothing-on-record', people: 0, clients: [] };

const report = (opportunities: BookOpportunity[]) =>
  ({ opportunities }) as unknown as BookInsightsReport;

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/admin?module=reporting&view=opportunities']}>
        <BookOpportunities />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  book.get.mockReset();
  book.get.mockResolvedValue(report([RETIREMENT, NO_COVER, APPLICANTS, NOBODY]));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BookOpportunities', () => {
  it('shows a loading state, then how many people are worth a call and the largest conversation', async () => {
    show();
    expect(screen.getByLabelText('Loading opportunities')).toBeDefined();

    const summary = await screen.findByRole('region', { name: 'Summary' });
    // 2 + 12 + 1 distinct people, across the three screens that flag someone.
    expect(within(summary).getByText('15')).toBeDefined();
    expect(within(summary).getByText('Across 3 reasons to call')).toBeDefined();
    expect(within(summary).getByText('R 6.2 m')).toBeDefined();
    expect(book.get).toHaveBeenCalledWith('all');
  });

  it('lists only the screens that flag someone, with the first one open', async () => {
    show();
    const list = await screen.findByRole('list', { name: 'Reasons to call' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);

    const first = screen.getByRole('button', { name: /Within ten years of retirement/ });
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(first.textContent).toContain('2 people');
    expect(first.textContent).toContain('R 6.2 m · retirement assets');
    expect(
      screen.getByRole('button', { name: /No life cover on record/ }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('names each person, links to their profile and shows what the record says', async () => {
    show();
    const link = await screen.findByRole('link', { name: 'Lerato Mokoena' });
    expect(link.getAttribute('href')).toBe('/admin?module=clients&clientId=c1');

    const row = screen.getByRole('row', { name: /Lerato Mokoena/ });
    expect(within(row).getByText('Thandi Nkosi')).toBeDefined();
    expect(within(row).getByText('Age 58 · R 4.2 m in retirement funds')).toBeDefined();
    expect(within(row).getByText('R 4 200 000')).toBeDefined();
    expect(
      screen.getByText('4 more people could not be checked: no date of birth on their profile.'),
    ).toBeDefined();
  });

  it('opens another list on request, shows ten people and then all of them', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /No life cover on record/ }));

    expect(screen.queryByRole('link', { name: 'Lerato Mokoena' })).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Client \d+$/ })).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('link', { name: /^Client \d+$/ })).toHaveLength(12);

    // Closing it leaves every list closed.
    fireEvent.click(screen.getByRole('button', { name: /No life cover on record/ }));
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('narrows to one adviser’s people', async () => {
    show();
    const summary = await screen.findByRole('region', { name: 'Summary' });
    fireEvent.change(screen.getByLabelText('Adviser'), { target: { value: 'Johan Botha' } });

    expect(within(summary).getByText('Across 1 reason to call')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Pieter Botha' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Lerato Mokoena' })).toBeNull();
    expect(screen.queryByText(/could not be checked/)).toBeNull();
  });

  it('downloads a call list for the open screen', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return 'blob:call-list';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    show();
    fireEvent.click(await screen.findByRole('button', { name: /Download call list/ }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(await created[0].text()).toContain('Lerato Mokoena,Thandi Nkosi');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:call-list');
  });

  it('links to Ask Vasco, which answers from the same lists', async () => {
    show();
    const link = await screen.findByRole('link', { name: 'Ask Vasco about these' });
    expect(link.getAttribute('href')).toBe('/admin?module=advice-engine');
  });

  it('says so when nothing is flagged', async () => {
    book.get.mockResolvedValue(report([NOBODY]));
    show();
    expect(await screen.findByText('Nothing flagged')).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Reasons to call' })).toBeNull();
  });

  it('offers a retry when the lists cannot be loaded, and refreshes on request', async () => {
    book.get.mockRejectedValueOnce(new Error('The server is busy'));
    show();
    expect(await screen.findByText("Couldn't load the opportunities")).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    await screen.findByRole('list', { name: 'Reasons to call' });

    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(book.get).toHaveBeenCalledTimes(3));
  });
});
