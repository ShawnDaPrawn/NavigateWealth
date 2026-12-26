/** Integration of client and task filtering, reminder generation and printed schedules. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CalendarModule } from '../CalendarModule';

const clients = [
  {
    id: 'a',
    full_name: 'Client A',
    name: 'Client A',
    profile: { personalInformation: { dateOfBirth: '1980-01-04' } },
  },
  { id: 'b', full_name: 'Client B', name: 'Client B' },
];
const links = new Map([['t1', clients[0]]]);
const tasks = [
  { id: 't1', title: 'Check quotation', due_date: '2027-01-04', status: 'in_progress' },
  { id: 't2', title: 'Unlinked task', due_date: '2027-01-04', status: 'in_progress' },
];
vi.mock('../api', () => ({ calendarApi: { fetchEvents: async () => [] } }));
vi.mock('../../client-management', () => ({
  clientApi: { getClients: async () => ({ users: clients }) },
}));
vi.mock('@/utils/api/client', () => ({
  api: {
    get: async () => ({
      renewals: [
        {
          clientId: 'a',
          policyId: 'p1',
          providerName: 'Provider',
          categoryLabel: 'Risk',
          inceptionDate: '2019-01-04',
        },
      ],
    }),
  },
}));
vi.mock('../../tasks', () => ({ useTasks: () => ({ data: tasks }), useBoardClients: () => links }));
vi.mock('../../personnel', () => ({ useCurrentUserPermissions: () => ({ canDo: () => true }) }));
vi.mock('@/hooks/useClients', () => ({ useClients: () => ({ data: clients }) }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 4, 10));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/admin?module=calendar&date=2027-01-04&view=day']}>
        <CalendarModule />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Birthday: Client A');
  await screen.findByText(/Renewal: Provider/);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function choose(name: string, item: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  await waitFor(() => expect(screen.queryByLabelText('Loading events')).toBeNull());
}

it('filters dated tasks by their saved client link', async () => {
  expect(screen.getByText('Unlinked task')).toBeTruthy();
  await choose('Filter by client', 'Client A');
  expect(screen.getByText('Check quotation')).toBeTruthy();
  expect(screen.queryByText('Unlinked task')).toBeNull();
  await choose('Client: Client A', 'Client B');
  expect(screen.queryByText('Check quotation')).toBeNull();
  expect(screen.queryByText('Unlinked task')).toBeNull();
});

it('prints all-day reminders for the export date, recalculating the policy anniversary', async () => {
  await choose('Filter by client', 'Client A');
  await choose('Export', 'Export as PDF');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Day' }), { button: 0, ctrlKey: false });
  const times = () =>
    Array.from(document.querySelectorAll('tbody tr'), (row) => row.firstElementChild?.textContent);
  expect(times()).toEqual(['All day', 'All day', 'All day']);
  const day = screen.getByLabelText('Day');
  fireEvent.change(day, { target: { value: '2025-01-04' } });
  expect(times()).toEqual(['All day', 'All day']);
  expect(document.querySelector('tbody')?.textContent).toContain('Birthday: Client A');
  expect(document.querySelector('tbody')?.textContent).toContain('6th year');
  fireEvent.change(day, { target: { value: '2018-01-04' } });
  expect(times()).toEqual(['All day']);
  expect(document.querySelector('tbody')?.textContent).not.toContain('Renewal:');
  fireEvent.change(day, { target: { value: '2027-01-04' } });
  expect(times()).toHaveLength(3);
});
