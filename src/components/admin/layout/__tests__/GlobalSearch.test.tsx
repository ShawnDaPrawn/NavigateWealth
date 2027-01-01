import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GlobalSearch } from '../GlobalSearch';

let modules: string[] = [];
vi.mock('../../modules/personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ can: (module: string) => modules.includes(module) }),
}));
vi.mock('../useGlobalSearchData', () => ({
  useGlobalSearchData: () => ({ clients: [], personnel: [], isLoading: false }),
}));
vi.mock('../AdminNavigationContext', () => ({
  useAdminNavigation: () => ({ navigateToAccount: vi.fn() }),
}));

it.each([
  { may: ['clients'], shown: 1 },
  { may: ['personnel'], shown: 1 },
  { may: ['tasks', 'esign'], shown: 0 },
])('is there for a colleague with $may: $shown', ({ may, shown }) => {
  modules = may;
  render(<GlobalSearch />);
  expect(screen.queryAllByRole('button', { name: /search clients and staff/i })).toHaveLength(
    shown,
  );
});
