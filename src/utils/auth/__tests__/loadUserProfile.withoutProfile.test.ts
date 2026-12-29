/** Somebody signs in who has no client profile: a colleague, or a client for the first time. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { loadUserProfile } from '../profileService';

const requests: { path: string; body: Record<string, unknown> | undefined }[] = [];
let created: Record<string, unknown> | undefined;

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

beforeEach(() => {
  requests.length = 0;
  created = undefined;
  vi.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path: pathname, body });
    if (pathname.includes('/security/'))
      return answer({ success: true, status: { suspended: false } });
    if (pathname.endsWith('/profile/create-default')) {
      created = { role: 'client', accountStatus: 'no_application' };
      return answer({ success: true });
    }
    return created ? answer({ data: created }) : answer({ error: 'Profile not found' }, 404);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const signIn = (account: Partial<User>) =>
  loadUserProfile('u-1', 'person@example.test', { id: 'u-1', ...account } as User, 'token');
const madeProfiles = () => requests.filter(({ path }) => path.endsWith('/create-default'));

describe('a colleague', () => {
  it('gets the role they were given last, and their name', async () => {
    const user = await signIn({
      app_metadata: { role: 'admin' },
      user_metadata: { role: 'adviser', invited: true, firstName: 'Sanele', lastName: 'Nd-lovu' },
    });
    expect(user).toMatchObject({ role: 'admin', firstName: 'Sanele', lastName: 'Nd-lovu' });
    expect(madeProfiles()).toEqual([]);
  });

  it('is no administrator any more once the role was taken away', async () => {
    const user = await signIn({
      app_metadata: { role: 'adviser' },
      user_metadata: { role: 'admin', invited: true },
    });
    expect(user.role).toBe('adviser');
  });
});

it('a new client gets a profile in their whole name', async () => {
  const user = await signIn({
    app_metadata: {},
    user_metadata: { firstName: 'Bongani', surname: 'Nkosi' },
  });
  expect(madeProfiles()[0].body).toMatchObject({ userId: 'u-1', displayName: 'Bongani Nkosi' });
  expect(user).toMatchObject({ role: 'client', firstName: 'Bongani', lastName: 'Nkosi' });
});
