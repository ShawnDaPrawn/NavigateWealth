import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { act, within } from '@testing-library/react';
import { PersonnelTable } from '../components/PersonnelTable';
import { TabPermissions } from '../components/drawer/TabPermissions';
import type { Personnel } from '../types';

const { access, asked, mine, save } = vi.hoisted(() => ({
  asked: vi.fn(),
  mine: { manages: true },
  access: {
    personnelId: 'staff-1',
    updatedAt: '2026-02-03T08:00:00Z',
    modules: {
      clients: { access: true, capabilities: ['edit'] },
      tasks: { access: false, capabilities: [] },
    },
  },
  save: vi.fn(),
}));
vi.mock('../hooks', () => ({
  useAllPermissions: (enabled: boolean) => {
    asked(enabled);
    return { data: enabled ? [access] : undefined };
  },
  useCurrentUserPermissions: () => ({ canDo: () => mine.manages }),
  usePermissions: () => ({ data: access }),
  useUpdatePermissions: () => ({ mutate: save, isPending: false }),
  usePermissionAudit: () => ({ data: [] }),
  usePersonnel: () => ({ data: [] }),
}));

const staff: Personnel = {
  id: 'staff-1',
  name: 'Ari Kay',
  firstName: 'Ari',
  lastName: 'Kay',
  email: 'ari@example.test',
  role: 'admin',
  phone: '0123456789',
  status: 'active',
  commissionSplit: 0.25,
  createdAt: '2026-01-01',
  updatedAt: '2026-02-01',
};

it('associates access counts with staff IDs and opens the selected row', () => {
  const onRowClick = vi.fn();
  const unconfigured = {
    ...staff,
    id: 'staff-2',
    firstName: 'Blair',
    name: 'Blair Kay',
    email: 'blair@example.test',
  };
  render(
    <PersonnelTable
      data={[unconfigured, staff]}
      onRowClick={onRowClick}
      roles={{ admin: { label: 'Administrator', color: '' } }}
    />,
  );
  const configured = screen.getByRole('button', { name: /Ari Kay/ });
  expect(within(configured).getByText('1 module')).toBeTruthy();
  expect(within(configured).getByText('25%')).toBeTruthy();
  expect(
    within(screen.getByRole('button', { name: /Blair Kay/ })).getByText('No access'),
  ).toBeTruthy();
  fireEvent.click(within(configured).getByText('Ari Kay'));
  expect(onRowClick).toHaveBeenCalledWith(staff);
});

it('has no column for access, and asks for none, if the colleague may not manage it', () => {
  mine.manages = false;
  render(
    <PersonnelTable
      data={[staff]}
      onRowClick={vi.fn()}
      roles={{ admin: { label: 'Administrator', color: '' } }}
    />,
  );
  mine.manages = true;
  expect(asked).toHaveBeenLastCalledWith(false);
  expect(screen.getByText('Commission')).toBeTruthy();
  expect(screen.queryByText('Permissions')).toBeNull();
  expect(screen.queryByText('1 module')).toBeNull();
});

it('clears capabilities on revocation and clears dirty state only after the save succeeds', () => {
  const saveRef = { current: null as (() => void) | null };
  const report = vi.fn();
  render(<TabPermissions selectedPersonnel={staff} saveRef={saveRef} onFormStateChange={report} />);
  const enabled = screen.getByRole('switch', { checked: true });
  fireEvent.click(enabled);
  expect(report).toHaveBeenLastCalledWith({ dirty: true, saving: false });
  expect(save).not.toHaveBeenCalled();
  saveRef.current?.();
  expect(save).toHaveBeenCalledWith(
    {
      personnelId: 'staff-1',
      expectedUpdatedAt: access.updatedAt,
      modules: {
        clients: { access: false, capabilities: [] },
      },
    },
    expect.anything(),
  );
  expect(report).toHaveBeenLastCalledWith({ dirty: true, saving: false });
  act(() => save.mock.calls[0][1].onSuccess());
  expect(report).toHaveBeenLastCalledWith({ dirty: false, saving: false });
});

it('does not offer toggle controls for the super admin role', () => {
  render(<TabPermissions selectedPersonnel={{ ...staff, role: 'super_admin' }} />);
  expect(screen.getByText('Full access')).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByText('Revoke all')).toBeNull();
});

it('says beside the switches that a role cannot open the admin yet', () => {
  const { rerender } = render(<TabPermissions selectedPersonnel={staff} />);
  expect(screen.queryByText(/cannot open the admin yet/)).toBeNull();
  rerender(<TabPermissions selectedPersonnel={{ ...staff, role: 'adviser' }} />);
  expect(screen.getByRole('status').textContent).toContain(
    'A Financial Adviser cannot open the admin yet.',
  );
  expect(screen.getAllByRole('switch').length).toBeGreaterThan(0);
});
