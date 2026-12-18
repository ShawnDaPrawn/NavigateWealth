/**
 * Adding the missing legal documents: moved from the forms page's menu to the
 * Legal tab in 2026-12. It reports what it added and refreshes the lists.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, renderWithQueryClient } from '@/test/utils';
import { toast } from 'sonner';

const seedLegalDocuments = vi.hoisted(() => vi.fn());
vi.mock('@/components/admin/modules/resources/api', () => ({
  resourcesApi: { seedLegalDocuments },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { SeedLegalDocuments } from '../SeedLegalDocuments';

beforeEach(() => vi.clearAllMocks());

const press = () =>
  fireEvent.click(screen.getByRole('button', { name: /Add missing documents|Adding/ }));

describe('SeedLegalDocuments', () => {
  it('adds what is missing, says what it skipped, and refreshes the lists', async () => {
    seedLegalDocuments.mockResolvedValueOnce({ seeded: 2, skipped: 1, total: 3 });
    const { queryClient } = renderWithQueryClient(<SeedLegalDocuments />);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    press();
    expect(screen.getByRole('button', { name: 'Adding' })).toHaveProperty('disabled', true);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('2 legal documents added', {
        description: '1 already existed and were skipped.',
      }),
    );
    expect(seedLegalDocuments.mock.calls[0][0].length).toBeGreaterThan(0);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Add missing documents' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('says when one was added and none skipped', async () => {
    seedLegalDocuments.mockResolvedValueOnce({ seeded: 1, skipped: 0, total: 1 });
    renderWithQueryClient(<SeedLegalDocuments />);
    press();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 legal document added', {
        description: 'All 1 are now in place.',
      }),
    );
  });

  it('says when nothing was missing', async () => {
    seedLegalDocuments.mockResolvedValueOnce({ seeded: 0, skipped: 3, total: 3 });
    renderWithQueryClient(<SeedLegalDocuments />);
    press();
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith('No legal documents were missing', {
        description: 'All 3 were already in place.',
      }),
    );
  });

  it('says when it failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seedLegalDocuments.mockRejectedValueOnce(new Error('Forbidden'));
    renderWithQueryClient(<SeedLegalDocuments />);
    press();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The missing legal documents could not be added', {
        description: 'Forbidden',
      }),
    );
  });
});
