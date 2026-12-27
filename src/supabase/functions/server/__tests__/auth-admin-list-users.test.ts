/**
 * Reading the whole account list. Supabase Auth answers `listUsers()` with the
 * newest 50 accounts and nothing to say there are more. Routes that took that
 * for everyone could not find the super admin, one of the oldest accounts
 * (docs/INCIDENTS.md, 2026-12-27).
 */
import { describe, expect, it, vi } from 'vitest';
import { findAuthUserByEmail, listAllAuthUsers } from '../auth-admin-list-users.ts';

/** `count` accounts, newest first, served the way Supabase Auth pages them. */
function directory(count: number) {
  const accounts = Array.from({ length: count }, (_, i) => ({
    id: String(i),
    email: `Person${i}@Example.org` as string | undefined,
  }));
  const listUsers = vi.fn(async ({ page = 1, perPage = 50 } = {}) => ({
    data: { users: accounts.slice((page - 1) * perPage, page * perPage) },
    error: null as unknown,
  }));
  return { accounts, listUsers, client: { auth: { admin: { listUsers } } } };
}

describe('listAllAuthUsers', () => {
  it.each([
    [0, 1],
    [60, 1],
    [1000, 2],
    [2300, 3],
  ])('returns all %i accounts in %i requests', async (count, requests) => {
    const { accounts, listUsers, client } = directory(count);
    await expect(listAllAuthUsers(client)).resolves.toEqual(accounts);
    expect(listUsers).toHaveBeenCalledTimes(requests);
  });

  it('fails rather than return the pages it had when a later one failed', async () => {
    const { listUsers, client } = directory(2300);
    const page = listUsers.getMockImplementation()!;
    listUsers.mockImplementation(async (options) =>
      options?.page === 2 ? { data: { users: [] }, error: new Error('auth down') } : page(options),
    );
    await expect(listAllAuthUsers(client)).rejects.toThrow('auth down');
  });
});

describe('findAuthUserByEmail', () => {
  it('finds the oldest account, whatever the case of either address', async () => {
    const { accounts, client } = directory(60);
    accounts[3].email = undefined;
    await expect(findAuthUserByEmail(client, 'PERSON59@example.ORG')).resolves.toEqual(
      accounts[59],
    );
    await expect(findAuthUserByEmail(client, 'nobody@example.org')).resolves.toBeUndefined();
  });
});
