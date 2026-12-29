# Personnel

## From invitation to a working account

- **Only administrators can open the admin.** `canOpenAdmin(role)` in
  `src/shared/personnel-permissions.ts` is the app's one answer, and the server's
  `requireAdmin` its own. A colleague with another role signs in and reads that
  the account is ready and the admin not open to them yet. The invitation, the role
  picker and the staff list say so before anybody is invited (`NoAdminNotice`).
- **An invited colleague is stored as `pending`.** Supabase notes when somebody opens
  the invitation and tells nobody, so whoever reads the staff list or acts on an
  invitation looks it up first (`personnel-invitations.ts` on the server). After the
  first sign-in "Cancel invitation" and "Resend" are refused: cancelling deletes the
  account.
- **The role lives in `app_metadata`, which only the server can write.** The app reads
  it with `accountRole` (`src/utils/auth/accountRole.ts`), the server with
  `resolveTrustedRole`. `user_metadata.role` is what the invitation wrote and counts
  only where the first is missing in the app; it never does on the server. A super
  admin sees whose account lacks its role above the staff list, with one button to set
  it. A changed role reaches the app when the person signs in again.
- **A link works once and for a limited time.** Who comes too late is offered a new
  one: the page for a forgotten password also serves an account that never had one.
- **The FSP status is empty until somebody records it** on the person's Compliance tab,
  because a Record of Advice prints it.

## Permissions

The role presets in `constants.ts` choose which modules are visible when staff join.
New grants start with view access. Open **Personnel → Permissions** to add the
actions a role needs. **Grant all** in the editor also selects elevated actions,
including Compliance approval and permission management. The super administrator
bypass is independent of these records.

### How a change reaches storage

1. `src/shared/personnel-permissions.ts` lists assignable modules and actions.
   Keep chip labels in the front end. The registry test checks that both sides agree.
2. The editor sends just the changed modules with the revision loaded when
   editing began. Each changed module replaces its previous selection.
   An enabled module with only `view` has no extra actions. Old stored grants
   with missing or empty capabilities retain their original actions, except
   Compliance approval which always needs an explicit grant.
3. The personnel route checks the authenticated administrator and management
   capability, validates each module and normalises new empty selections to
   `['view']`. A null or omitted revision allows creation only.
4. The repository inserts once or updates the existing key only if its
   `updatedAt` still matches. A conflict returns HTTP 409. Reload the latest
   version and reapply intended changes. A failed read disables editing.
5. Audit compares the actual previous and saved states. It is a separate write.
   Failure is logged and does not undo the permission change.

Use `npm test -- src/components/admin/modules/personnel` and
`npm test -- --config quality/vitest.config.server.ts personnel-permissions-routes`
to exercise these paths without changing staff accounts.
