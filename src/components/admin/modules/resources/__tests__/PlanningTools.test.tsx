import { fireEvent, renderWithQueryClient as render, screen } from '@/test/utils';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { FormTemplateTool } from '../tools/FormTemplateTool';
import { PdfDecryptTool } from '../tools/PdfDecryptTool';
import { CalculatorsManager } from '../calculators/CalculatorsManager';

vi.mock('@/utils/api', () => ({
  api: { get: vi.fn(async () => ({ users: [{ id: 'c1', name: 'Maya Nkosi' }] })) },
}));
vi.mock('@/components/admin/modules/personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false }),
}));
vi.mock('@/utils/api/client', () => ({ api: { get: async () => ({ scenarios: [] }) } }));
vi.mock('@/services/form-prefill-api', () => ({ listFormTemplates: vi.fn(async () => []) }));

it('retains the linked client even when no external PDF templates exist', async () => {
  render(
    <MemoryRouter>
      <FormTemplateTool selectedClientId="c1" />
    </MemoryRouter>,
  );
  expect(await screen.findByText('No templates uploaded yet.')).toBeTruthy();
  expect(await screen.findByText('Maya Nkosi')).toBeTruthy();
});

it('rejects non-PDF files at selection time', () => {
  const { container } = render(<PdfDecryptTool />);
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  fireEvent.change(input, {
    target: { files: [new File(['test'], 'notes.txt', { type: 'text/plain' })] },
  });
  expect(screen.queryByText('notes.txt')).toBeNull();
  expect(screen.getByLabelText('Current password').hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, {
    target: { files: [new File([], 'form.pdf', { type: 'application/pdf' })] },
  });
  expect(screen.getByText('form.pdf')).toBeTruthy();
  expect(screen.getByLabelText('Current password').hasAttribute('disabled')).toBe(false);
});

it('falls back from unknown calculators to the catalogue and launches retirement planning', async () => {
  render(
    <MemoryRouter initialEntries={['/?calculator=unknown']}>
      <CalculatorsManager />
    </MemoryRouter>,
  );
  const open = screen.getByRole('button', { name: 'Open Retirement lump sum' });
  fireEvent.click(open);
  expect(await screen.findByText('Value of the fund at retirement')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Retirement lump sum' })).toBeNull();
});
