/** What changed in somebody's access, in words, and never "no changes" or "No access" unread. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const audit = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
  team: undefined as unknown,
}));
vi.mock('../../hooks', () => ({
  usePermissionAudit: () => audit.current,
  usePersonnel: () => ({ data: audit.team }),
}));
import { PermissionAuditTrail } from '../PermissionAuditTrail';
import { PermissionSummaryBadge } from '../PermissionSummaryBadge';

beforeEach(() => {
  audit.team = [
    { id: 'user-1', firstName: 'Thandi', lastName: 'Made-Up', email: 't@example.test' },
  ];
});
afterEach(cleanup);

const entry = (id: string, changedByPersonnelId: string, changes: unknown[]) => ({
  id,
  timestamp: '2026-12-29T06:15:00Z',
  targetPersonnelId: 'p-1',
  changedByPersonnelId,
  action: 'update',
  changes,
});

describe('the permission history', () => {
  it('says that it did not load, and tries again', () => {
    const refetch = vi.fn();
    audit.current = { data: undefined, isError: true, refetch };
    render(<PermissionAuditTrail personnelId="p-1" />);
    expect(screen.queryByText(/No permission changes/)).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('The permission history did not load.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('says that nothing was changed only when it was read', () => {
    audit.current = { data: [] };
    render(<PermissionAuditTrail personnelId="p-1" />);
    expect(screen.getByText('No permission changes have been recorded yet.')).toBeDefined();
  });

  it('names who changed what, and when, as the screens call it', () => {
    audit.current = {
      data: [
        entry('e-2', 'user-1', [
          { module: 'clients', type: 'capability_added', capability: 'export' },
          { module: 'clients', type: 'capability_removed', capability: 'delete' },
          { module: 'marketing', type: 'access_revoked' },
        ]),
        entry('e-1', 'left-long-ago', [{ module: 'tasks', type: 'access_granted' }]),
      ],
    };
    const { container } = render(<PermissionAuditTrail personnelId="p-1" />);
    const [latest, first] = screen
      .getAllByRole('listitem')
      .filter((item) => item.parentElement?.tagName === 'OL');
    expect(latest.textContent).toMatch(/29 Dec 2026, \d\d:15 by Thandi Made-Up/);
    expect([...latest.querySelectorAll('li')].map((change) => change.textContent)).toEqual([
      'Client Management: Export allowed',
      'Client Management: Delete taken away',
      'Social & Marketing switched off',
    ]);
    expect(first.textContent).toContain('by somebody who is no longer on the team');
    expect(first.textContent).toContain('To-Do switched on');
    expect(container.textContent).toContain('2 changes');
    expect(container.textContent).not.toContain('left-lon');
  });

  it('names nobody while the team is not known, and an unknown module by its own word', () => {
    audit.team = undefined;
    audit.current = {
      data: [entry('e-1', 'user-1', [{ module: 'retired', type: 'access_granted' }])],
    };
    const { container } = render(<PermissionAuditTrail personnelId="p-1" />);
    expect(container.textContent).toContain('retired switched on');
    expect(container.textContent).not.toContain(' by ');
  });
});

describe('the pill in the staff list', () => {
  it('never says "No access" about permissions that were not read', () => {
    render(<PermissionSummaryBadge email="a@example.com" role="admin" failed />);
    expect(screen.getByText('Did not load')).toBeDefined();
    expect(screen.queryByText('No access')).toBeNull();
  });

  it('counts no modules for a role that cannot open the admin', () => {
    const permissionSet = { modules: { clients: { access: true, capabilities: ['view'] } } };
    render(
      <PermissionSummaryBadge
        email="a@example.com"
        role="adviser"
        permissionSet={permissionSet as never}
      />,
    );
    expect(screen.getByText('Not in the admin yet')).toBeDefined();
    expect(screen.queryByText('1 module')).toBeNull();
  });
});
