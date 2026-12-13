import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Personnel, PermissionSet } from '../../../types';
import { TabPermissions } from '../TabPermissions';

const mocks = vi.hoisted(() => ({ query: vi.fn(), save: vi.fn() }));
vi.mock('../../../hooks', () => ({
  usePermissions: mocks.query,
  useUpdatePermissions: () => ({ mutate: mocks.save, isPending: false, error: null }),
}));
vi.mock('../../PermissionAuditTrail', () => ({ PermissionAuditTrail: () => null }));

const person = { id: 'p1', role: 'adviser' } as Personnel;
const data: PermissionSet = {
  personnelId: person.id,
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'admin',
  modules: { personnel: { access: true }, compliance: { access: true, capabilities: [] } },
};
function open() {
  const saveRef: { current: (() => void) | null } = { current: null };
  const component = <TabPermissions selectedPersonnel={person} saveRef={saveRef} />;
  return { ...render(component), save: () => saveRef.current?.(), component };
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('staff access editor', () => {
  it('displays effective legacy actions and submits just the changed modules', () => {
    mocks.query.mockReturnValue({ data });
    const { save } = open();
    expect(
      document.querySelectorAll('[aria-label="Personnel capabilities"] [aria-pressed="true"]'),
    ).toHaveLength(4);
    expect(
      document
        .querySelector('[aria-label="Compliance capabilities"] [title="Approve compliance items"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');
    fireEvent.click(screen.getByLabelText('Clear Personnel capabilities'));
    fireEvent.click(screen.getByLabelText('Client Management'));
    save();
    expect(mocks.save).toHaveBeenCalledWith(
      {
        personnelId: 'p1',
        expectedUpdatedAt: data.updatedAt,
        modules: {
          personnel: { access: true, capabilities: ['view'] },
          clients: { access: true, capabilities: ['view'] },
        },
      },
      expect.anything(),
    );
  });
  it('keeps a draft tied to its original version when a background read changes', () => {
    mocks.query.mockReturnValue({ data });
    const { save, rerender, component } = open();
    fireEvent.click(screen.getByLabelText('Clear Personnel capabilities'));
    mocks.query.mockReturnValue({ data: { ...data, updatedAt: '2026-01-02T00:00:00.000Z' } });
    rerender(<TabPermissions {...component.props} />);
    expect(screen.getByText('Discard edits and reload')).toBeTruthy();
    save();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('blocks blind edits on a failed read and offers a retry', () => {
    const refetch = vi.fn().mockResolvedValue({ isSuccess: false });
    mocks.query.mockReturnValue({ isError: true, refetch });
    const { save } = open();
    save();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    fireEvent.click(screen.getByText('Retry'));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
