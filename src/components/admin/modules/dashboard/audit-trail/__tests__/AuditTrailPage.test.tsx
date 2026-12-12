import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AdminAuditEntry, AuditActor } from '../../types';

const api = vi.hoisted(() => ({
  getPage: vi.fn(),
  getActors: vi.fn(),
  getAll: vi.fn(),
}));
vi.mock('../../api', () => ({
  adminAuditApi: {
    getPage: (...args: unknown[]) => api.getPage(...args),
    getActors: () => api.getActors(),
    getAll: (...args: unknown[]) => api.getAll(...args),
  },
}));

const toasts = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

import { AuditTrailPage } from '../AuditTrailPage';

const THANDI = '237f11af-71d5-4c74-80c1-ff7bd78eb03f';

const entry = (over: Partial<AdminAuditEntry> = {}): AdminAuditEntry => ({
  id: 'e1',
  timestamp: '2026-11-14T21:38:03.000Z',
  actorId: THANDI,
  actorType: 'staff',
  actorRole: 'super_admin',
  actorName: 'Thandi Mokoena',
  category: 'configuration',
  action: 'legal_document_published',
  summary: 'Legal document published: website-disclaimer',
  severity: 'info',
  entityType: 'legal_document',
  entityId: 'website-disclaimer',
  metadata: { versionNumber: 4 },
  route: 'POST /make-server-91ed8379/resources/admin/legal-documents/website-disclaimer/publish',
  requestId: 'req-12345678',
  ...over,
});

const actors: AuditActor[] = [
  {
    actorId: THANDI,
    actorType: 'staff',
    actorRole: 'super_admin',
    actorName: 'Thandi Mokoena',
    entries: 538,
    lastAt: '2026-12-11T10:00:00.000Z',
  },
  {
    actorId: 'system',
    actorType: 'staff',
    actorRole: 'admin',
    entries: 626,
    lastAt: '2026-11-18T10:00:00.000Z',
  },
];

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(url = '/admin?view=audit', onBack = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <AuditTrailPage onBack={onBack} />
        <Search />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onBack };
}

const params = () =>
  Object.fromEntries(new URLSearchParams(screen.getByTestId('search').textContent ?? ''));

