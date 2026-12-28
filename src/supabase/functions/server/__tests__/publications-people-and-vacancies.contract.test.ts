/**
 * What staff put on the Team and Careers pages, on the first save. The rest of
 * these routes is covered in publications-site-routes.contract.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import siteRoutes from '../publications-site-routes.ts';

const info = vi.hoisted(() => vi.fn());

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info, warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'ADMIN_REQUIRED',
  ),
}));
vi.mock('../site-rebuild-trigger.ts', () => ({ triggerSiteRebuild: vi.fn() }));
vi.mock('../vasco-index-sync.ts', () => ({ syncArticleIndexInBackground: vi.fn() }));

const PERSON = { name: 'Ada Lovelace', title: 'Adviser' };
const VACANCY = { title: 'Paraplanner', category: 'advisory' };

const save = async (path: string, body: object, method = 'POST') =>
  (await (await request(siteRoutes, path, { method, body })).json()).data;
const onTheSite = async (path: string) =>
  (await (await request(siteRoutes, path, { auth: false })).json()).data;

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
});

describe.each([
  ['/team', PERSON],
  ['/careers', VACANCY],
])('%s', (path, entry) => {
  it('keeps an entry off the website that was added with the page switched off', async () => {
    const hidden = await save(`${path}/admin`, { ...entry, active: false });
    expect(hidden.active).toBe(false);
    expect(await onTheSite(path)).toEqual([]);

    await save(`${path}/admin/${hidden.id}`, { active: true }, 'PUT');
    expect(await onTheSite(path)).toMatchObject([entry]);
  });

  it('publishes one that says nothing about it', async () => {
    await save(`${path}/admin`, entry);
    expect(await onTheSite(path)).toMatchObject([{ ...entry, active: true }]);
  });
});

describe('a person on the Team page', () => {
  it.each([
    ['linkedin.com/in/ada', 'https://linkedin.com/in/ada'],
    [' https://linkedin.com/in/ada ', 'https://linkedin.com/in/ada'],
    ['javascript:alert(1)', ''],
    ['', ''],
  ])('gets a LinkedIn link that works from %j', async (typed, stored) => {
    const added = await save('/team/admin', { ...PERSON, linkedinUrl: typed });
    expect(added.linkedinUrl).toBe(stored);

    const { id } = await save('/team/admin', { ...PERSON, linkedinUrl: 'x.test' });
    const changed = await save(`/team/admin/${id}`, { linkedinUrl: typed }, 'PUT');
    expect(changed.linkedinUrl).toBe(stored);
  });

  it('keeps the link when a change does not name it', async () => {
    const { id } = await save('/team/admin', { ...PERSON, linkedinUrl: 'x.test/ada' });
    const changed = await save(`/team/admin/${id}`, { bio: 'Plans.', linkedinUrl: null }, 'PUT');
    expect(changed).toMatchObject({ bio: 'Plans.', linkedinUrl: 'https://x.test/ada' });
  });

  it('is not named in the log', async () => {
    const { id } = await save('/team/admin', PERSON);
    await save(`/team/admin/${id}`, { bio: 'Plans.' }, 'PUT');
    await save(`/team/admin/${id}`, {}, 'DELETE');
    expect(info).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(info.mock.calls)).not.toContain('Ada');
  });
});
