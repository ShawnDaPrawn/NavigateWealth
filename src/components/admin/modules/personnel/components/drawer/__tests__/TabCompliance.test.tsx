/** Fit and proper: what is ticked is stored, and nothing looks changeable that is not. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Personnel } from '../../../types';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  upload: vi.fn(),
  canDo: vi.fn(),
  documentUrl: vi.fn(),
  failed: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: mocks.failed, success: vi.fn() } }));
vi.mock('../../../api', () => ({ personnelApi: { documentUrl: mocks.documentUrl } }));
vi.mock('../../../hooks', () => ({
  useUpdatePersonnel: () => ({ mutate: mocks.save, isPending: false }),
  useUploadPersonnelDocument: () => ({ mutate: mocks.upload, isPending: false }),
}));
vi.mock('../../../hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ canDo: mocks.canDo }),
}));

import { TabCompliance } from '../TabCompliance';

const person = { id: 'p-1', fscaStatus: 'debarred' } as Personnel;
const tick = (name: string) => screen.getByRole('checkbox', { name });
const ticked = (name: string) => tick(name).getAttribute('aria-checked') === 'true';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has none, and an open list calls it
  mocks.canDo.mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('TabCompliance', () => {
  it('stores a qualification as it is ticked, and unticks it when that fails', () => {
    render(<TabCompliance selectedPersonnel={person} />);
    fireEvent.click(tick('RE5 certificate'));
    expect(mocks.save).toHaveBeenCalledWith(
      { id: 'p-1', qualifications: { re5: true, cfp: false, cob: false } },
      expect.anything(),
    );
    expect(ticked('RE5 certificate')).toBe(true);
    fireEvent.click(tick('Class of business'));
    const [input, { onError }] = mocks.save.mock.calls[1];
    expect(input.qualifications).toEqual({ re5: true, cfp: false, cob: true });
    expect(ticked('Class of business')).toBe(true);
    act(() => onError());
    expect([ticked('RE5 certificate'), ticked('Class of business')]).toEqual([true, false]);
  });

  it('records the FSP status, which nobody could, and goes back when that fails', () => {
    render(<TabCompliance selectedPersonnel={{ id: 'p-2' } as Personnel} />);
    const status = screen.getByRole('combobox', { name: 'FSP representative' });
    // Nothing is claimed about somebody whose status nobody has looked up.
    expect(status.textContent).toBe('Not recorded');
    fireEvent.keyDown(status, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Active',
      'Debarred',
      'Pending',
    ]);
    fireEvent.click(screen.getByRole('option', { name: 'Active' }));
    const [input, { onError }] = mocks.save.mock.calls[0];
    expect(input).toEqual({ id: 'p-2', fscaStatus: 'active' });
    expect(status.textContent).toBe('Active');
    act(() => onError());
    expect(status.textContent).toBe('Not recorded');
  });

  it('says the standing in words, and lets nobody tick without the right to edit staff', () => {
    mocks.canDo.mockReturnValue(false);
    render(<TabCompliance selectedPersonnel={person} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Debarred')).toBeTruthy();
    expect((tick('RE5 certificate') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
  });

  it('lists an uploaded document once, also after the staff list was read again', () => {
    const doc = { id: 'd-1', name: 'RE5.pdf', uploadedAt: '2026-12-27T08:00:00Z', path: 'x' };
    const { rerender } = render(<TabCompliance selectedPersonnel={person} />);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'RE5.pdf' } });
    fireEvent.change(screen.getByLabelText('Choose file'), {
      target: { files: [new File(['x'], 'RE5.pdf', { type: 'application/pdf' })] },
    });
    mocks.upload.mockImplementation((_input, { onSuccess }) => onSuccess(doc));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getAllByText('RE5.pdf')).toHaveLength(1);
    rerender(<TabCompliance selectedPersonnel={{ ...person, documents: [doc] } as Personnel} />);
    expect(screen.getAllByText('RE5.pdf')).toHaveLength(1);
  });

  it('opens a document in the tab of the press, and closes that when there is no file', async () => {
    const tab = { close: vi.fn(), location: { replace: vi.fn() } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    mocks.documentUrl
      .mockRejectedValueOnce(new Error('the link has expired'))
      .mockResolvedValueOnce('https://files.example.test/re5.pdf');
    const doc = { id: 'd-1', name: 'RE5.pdf', uploadedAt: '2026-12-27T08:00:00Z', path: 'x' };
    render(<TabCompliance selectedPersonnel={{ ...person, documents: [doc] } as Personnel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open document RE5.pdf' }));
    await waitFor(() => expect(tab.close).toHaveBeenCalledOnce());
    expect(mocks.failed).toHaveBeenCalledWith('Could not open the document: the link has expired');
    fireEvent.click(screen.getByRole('button', { name: 'Open document RE5.pdf' }));
    await waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith('https://files.example.test/re5.pdf'),
    );
  });
});