beforeEach(() => {
  // jsdom cannot follow the download link the export clicks.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  api.getPage.mockResolvedValue({ entries: [entry()], total: 1 });
  api.getActors.mockResolvedValue(actors);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Audit trail', () => {
  it('names the person who acted, with their role', async () => {
    renderAt();
    const row = await screen.findByRole('button', {
      name: 'Open details: Legal document published: website-disclaimer',
    });
    expect(within(row).getByText('Thandi Mokoena')).toBeDefined();
    expect(within(row).getByText('Super admin')).toBeDefined();
    expect(within(row).getByText('14 Nov 2026')).toBeDefined();
    expect(screen.getByText('1 entry')).toBeDefined();
  });

  it('says so when an older entry recorded no person', async () => {
    api.getPage.mockResolvedValue({
      entries: [entry({ actorId: 'system', actorRole: 'admin', actorName: undefined })],
      total: 1,
    });
    renderAt();
    const row = await screen.findByRole('button', { name: /Open details/ });
    expect(within(row).getByText('Admin')).toBeDefined();
    expect(within(row).getByText('Name not recorded')).toBeDefined();
  });

  it('asks the server for page 1 of everything by default', async () => {
    renderAt();
    await waitFor(() => expect(api.getPage).toHaveBeenCalledWith({ limit: 50 }));
  });

  it('reads every filter from the address and sends it to the server', async () => {
    renderAt(
      `/admin?view=audit&q=consent&person=${THANDI}&category=security&severity=warning&when=custom&from=2026-11-01&to=2026-11-14&page=3`,
    );
    await waitFor(() => expect(api.getPage).toHaveBeenCalled());
    expect(api.getPage).toHaveBeenCalledWith({
      search: 'consent',
      actor: THANDI,
      category: 'security',
      severity: 'warning',
      from: new Date(2026, 10, 1).toISOString(),
      to: new Date(2026, 10, 15).toISOString(),
      limit: 50,
      offset: 100,
    });
    expect((screen.getByLabelText('Search the audit trail') as HTMLInputElement).value).toBe(
      'consent',
    );
    expect(await screen.findByRole('button', { name: 'Person: Thandi Mokoena' })).toBeDefined();
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-11-01');
  });

  it('ignores a filter value it does not know', async () => {
    renderAt(
      '/admin?view=audit&category=nonsense&severity=loud&when=forever&from=14/11/2026&page=-2',
    );
    await waitFor(() => expect(api.getPage).toHaveBeenCalledWith({ limit: 50 }));
  });

  it('searches the whole log on the server once typing pauses, back on page 1', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt('/admin?view=audit&page=4');
    await waitFor(() => expect(api.getPage).toHaveBeenCalledWith({ limit: 50, offset: 150 }));
    fireEvent.change(screen.getByLabelText('Search the audit trail'), {
      target: { value: 'newsletter' },
    });
    // Not yet: the address follows the pause, not each keystroke.
    expect(params().q).toBeUndefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    await waitFor(() =>
      expect(api.getPage).toHaveBeenLastCalledWith({ search: 'newsletter', limit: 50 }),
    );
    expect(params()).toEqual({ view: 'audit', q: 'newsletter' });
  });

  it('pages through the log and keeps the page in the address', async () => {
    api.getPage.mockResolvedValue({ entries: [entry()], total: 1390 });
    renderAt();
    expect(await screen.findByText(/Page 1 of 28/)).toBeDefined();
    expect(screen.getByText(/1–50 of 1,390/)).toBeDefined();
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.getPage).toHaveBeenLastCalledWith({ limit: 50, offset: 50 }));
    expect(params()).toEqual({ view: 'audit', page: '2' });
    expect(await screen.findByText(/51–100 of 1,390/)).toBeDefined();
  });

  it('goes to the last page when the address asks for one past the end', async () => {
    api.getPage.mockImplementation(async (filters: { offset?: number }) =>
      (filters.offset ?? 0) >= 120
        ? { entries: [], total: 120 }
        : { entries: [entry()], total: 120 },
    );
    renderAt('/admin?view=audit&page=9');
    expect(screen.queryByText(/No audit entries yet/)).toBeNull();
    expect(await screen.findByText(/101–120 of 120/)).toBeDefined();
    expect(screen.getByText(/Page 3 of 3/)).toBeDefined();
    expect(params()).toEqual({ view: 'audit', page: '3' });
    expect(screen.queryByText(/No audit entries yet/)).toBeNull();
    expect(await screen.findByText('Thandi Mokoena')).toBeDefined();
  });

  it('goes back to page 1 when a later page has nothing and no total', async () => {
    api.getPage.mockImplementation(async (filters: { offset?: number }) =>
      filters.offset ? { entries: [], total: 0 } : { entries: [entry()], total: 40 },
    );
    renderAt('/admin?view=audit&page=2');
    expect(await screen.findByText(/1–40 of 40/)).toBeDefined();
    expect(params()).toEqual({ view: 'audit' });
  });

  it('clears every filter at once', async () => {
    renderAt('/admin?view=audit&category=security&when=7d&page=2&module=dashboard');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(params()).toEqual({ view: 'audit', module: 'dashboard' }));
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('opens an entry in full: who, the record, the details and the request', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: /Open details/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Legal document published: website-disclaimer')).toBeDefined();
    expect(within(dialog).getByText('Thandi Mokoena')).toBeDefined();
    expect(within(dialog).getByText('legal_document_published')).toBeDefined();
    expect(within(dialog).getByText('website-disclaimer')).toBeDefined();
    expect(within(dialog).getByText('Version number')).toBeDefined();
    expect(within(dialog).getByText('4')).toBeDefined();
    expect(within(dialog).getByText('req-12345678')).toBeDefined();
    expect(within(dialog).getByText(THANDI)).toBeDefined();
  });

  it('opens an entry from the keyboard', async () => {
    renderAt();
    fireEvent.keyDown(await screen.findByRole('button', { name: /Open details/ }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it('exports everything the filters match, not just the page on screen', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    api.getPage.mockResolvedValue({ entries: [entry()], total: 720 });
    api.getAll.mockResolvedValue({
      entries: [entry(), entry({ id: 'e2' })],
      total: 2,
      truncated: false,
    });
    renderAt('/admin?view=audit&category=configuration&page=2');
    await screen.findByText('720 entries');
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Exported 2 entries'));
    // The filters, without the page.
    expect(api.getAll).toHaveBeenCalledWith({ category: 'configuration' });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('says when an export was cut short', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    api.getAll.mockResolvedValue({ entries: [entry()], total: 25_000, truncated: true });
    renderAt();
    await screen.findByText('1 entry');
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(toasts.warning).toHaveBeenCalled());
    expect(toasts.warning.mock.calls[0][0]).toContain('of 25,000 entries');
  });

  it('does not offer an export of nothing', async () => {
    api.getPage.mockResolvedValue({ entries: [], total: 0 });
    renderAt();
    expect(await screen.findByText('No audit entries yet')).toBeDefined();
    expect((screen.getByRole('button', { name: 'Export CSV' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
