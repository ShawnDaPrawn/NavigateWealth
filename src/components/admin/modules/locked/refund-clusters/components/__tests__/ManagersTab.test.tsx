/**
 * Render-contract tests for the cluster Managers tab. Hooks are mocked so the
 * test exercises the list + empty state without a network.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const mockUseClusterManagers = vi.fn();
const create = vi.fn(),
  update = vi.fn(),
  remove = vi.fn();

vi.mock('../../hooks/useRefundClusters', () => ({
  useClusterManagers: () => mockUseClusterManagers(),
  useCreateManager: () => ({ mutate: create, isPending: false }),
  useUpdateManager: () => ({ mutate: update, isPending: false }),
  useDeleteManager: () => ({ mutate: remove, isPending: false }),
}));

import { ManagersTab } from '../ManagersTab';

beforeEach(() => {
  vi.clearAllMocks();
  mockUseClusterManagers.mockReturnValue({ data: [], isLoading: false });
});

describe('ManagersTab', () => {
  it('renders the empty state and add button', () => {
    render(<ManagersTab clusterId="c1" />);
    expect(screen.getByText(/No managers yet/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /add manager/i })).toBeDefined();
  });

  it('lists managers with their role and contact details', () => {
    mockUseClusterManagers.mockReturnValue({
      data: [
        {
          id: 'm1',
          clusterId: 'c1',
          name: 'Jane Doe',
          email: 'jane@example.com',
          phone: '0820000000',
          role: 'Bookkeeper',
          notes: '',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          createdBy: 'u1',
        },
      ],
      isLoading: false,
    });
    render(<ManagersTab clusterId="c1" />);
    expect(screen.getByText('Jane Doe')).toBeDefined();
    expect(screen.getByText('Bookkeeper')).toBeDefined();
    expect(screen.getByText('jane@example.com')).toBeDefined();
  });
});

const manager = {
  name: 'Jae Smith',
  email: 'jae@example.test',
  phone: '0110000000',
  role: 'Bookkeeper',
  notes: 'Handles VAT',
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('validates the manager contact and sends trimmed values to the selected cluster', () => {
  create.mockImplementationOnce((_, { onSuccess }) => onSuccess());
  render(<ManagersTab clusterId="c1" />);
  click('Add Manager');
  change('Name', '   ');
  expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  change('Name', '  Jae Smith ');
  change('Email', 'jae@example');
  click('Save');
  expect(screen.getByText('Email is invalid')).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  change('Email', manager.email);
  change('Phone', manager.phone);
  change('Role', manager.role);
  change('Notes', ' Handles VAT ');
  click('Save');
  expect(create).toHaveBeenCalledExactlyOnceWith({ clusterId: 'c1', manager }, expect.anything());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('updates the existing manager and only removes the assignment after confirmation', () => {
  mockUseClusterManagers.mockReturnValue({ data: [{ ...manager, id: 'm1' }] });
  update.mockImplementationOnce((_, { onSuccess }) => onSuccess());
  render(<ManagersTab clusterId="c1" />);
  click('Edit manager');
  change('Email', '');
  click('Save');
  const ids = { clusterId: 'c1', managerId: 'm1' };
  expect(update).toHaveBeenCalledExactlyOnceWith(
    { ...ids, manager: { ...manager, email: '' } },
    expect.anything(),
  );
  expect(create).not.toHaveBeenCalled();
  click('Delete manager');
  expect(screen.getByText(/Jae Smith.*unassigned/)).toBeTruthy();
  click('Cancel');
  expect(remove).not.toHaveBeenCalled();
  click('Delete manager');
  click('Delete');
  expect(remove).toHaveBeenCalledExactlyOnceWith(ids);
});
