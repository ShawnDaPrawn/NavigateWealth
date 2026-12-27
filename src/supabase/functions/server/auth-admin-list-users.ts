/**
 * Paginate Supabase Auth admin.listUsers — a single call only returns one page (default ~50).
 */

const PER_PAGE = 1000;

type ListUsersClient<User> = {
  auth: {
    admin: {
      listUsers: (opts?: { page?: number; perPage?: number }) => Promise<{
        data: { users: User[] };
        error: unknown;
      }>;
    };
  };
};

export async function listAllAuthUsers<User>(supabase: ListUsersClient<User>): Promise<User[]> {
  const merged: User[] = [];
  let page = 1;

  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PER_PAGE,
    });

    if (error) throw error;

    const batch = data?.users ?? [];
    merged.push(...batch);
    if (batch.length < PER_PAGE) break;
    page += 1;
  }

  return merged;
}

/**
 * The account that holds an email address. Supabase Auth cannot filter its user
 * list by email, so this reads all of it.
 */
export async function findAuthUserByEmail<User extends { email?: string }>(
  supabase: ListUsersClient<User>,
  email: string,
): Promise<User | undefined> {
  const wanted = email.toLowerCase();
  return (await listAllAuthUsers(supabase)).find((user) => user.email?.toLowerCase() === wanted);
}
