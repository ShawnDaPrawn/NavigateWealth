/**
 * The role on an account. The server acts on the one that only it can write
 * (`app_metadata`), so that one comes first. The other is what an invitation
 * put there; after a change of role in Personnel it still names the old one.
 */
export function accountRole(
  account:
    | { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> }
    | null
    | undefined,
): string | undefined {
  return [account?.app_metadata?.role, account?.user_metadata?.role].find(
    (role): role is string => typeof role === 'string' && role !== '',
  );
}
