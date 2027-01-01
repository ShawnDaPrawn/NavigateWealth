import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalSearch } from '../layout/GlobalSearch';
import { ReportingSkeleton } from '../modules/reporting';
import { ComplianceSkeleton } from '../modules/compliance/ComplianceSkeleton';
import { LockedSkeleton } from '../modules/locked/components/LockedSkeleton';
import { getLockoutRemaining, verifyAccessCode } from '../modules/locked/access';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('../layout/AdminNavigationContext', () => ({
  useAdminNavigation: () => ({ navigateToAccount: navigate }),
}));
vi.mock('../modules/personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ can: () => true }),
}));
vi.mock('../layout/useGlobalSearchData', () => ({
  useGlobalSearchData: (_open: boolean, term: string) => ({
    hasSearchQuery: term.length > 1,
    clients: [
      {
        id: 'client-1',
        type: 'client',
        firstName: 'Maya',
        lastName: 'Nkosi',
        status: 'suspended',
        email: 'maya@example.test',
      },
    ],
    personnel: [],
  }),
}));
afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem('nw.locked.gate');
});

it('opens account search by keyboard and navigates with type and ID', async () => {
  render(<GlobalSearch />);
  fireEvent.keyDown(document, { ctrlKey: true, key: 'k' });
  fireEvent.change(screen.getByPlaceholderText('Search by name, email or client number'), {
    target: { value: 'Maya' },
  });
  fireEvent.click(await screen.findByText('Maya Nkosi'));
  expect(navigate).toHaveBeenCalledWith('client', 'client-1');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  ['reporting', ReportingSkeleton],
  ['compliance', ComplianceSkeleton],
] as const)('announces the pending %s view', (name, View) => {
  render(<View />);
  expect(screen.getByRole('status', { name: 'Loading ' + name })).toBeTruthy();
});

it('keeps the locked screen noninteractive during loading', () => {
  const { container } = render(<LockedSkeleton />);
  expect(container.querySelectorAll('[data-slot=skeleton][aria-hidden=true]')).toHaveLength(5);
  expect(container.querySelector('input,button')).toBeNull();
});

it('honours a persisted lockout until the deadline', async () => {
  vi.useFakeTimers();
  localStorage.setItem('nw.locked.gate', JSON.stringify({ lockoutUntil: Date.now() + 8000 }));
  expect(await verifyAccessCode('ignored')).toEqual({
    ok: false,
    reason: 'locked-out',
    remainingMs: 8000,
  });
  vi.advanceTimersByTime(8001);
  expect(getLockoutRemaining()).toBe(0);
});
