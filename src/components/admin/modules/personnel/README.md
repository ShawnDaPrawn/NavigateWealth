# Personnel access

The role presets in `constants.ts` choose which modules are visible when staff join.
New grants start with view access. Open **Personnel → Permissions** to add the
actions a role needs. **Grant all** in the editor also selects elevated actions,
including Compliance approval and permission management. The super administrator
bypass is independent of these records.

## How a change reaches storage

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
