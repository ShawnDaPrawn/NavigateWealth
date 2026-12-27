/** Fit and proper: what is ticked is stored, and nothing looks changeable that is not. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Personnel } from '../../../types';

const mocks = vi.hoisted(() => ({ save: vi.fn(), upload: vi.fn(), canDo: vi.fn() }));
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
  mocks.canDo.mockReturnValue(true);
});
afterEach(() => {
  cleanup();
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

  it('says the standing in words, and lets nobody tick without the right to edit staff', () => {
    mocks.canDo.mockReturnValue(false);
    render(<TabCompliance selectedPersonnel={person} />);
    expect(screen.queryByRole('switch')).toBeNull();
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
});
