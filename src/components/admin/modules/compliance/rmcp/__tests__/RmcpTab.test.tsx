import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { RmcpTab } from '../RmcpTab';
import { liveConfig, makePages, makeReport, renderScreen } from './reportFixtures';

const request = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api/client', async (original) => ({
  ...(await original<typeof import('@/utils/api/client')>()),
  api: request,
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../subjects', () => ({ usePeople: () => ({ byId: new Map(), people: [] }) }));
let canCreate = true;
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (area: string, action: string) =>
      area === 'compliance' && action === 'create' && canCreate,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  canCreate = true;
});

function visit(approved = true) {
  const pages = makePages();
  const reports: ReturnType<typeof makeReport>[] = [];
  request.get.mockImplementation(async (path: string) => {
    if (path === '/compliance/rmcp')
      return { live: approved ? liveConfig() : null, draft: null, versions: [] };
    if (path === '/compliance/reports') return { reports: [...reports] };
    throw new Error('Unexpected compliance request');
  });
  request.post.mockImplementation(async () => {
    reports.push(makeReport({ subjectName: 'Cedar Example' }));
    return { created: 1 };
  });
  renderScreen(<RmcpTab pages={pages} />);
  return pages;
}

it('starts due reviews only once per visit and shows the new draft after refreshing the list', async () => {
  const pages = visit();
  fireEvent.click(await screen.findByRole('button', { name: /Cedar Example/ }));
  expect(pages.openReport).toHaveBeenCalledWith('r1');
  expect(request.post).toHaveBeenCalledExactlyOnceWith(
    '/compliance/reports/due-reviews',
    {},
    {
      retryTransientFailures: false,
      cache: 'no-store',
    },
  );
});

it('never starts reviews from a read-only visit', async () => {
  canCreate = false;
  visit();
  await screen.findByText('No risk reports yet');
  expect(screen.queryByRole('button', { name: 'Start a report' })).toBeNull();
  expect(request.post).not.toHaveBeenCalled();
});

it('offers configuration and blocks review creation before the first approval', async () => {
  const pages = visit(false);
  await screen.findByText('The RMCP has not been approved yet.');
  const start = await screen.findByRole('button', { name: 'Start a report' });
  expect(start.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getAllByRole('button', { name: 'Open the configuration' })[0]);
  expect(pages.openRmcp).toHaveBeenCalledWith('config');
  expect(request.post).not.toHaveBeenCalled();
});
