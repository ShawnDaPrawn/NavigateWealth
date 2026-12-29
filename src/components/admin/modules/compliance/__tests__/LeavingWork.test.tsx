/**
 * What is typed or ticked in Compliance is not lost without a question, whichever
 * way it is left: a file review, what is recorded about a relationship, the
 * details of a company or trust, and a change to the RMCP.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { ReactElement } from 'react';
import { UnsavedChangesRegistryProvider } from '../../../../shared/unsaved-changes';
import { complianceKeys } from '../../../../../utils/queryKeys';
import { complianceApi } from '../api';
import { FileReviewsView } from '../overview/FileReviewsView';
import { ConfigPage } from '../rmcp/ConfigPage';
import { EntityPage } from '../rmcp/EntityPage';
import { SubjectPage } from '../rmcp/SubjectPage';
import { PAYMENT_OPTIONS } from '../rmcp/subject/relationshipOptions';
import { liveConfig, record } from '../rmcp/__tests__/b2Fixtures';
import { spyPages } from '../rmcp/__tests__/b2Harness';
import { completeCompany } from '../rmcp/__tests__/entityFixtures';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false, canDo: () => true }),
}));
vi.mock('../subjects', async () => {
  const { person, staffPerson } = await import('../rmcp/__tests__/b2Fixtures');
  const people = [person(), staffPerson()];
  return {
    usePeople: () => ({
      people,
      byId: new Map(people.map((p) => [p.id, p])),
      staffName: (id: string) => people.find((p) => p.id === id)?.name ?? '',
      isLoading: false,
    }),
  };
});
vi.mock('../rmcp/StartReportDialog', () => ({ StartReportDialog: () => null }));
vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  complianceApi: {
    rmcp: vi.fn(),
    rmcpVersion: vi.fn(),
    subject: vi.fn(),
    lists: vi.fn(),
    updateSubject: vi.fn(),
    entities: vi.fn(),
    updateEntity: vi.fn(),
    fileReviews: vi.fn(),
    addFileReview: vi.fn(),
  },
}));

const api = vi.mocked(complianceApi);
const HERE = '/admin?module=compliance';

function show(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [{ path: '*', element: <UnsavedChangesRegistryProvider>{ui}</UnsavedChangesRegistryProvider> }],
    { initialEntries: [HERE] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router, goTo: (address: string) => act(() => router.navigate(address)) };
}

const question = () => screen.queryByRole('alertdialog', { name: 'Unsaved Changes' });
const answer = (name: string) => fireEvent.click(within(question()!).getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typed = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const openSection = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Compliance record sections' })).getByRole(
      'button',
      { name: new RegExp(`^${name}`) },
    ),
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.rmcp.mockResolvedValue({ live: liveConfig(), draft: null, versions: [] });
  api.rmcpVersion.mockResolvedValue(liveConfig());
  api.lists.mockResolvedValue({ lists: [], alerts: [] });
  api.subject.mockResolvedValue({ record: record(), reports: [] });
  api.updateSubject.mockResolvedValue(record());
  api.entities.mockResolvedValue([completeCompany()]);
  api.updateEntity.mockResolvedValue(completeCompany());
  api.fileReviews.mockResolvedValue({ reviews: [], checks: ['Needs analysis on file'] });
});

describe('a file review', () => {
  async function begin() {
    const page = show(<FileReviewsView pages={spyPages()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a review' }));
    return page;
  }

  it('asks before the page is left with files that were checked, and keeps them', async () => {
    const { router, goTo } = await begin();
    fireEvent.click(screen.getByRole('button', { name: /^Add Thandi/ }));
    await goTo(`${HERE}&tab=registers`);
    expect(question()).toBeTruthy();
    // Nothing of a review can be stored half way.
    expect(within(question()!).queryByRole('button', { name: 'Save & Leave' })).toBeNull();
    answer('Stay on Page');
    expect(router.state.location.search).toBe('?module=compliance');
    expect(screen.getByRole('region', { name: /^File: Thandi/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back to file reviews' }));
    answer('Discard Changes');
    expect(await screen.findByRole('button', { name: 'Start a review' })).toBeTruthy();
  });

  it('asks nothing while no file is picked', async () => {
    const { router, goTo } = await begin();
    await goTo(`${HERE}&tab=registers`);
    expect(question()).toBeNull();
    expect(router.state.location.search).toContain('tab=registers');
  });
});

describe('what is recorded about a relationship', () => {
  async function open() {
    const page = show(
      <SubjectPage subject={{ kind: 'individual', id: 'c1' }} pages={spyPages()} />,
    );
    await screen.findByRole('navigation', { name: 'Compliance record sections' });
    openSection('Relationship');
    return page;
  }

  it('asks before another section is opened, and can save on the way', async () => {
    await open();
    type('Why they came to us', 'Saving for a house');
    openSection('Reports');
    expect(question()).toBeTruthy();
    answer('Stay on Page');
    expect(typed('Why they came to us')).toBe('Saving for a house');

    openSection('Reports');
    answer('Save & Leave');
    await waitFor(() =>
      expect(api.updateSubject).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({ purpose: 'Saving for a house' }),
      ),
    );
    await waitFor(() => expect(screen.queryByLabelText('Why they came to us')).toBeNull());
  });

  it('asks before another page is opened', async () => {
    const { router, goTo } = await open();
    type('Why they came to us', 'Saving for a house');
    await goTo('/admin?module=tasks');
    expect(question()).toBeTruthy();
    answer('Discard Changes');
    await waitFor(() => expect(router.state.location.search).toBe('?module=tasks'));
    expect(api.updateSubject).not.toHaveBeenCalled();
  });

  it('keeps what is typed when a colleague changes another part of the record', async () => {
    const { client } = await open();
    type('Why they came to us', 'Saving for a house');
    api.subject.mockResolvedValue({
      record: record({ purpose: 'Cover', expectedPayments: PAYMENT_OPTIONS[1] }),
      reports: [],
    });
    await act(() => client.invalidateQueries({ queryKey: complianceKeys.all }));
    await waitFor(() =>
      expect(screen.getByLabelText('Expected payments').textContent).toBe(PAYMENT_OPTIONS[1]),
    );
    expect(typed('Why they came to us')).toBe('Saving for a house');
  });
});

describe('the details of a company', () => {
  async function open() {
    const page = show(<EntityPage subject={{ kind: 'company', id: 'e1' }} pages={spyPages()} />);
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    openSection('Details');
    return page;
  }

  it('asks before another section is opened, and stays when they cannot be saved', async () => {
    await open();
    type('Contact email', 'accounts@acme');
    openSection('Summary');
    expect(question()).toBeTruthy();
    answer('Save & Leave');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter a full email address for the contact person, like name@example.com.',
    );
    expect(api.updateEntity).not.toHaveBeenCalled();

    type('Contact email', 'accounts@acme.example');
    openSection('Summary');
    answer('Save & Leave');
    await waitFor(() =>
      expect(api.updateEntity).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ contactEmail: 'accounts@acme.example' }),
      ),
    );
    await waitFor(() => expect(screen.queryByLabelText('Contact email')).toBeNull());
  });

  it('keeps what is typed when a colleague corrects another field', async () => {
    const { client } = await open();
    type('Contact person', 'Naledi');
    api.entities.mockResolvedValue([completeCompany({ taxNumber: '9000000000' })]);
    await act(() => client.invalidateQueries({ queryKey: complianceKeys.all }));
    await waitFor(() => expect(typed('Tax number')).toBe('9000000000'));
    expect(typed('Contact person')).toBe('Naledi');
  });

  it('asks nothing when a change was taken back', async () => {
    await open();
    type('Contact person', 'Naledi');
    type('Contact person', '');
    openSection('Summary');
    expect(question()).toBeNull();
    expect(screen.queryByLabelText('Contact person')).toBeNull();
  });
});

describe('the RMCP configuration', () => {
  it('asks before the browser goes elsewhere, not between its own sections', async () => {
    const { router, goTo } = show(<ConfigPage pages={spyPages()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Roles and training' }));
    type('Compliance officer', 'Nomsa Dlamini');
    fireEvent.click(screen.getByRole('button', { name: 'Ratings and due diligence' }));
    expect(question()).toBeNull();

    await goTo('/admin?module=tasks');
    expect(question()).toBeTruthy();
    answer('Stay on Page');
    fireEvent.click(screen.getByRole('button', { name: 'Roles and training' }));
    expect(typed('Compliance officer')).toBe('Nomsa Dlamini');

    await goTo('/admin?module=tasks');
    answer('Discard Changes');
    await waitFor(() => expect(router.state.location.search).toBe('?module=tasks'));
  });
});
