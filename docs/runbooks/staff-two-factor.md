# Staff two-factor sign-in

## Current behaviour

On the login page, the password check returns a pending session. The page
requests the account's security status before installing that session.
A personal preference or an enforced staff role requires verification for
this sign-in. Clients retain their personal setting.

Each new email code is valid for five minutes and belongs to the session
that requested it. Requesting a replacement invalidates the previous code
for that account, including a request from another device. A code issued
before this deployment has no session binding. Request a fresh one in the
same sign-in window. The existing attempt limits still apply.

The challenge repository replaces the active record with a consumed marker
using the current revision. A concurrent verification can succeed once.
A failed delivery or an older verification cannot overwrite a newer code.
The verified session remains eligible for the existing three-hour interval.
The vault retains its separate unlock rules.

## Enabling the staff policy

The main Edge Function reads the server setting `NW_STAFF_2FA_ROLES`.
An unset or empty value leaves personal settings in control. The setting
accepts a comma-separated list of `admin`, `super_admin`, `adviser`,
`paraplanner`, `compliance` and `viewer`, or `all` for every staff role.
Use the canonical spellings. The server resolves a trusted role for every
request. Client-supplied role labels cannot opt into or out of this policy.

1. In staging, confirm a test staff account receives a code at the correct
   contact address. Keep an independent operator with access to the server
   setting available during rollout.
2. Start with one verified role. Changing this setting affects existing
   unverified sessions on their next protected request. Those staff may
   have to sign in again. Confirm the new code works in the requesting
   session and that the settings screen marks verification as required.
3. Confirm a test client with the personal setting off can sign in directly,
   and a client with it on still receives a challenge. Check delivery and
   authentication errors before adding more roles.
4. To stop role enforcement, remove that role from the setting. Existing
   personal opt-ins remain enabled. No account records need to be rewritten.

The role policy covers the application middleware and the services that
share its account checks. It does not configure native Supabase Auth MFA.
Never include codes, session tokens or contact addresses in test output.
