import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const api = vi.hoisted(() => ({
  getCategories: vi.fn(),
  deleteCategory: vi.fn(),
  updateCategory: vi.fn(),
  reorderCategories: vi.fn(),
}));
vi.mock('../api', () => ({ PublicationsAPI: { Categories: api } }));

import { CategoriesManager } from '../CategoriesManager';

const tax = { id: 'tax', name: 'Tax', slug: 'tax', sort_order: 0, is_active: true };

beforeEach(async () => {
  vi.clearAllMocks();
  api.getCategories.mockResolvedValue([tax]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CategoriesManager />
    </QueryClientProvider>,
  );
  await screen.findByText('Tax');
});

const reason =
  '3 articles are in this category. Give them another category first, or make this one inactive.';

it('says why a category could not be deleted, until something else works', async () => {
  api.deleteCategory.mockRejectedValueOnce(new Error(reason));
  fireEvent.click(screen.getByTitle('Delete'));
  const question = screen.getByRole('alertdialog', { name: 'Delete Category' });
  fireEvent.click(within(question).getByRole('button', { name: 'Delete' }));
  expect((await screen.findByRole('alert')).textContent).toBe(reason);
  expect(screen.getByText('Tax')).toBeTruthy();

  api.updateCategory.mockResolvedValueOnce({ ...tax, is_active: false });
  fireEvent.click(screen.getByRole('button', { name: 'Active' }));
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Category deactivated'));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('sends an emptied description, so the old one goes', async () => {
  api.updateCategory.mockResolvedValueOnce(tax);
  fireEvent.click(screen.getByTitle('Edit'));
  const form = within(screen.getByRole('dialog'));
  fireEvent.change(form.getByLabelText('Description'), { target: { value: '' } });
  fireEvent.click(form.getByRole('button', { name: 'Save category' }));
  await vi.waitFor(() => expect(api.updateCategory).toHaveBeenCalled());
  expect(api.updateCategory.mock.lastCall?.[0]).toMatchObject({ id: 'tax', description: '' });
});

it('says that a new order was saved, or that it was not', async () => {
  api.reorderCategories.mockRejectedValueOnce(new Error('Failed to update category'));
  fireEvent.click(screen.getByRole('button', { name: 'Save Order' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Failed to update category');
  expect(toast.success).not.toHaveBeenCalled();

  api.reorderCategories.mockResolvedValueOnce(undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Save Order' }));
  await vi.waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('Categories reordered successfully'),
  );
});
