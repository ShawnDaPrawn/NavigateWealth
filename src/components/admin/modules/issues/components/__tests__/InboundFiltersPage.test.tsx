/**
 * InboundFiltersPage — the rules that drop browser reports.
 *
 * issues/api is mocked: no HTTP.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import type { InboundFilter } from '@/shared/quality/inboundFilters';

vi.mock('@/components/admin/modules/issues/api', () => ({
  fetchInboundFilters: vi.fn(),
  createInboundFilter: vi.fn(),
  deleteInboundFilter: vi.fn(),
  fetchIssueEvents: vi.fn(),
  fetchIssueInsights: vi.fn(),
  fetchIssueOverview: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import {
  createInboundFilter,
  deleteInboundFilter,
  fetchInboundFilters,
} from '@/components/admin/modules/issues/api';
import { toast } from 'sonner';
import { InboundFiltersPage } from '../InboundFiltersPage';

const widget: InboundFilter = {
  id: '11111111-1111-4111-8111-111111111111',
  field: 'message',
  value: 'Widget bridge',
  note: 'A browser extension, not our code',
  createdAt: '2026-12-01T08:00:00Z',
  dropped: 12,
  lastDroppedAt: '2026-12-06T09:00:00Z',
};
const legacy: InboundFilter = {
  id: '22222222-2222-4222-8222-222222222222',
  field: 'page',
  value: '/resources/legacy-form',
  createdAt: '2026-12-05T08:00:00Z',
  dropped: 0,
};

const onClose = vi.fn();

function renderPage() {
  return renderWithQueryClient(<InboundFiltersPage onClose={onClose} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchInboundFilters).mockResolvedValue([widget, legacy]);
  vi.mocked(createInboundFilter).mockResolvedValue(undefined);
  vi.mocked(deleteInboundFilter).mockResolvedValue(undefined);
});

describe('InboundFiltersPage', () => {
  it('lists each filter with what it has dropped', async () => {
    renderPage();

    expect(await screen.findByText('Widget bridge')).toBeTruthy();
    expect(screen.getByText('2 filters')).toBeTruthy();
    expect(screen.getByText('A browser extension, not our code')).toBeTruthy();
    expect(screen.getByText(/12 reports dropped, the last on 06 Dec 2026/)).toBeTruthy();
    expect(screen.getByText(/Nothing dropped yet/)).toBeTruthy();
  });

  it('adds a filter and clears the form', async () => {
    renderPage();
    await screen.findByText('Widget bridge');

    fireEvent.click(screen.getByRole('radio', { name: 'The page address' }));
    const value = screen.getByLabelText('Drop the report when it contains') as HTMLInputElement;
    fireEvent.change(value, { target: { value: '  /old-calculator ' } });
    fireEvent.change(screen.getByLabelText('Why (optional)'), { target: { value: 'Retired' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));

    await waitFor(() => expect(createInboundFilter).toHaveBeenCalled());
    expect(vi.mocked(createInboundFilter).mock.calls[0][0]).toEqual({
      field: 'page',
      value: '/old-calculator',
      note: 'Retired',
    });
    await waitFor(() => expect(value.value).toBe(''));
    expect(toast.success).toHaveBeenCalledWith('Filter added');
  });

  it('will not add text too short to mean anything', async () => {
    renderPage();
    await screen.findByText('Widget bridge');

    const add = screen.getByRole('button', { name: 'Add filter' });
    expect(add.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Drop the report when it contains'), {
      target: { value: 'err' },
    });
    expect(add.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Drop the report when it contains'), {
      target: { value: 'erro' },
    });
    expect(add.hasAttribute('disabled')).toBe(false);
  });

  it('says why a filter could not be added', async () => {
    vi.mocked(createInboundFilter).mockRejectedValue(new Error('That filter already exists.'));
    renderPage();
    await screen.findByText('Widget bridge');

    fireEvent.change(screen.getByLabelText('Drop the report when it contains'), {
      target: { value: 'Widget bridge' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't add the filter", {
        description: 'That filter already exists.',
      }),
    );
  });

  it('removes a filter', async () => {
    renderPage();
    await screen.findByText('Widget bridge');

    fireEvent.click(screen.getByRole('button', { name: 'Remove the filter for Widget bridge' }));

    await waitFor(() => expect(deleteInboundFilter).toHaveBeenCalled());
    expect(vi.mocked(deleteInboundFilter).mock.calls[0][0]).toBe(widget.id);
  });

  it('stops offering more once the list is full', async () => {
    vi.mocked(fetchInboundFilters).mockResolvedValue(
      Array.from({ length: 25 }, (_, index) => ({
        ...legacy,
        id: `id-${index}`,
        value: `/page-${index}`,
      })),
    );
    renderPage();

    expect(await screen.findByText(/The list holds 25 filters/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Drop the report when it contains'), {
      target: { value: '/another' },
    });
    expect(screen.getByRole('button', { name: 'Add filter' }).hasAttribute('disabled')).toBe(true);
  });

  it('says so when there are none, and offers a retry when they cannot be loaded', async () => {
    vi.mocked(fetchInboundFilters).mockResolvedValueOnce([]);
    const { unmount } = renderPage();
    expect(await screen.findByText('No filters')).toBeTruthy();
    unmount();

    vi.mocked(fetchInboundFilters).mockRejectedValueOnce(new Error('boom'));
    renderPage();
    expect(await screen.findByText("Couldn't load the filters")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Widget bridge')).toBeTruthy();
  });

  it('goes back to the issues', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Back to issues' }));
    expect(onClose).toHaveBeenCalled();
  });
});
