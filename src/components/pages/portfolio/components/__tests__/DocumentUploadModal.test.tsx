import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DocumentUploadModal } from '../DocumentUploadModal';

vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'client' } }) }));
vi.mock('../../hooks', () => ({ useUploadDocument: () => ({}) }));

it('infers the title from the file name but requires a category', () => {
  render(<DocumentUploadModal open onOpenChange={vi.fn()} />);
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [new File(['data'], 'Annual.report.pdf', { type: 'application/pdf' })] },
  });
  expect(screen.getByDisplayValue('Annual.report')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Upload Document' }).hasAttribute('disabled')).toBe(
    true,
  );
});
