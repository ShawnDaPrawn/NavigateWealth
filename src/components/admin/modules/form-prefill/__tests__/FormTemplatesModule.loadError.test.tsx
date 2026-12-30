/** Form Mapping Studio: a failed template load is an error, not "No templates uploaded yet". */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { resourceKeys } from '../../../../../utils/queryKeys';

const listFormTemplates = vi.hoisted(() => vi.fn());
const updateTemplateMappings = vi.hoisted(() => vi.fn());
vi.mock('../../../../../services/form-prefill-api', () => ({
  listFormTemplates,
  fillFormTemplate: vi.fn(),
  previewTemplatePrefill: vi.fn(),
  updateTemplateMappings,
  uploadFormTemplate: vi.fn(),
}));
vi.mock('../../../../../utils/api', () => ({ api: { get: vi.fn() } }));
vi.mock('../../../../shared/ClientPicker', () => ({ ClientPicker: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { FormTemplatesModule } from '../FormTemplatesModule';

function renderStudio(ui: ReactNode, queryClient = new QueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('FormTemplatesModule', () => {
  it('shows "Unable to load form templates" and retries', async () => {
    listFormTemplates.mockRejectedValue(new Error('Request failed (400)'));
    renderStudio(<FormTemplatesModule />);
    expect(await screen.findByText('Unable to load form templates')).toBeTruthy();
    expect(screen.queryByText('No templates uploaded yet.')).toBeNull();

    listFormTemplates.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText('No templates uploaded yet.')).toBeTruthy());
  });

  it('opens on the template it was sent to, from an uploaded form’s page', async () => {
    const template = (id: string, name: string, fields: number) => ({
      id,
      name,
      status: 'draft',
      fields: Array.from({ length: fields }, (_, i) => ({
        id: `f${i}`,
        name: `f${i}`,
        label: `f${i}`,
        type: 'text',
      })),
    });
    listFormTemplates.mockResolvedValue([
      template('t-1', 'Client consent', 2),
      template('t-2', 'Allan Gray application', 7),
    ]);
    renderStudio(<FormTemplatesModule selectedTemplateId="t-2" />);
    expect(await screen.findByText('7 fields')).toBeTruthy();
    expect(screen.queryByText('2 fields')).toBeNull();
  });

  it('a saved link reaches the forms page, which would otherwise show the old boxes for five minutes', async () => {
    const box = { id: 'f0', name: 'First_name', label: 'First name', type: 'text' };
    const before = { id: 't-1', name: 'Allan Gray application', status: 'draft', fields: [box] };
    const after = {
      ...before,
      status: 'ready',
      fields: [{ ...box, canonicalKey: 'profile_first_name' }],
      updatedAt: '2026-12-19T12:00:00.000Z',
    };
    listFormTemplates.mockResolvedValue([before]);
    updateTemplateMappings.mockResolvedValue(after);

    const queryClient = new QueryClient();
    queryClient.setQueryData(resourceKeys.uploadedForms(), [{ id: 't-1', fields: 'old' }]);
    renderStudio(<FormTemplatesModule selectedTemplateId="t-1" />, queryClient);

    fireEvent.click(await screen.findByRole('button', { name: /Auto-assign unmapped/ }));
    await waitFor(() => expect(updateTemplateMappings).toHaveBeenCalled());
    await waitFor(() =>
      expect(queryClient.getQueryData(resourceKeys.uploadedForms())).toBeUndefined(),
    );
  });
});
