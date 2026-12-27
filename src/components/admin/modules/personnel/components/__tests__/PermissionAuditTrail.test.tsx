/** Permissions that did not load are never shown as "no changes" or "No access". */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const audit = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('../../hooks', () => ({ usePermissionAudit: () => audit.current }));
import { PermissionAuditTrail } from '../PermissionAuditTrail';
import { PermissionSummaryBadge } from '../PermissionSummaryBadge';

afterEach(cleanup);

it('says that the history did not load, and tries again', () => {
  const refetch = vi.fn();
  audit.current = { data: undefined, isError: true, refetch };
  render(<PermissionAuditTrail personnelId="p-1" />);
  expect(screen.queryByText(/No permission changes/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('The permission history did not load.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledOnce();
});

it('says that nothing was changed only when the history was read', () => {
  audit.current = { data: [] };
  render(<PermissionAuditTrail personnelId="p-1" />);
  expect(screen.getByText('No permission changes have been recorded yet.')).toBeDefined();
});

it('never says "No access" about permissions that were not read', () => {
  render(<PermissionSummaryBadge email="a@example.com" role="adviser" failed />);
  expect(screen.getByText('Did not load')).toBeDefined();
  expect(screen.queryByText('No access')).toBeNull();
});
