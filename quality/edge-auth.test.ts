// Exercise the deployed JSR package offline. Vitest aliases the SDK to npm.
import { createClient } from '../src/supabase/functions/server/supabase-sdk.ts';

const id = '7dd630ec-b606-4799-9529-16254ff1a83c';

function fixture() {
  const calls: string[] = [];
  const client = createClient('https://local.invalid', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        calls.push(
          (init?.method ?? 'GET') +
            ' ' +
            new URL(input instanceof Request ? input.url : input).pathname,
        );
        return Promise.resolve(Response.json({ id, email: 'client@example.invalid' }));
      },
    },
  });
  return { admin: client.auth.admin, calls };
}

Deno.test('a valid user ID reaches the intended admin endpoint', async () => {
  const { admin, calls } = fixture();
  const { data, error } = await admin.getUserById(id);
  if (
    error ||
    data.user?.id !== id ||
    calls.length !== 1 ||
    calls[0] !== 'GET /auth/v1/admin/users/' + id
  )
    throw new Error('Unexpected admin user lookup');
});

Deno.test('invalid account identifiers are rejected before any request', async () => {
  const { admin, calls } = fixture();
  for (const invalid of ['', 'invalid-id']) {
    for (const operation of [
      () => admin.getUserById(invalid),
      () => admin.updateUserById(invalid, { user_metadata: { active: true } }),
      () => admin.deleteUser(invalid),
    ]) {
      const rejected = await operation().then(
        () => false,
        (error: unknown) => error instanceof Error && /UUID/.test(error.message),
      );
      if (calls.length || !rejected)
        throw new Error('Expected local rejection of an invalid account ID');
    }
  }
});
