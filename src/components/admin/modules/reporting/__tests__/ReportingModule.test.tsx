import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const perms = vi.hoisted(() => ({ canCreate: true }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_module: string, capability: string) => capability === 'create' && perms.canCreate,
  }),
}));

const defs = vi.hoisted(() => ({
  list: vi.fn(async () => [] as unknown[]),
  create: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  reportDefinitionsApi: defs,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('../components/BookInsights', () => ({
  BookInsights: () => <div data-testid="book-insights">Book figures</div>,
}));

vi.mock('../components/BookOpportunities', () => ({
  BookOpportunities: () => <div data-testid="book-opportunities">Reasons to call</div>,
}));

import { MemoryRouter } from 'react-router';
import { ReportingModule } from '../ReportingModule';

const renderModule = (path = '/admin?module=reporting') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ReportingModule />
    </MemoryRouter>,
  );

beforeEach(() => {
  perms.canCreate = true;
});

describe('ReportingModule', () => {
  it('renders the Reporting heading, its description and the report count', () => {
    renderModule();
    expect(screen.getByRole('heading', { level: 1, name: 'Reporting' })).toBeDefined();
    expect(
      screen.getByText('Generate insights and export data with custom reports.'),
    ).toBeDefined();
    expect(screen.getByText('5 reports')).toBeDefined();
    // Runs before this visit are not known: a report is not said to have never run.
    expect(screen.queryByText(/never/i)).toBeNull();
  });

  it('creates a report from the New report dialog and lists it', async () => {
    defs.create.mockResolvedValue({
      id: 'd1',
      name: 'Adviser book',
      category: 'clients',
      dataSource: 'personal-clients',
      columns: ['User ID', 'Title', 'First Name', 'Middle Name'],
      format: 'xlsx',
      createdBy: 'u',
      createdAt: '2026-11-13T00:00:00Z',
    });
    renderModule();
    fireEvent.click(screen.getByRole('button', { name: /New report/ }));
    fireEvent.change(screen.getByLabelText('Report name'), { target: { value: 'Adviser book' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create report' }));
    await waitFor(() =>
      expect(defs.create).toHaveBeenCalledWith({
        name: 'Adviser book',
        category: 'clients',
        dataSource: 'personal-clients',
        columns: ['User ID', 'Title', 'First Name', 'Middle Name'],
        format: 'xlsx',
      }),
    );
    expect(await screen.findByText('Adviser book')).toBeDefined();
    expect(screen.getByText('6 reports')).toBeDefined();
  });

  it('lists saved reports, and says so when they cannot load', async () => {
    defs.list.mockResolvedValueOnce([
      {
        id: 'd2',
        name: 'Consent check',
        category: 'compliance',
        dataSource: 'compliance-audit',
        columns: ['Client Name', 'POPIA Consent'],
        format: 'xlsx',
        createdBy: 'u',
        createdAt: '2026-11-13T00:00:00Z',
      },
    ]);
    renderModule();
    expect(await screen.findByText('Consent check')).toBeDefined();
    expect(screen.getByText('POPIA / FAIS compliance audit · 2 columns')).toBeDefined();
    cleanup();

    defs.list.mockRejectedValueOnce(new Error('down'));
    renderModule();
    expect(await screen.findByText("Couldn't load your saved reports.")).toBeDefined();
  });

  it('hides New report from people who cannot create reports', () => {
    perms.canCreate = false;
    renderModule();
    expect(screen.queryByRole('button', { name: /New report/ })).toBeNull();
  });

  it('opens a report’s settings in a centred dialog', async () => {
    renderModule();
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Applications Pipeline' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Applications Pipeline')).toBeDefined();
    expect(within(dialog).getByRole('button', { name: /Run report/ })).toBeDefined();
  });

  it('says so when a search matches no report', () => {
    renderModule();
    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: 'payroll' } });
    expect(screen.getByText('No reports found')).toBeDefined();
    expect(screen.getByText('Try another search.')).toBeDefined();
  });

  it('opens Book insights on its own tab, without the report tools', async () => {
    renderModule();
    expect(screen.queryByTestId('book-insights')).toBeNull();
    const tab = screen.getByRole('tab', { name: 'Book insights' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(await screen.findByTestId('book-insights')).toBeDefined();
    expect(screen.queryByRole('button', { name: /New report/ })).toBeNull();
  });

  it('opens straight on Book insights from a link', () => {
    renderModule('/admin?module=reporting&view=book');
    expect(screen.getByTestId('book-insights')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Book insights' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('opens Opportunities from a link, on its own tab', () => {
    renderModule('/admin?module=reporting&view=opportunities');
    expect(screen.getByTestId('book-opportunities')).toBeDefined();
    expect(screen.queryByTestId('book-insights')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Opportunities' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.queryByRole('button', { name: /New report/ })).toBeNull();
  });
});
