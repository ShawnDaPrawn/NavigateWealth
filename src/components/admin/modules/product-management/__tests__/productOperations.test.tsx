import { fireEvent, renderWithQueryClient, screen } from '@/test/utils';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ProductManagementTab } from '../ProductManagementTab';

const { fetchSchema, saveSchema } = vi.hoisted(() => ({
  fetchSchema: vi.fn(),
  saveSchema: vi.fn(),
}));
vi.mock('../api', () => ({
  productManagementApi: { fetchSchema, saveSchema, fetchProviders: async () => [] },
}));
vi.mock('../../../profile-sections/useFundLookup', () => ({
  useFundLookup: () => ({ active: [] }),
}));

it('previews a category field change and saves the edited structure for only that category', async () => {
  const field = { id: 'policy', name: 'Policy number', type: 'text', required: false, options: [] };
  const updated = { ...field, name: 'Plan reference', required: true };
  fetchSchema
    .mockResolvedValueOnce({ fields: [field] })
    .mockResolvedValueOnce({ fields: [updated] });
  const router = createMemoryRouter([{ path: '/', element: <ProductManagementTab /> }], {
    initialEntries: ['/?tab=products&structure=medical_aid'],
  });
  renderWithQueryClient(<RouterProvider router={router} />);
  const input = await screen.findByDisplayValue('Policy number');
  expect(fetchSchema).toHaveBeenCalledWith('medical_aid');
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save structure' });
  expect(save.disabled).toBe(true);
  fireEvent.change(input, { target: { value: 'Plan reference' } });
  fireEvent.click(screen.getByLabelText('Plan reference is required'));
  fireEvent.click(screen.getByRole('button', { name: 'Preview on a policy' }));
  const preview = await screen.findByRole('dialog');
  expect(preview.textContent).toContain('Plan reference');
  expect(saveSchema).not.toHaveBeenCalled();
  fireEvent.keyDown(preview, { key: 'Escape' });
  fireEvent.click(save);
  expect(await screen.findByText('Saved')).toBeTruthy();
  expect(saveSchema).toHaveBeenCalledExactlyOnceWith({
    categoryId: 'medical_aid',
    fields: [updated],
  });
});
