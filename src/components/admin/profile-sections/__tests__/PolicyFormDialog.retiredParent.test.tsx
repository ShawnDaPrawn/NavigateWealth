/**
 * A policy captured under a retired parent structure has no schema of its own
 * to edit against. Retirement Planning and Investments already asked which
 * product it belongs to; the general Employee Benefits structure is retired
 * too (owner, 2026-12-15), so its policies ask the same instead of opening an
 * empty form.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderWithQueryClient, screen } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';

vi.mock('../../../../utils/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url.includes('/integrations/schemas')) return { fields: [] };
      if (url.includes('/integrations/providers')) return { providers: [] };
      return {};
    }),
    post: vi.fn(async () => ({})),
    put: vi.fn(async () => ({})),
  },
}));
vi.mock('../PolicyDocumentUpload', () => ({ PolicyDocumentUpload: () => null }));

import { PolicyFormDialog } from '../PolicyFormDialog';

describe('editing a policy filed under the general Employee Benefits structure', () => {
  it('asks whether it is a risk benefit or a retirement fund', async () => {
    renderWithQueryClient(
      <PolicyFormDialog
        isOpen
        onClose={() => {}}
        categorySubtabId="employee-benefits"
        categoryName="Employee Benefits"
        clientId="client-1"
        editingPolicy={{
          id: 'pol-1',
          categoryId: 'employee_benefits',
          providerId: 'prov-1',
          providerName: 'Acme Life',
          data: { eb_1: 'EB-1' },
        }}
        onSave={() => {}}
      />,
      { wrapper: DataRouter },
    );
    expect(await screen.findByRole('button', { name: /Risk Benefits/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Retirement Funds/ })).toBeTruthy();
  });
});
