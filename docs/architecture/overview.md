# Architecture Overview

**What this is.** How a request travels through Navigate Wealth, from the browser
to an Edge Function to storage, and the invariants that hold each leg together.
Read this before changing the app shell, the API client, or route mounting. Each
subsystem has its own write-up in this folder.

```mermaid
flowchart LR
  Browser[Browser SPA] --> Router[React Router routes]
  Router --> Providers[Auth, React Query, error boundaries, app shell]
  Providers --> ApiClient[Central API client]
  Providers --> SupabaseClient[Supabase browser client]

  ApiClient --> Edge[Main Edge Function]
  Providers --> Small[Eight small Edge Functions]
  SupabaseClient --> SupabaseAuth[Supabase Auth]

  Edge --> CoreRoutes[Core routes]
  Edge --> FnaRoutes[FNA and intake routes]
  Edge --> ModuleRoutes[Admin, client, document, AI, quality, integration routes]
  Edge --> Storage[Supabase KV and Postgres]
  Small --> Storage

  Admin[Admin UI] --> ProviderJobs[Provider portal jobs]
  ProviderJobs --> Worker[Playwright provider worker]
  Worker --> Edge
  Worker --> ProviderPortals[External provider portals]
```

## Frontend Shell

The frontend entry path is:

```text
src/main.tsx
  -> src/app/App.tsx
  -> src/app/AppProviders.tsx
  -> src/app/router/createAppRouter.tsx
  -> src/app/AppRoutes.tsx
```

Important shell behavior:

- `main.tsx` first puts a store in memory in place of a browser storage that is refused (`utils/storageStandIn.ts`), as happens where cookies are blocked. The public site then works; the log-in page says that the browser cannot keep anyone signed in.
- `App.tsx` validates/logs environment information, installs global error handlers, reports runtime client issues, handles failed dynamic imports with a one-time reload, registers the PWA service worker (not in the store app), and mounts Vercel Analytics/Speed Insights. The manifest is declared in `index.html`; `App.tsx` removes it on the apex host that serves articles, so a link opened there is not handed back to an installed app.
- `AppProviders.tsx` owns the global `QueryClient` and its saved cache, authentication provider, router provider, toast system, offline screen, scroll restoration, inactivity management, image optimization, unsaved-changes registry, and nested error boundaries.
- `AppRoutes.tsx` lazily imports most pages to reduce initial bundle cost. It groups routes into public website routes, auth routes, onboarding/application routes, protected client dashboard routes, admin routes, and standalone functional routes such as request completion, newsletter confirmation, signing, and document verification.
- `vite.config.ts` defines the `@` alias, uses React SWC, Tailwind's Vite plugin, resolves `figma:asset/...` imports into `src/assets`, and manually chunks large vendor groups such as React, Supabase, forms, PDF, document, chart, and UI dependencies.

## Client State And API Access

The browser API path is intentionally centralized:

- `src/utils/supabase/info.tsx` resolves the Supabase project URL and anon key from `VITE_SUPABASE_*` environment variables, with hardcoded fallback values for bootstrapping.
- `src/utils/supabase/client.ts` creates a singleton Supabase browser client with persisted auth sessions and automatic token refresh.
- `src/utils/api/client.ts` builds requests to `/functions/v1/make-server-91ed8379` (and sends `/operating-manual/` to that function), attaches the session's bearer token, sends no `Authorization` header when nobody is signed in, deduplicates refresh attempts, handles JSON and non-JSON responses, and dispatches a session-expired event when an authenticated session is no longer recoverable.
- Each other small function has one thin client that borrows the token from `api` (`docs/GUIDELINES.md` §3.2).
- React Query is configured globally with short stale times, finite retries, and special handling for 401/403 responses.

## Authentication Invariants

Authentication hydration is sensitive. Keep these invariants intact:

- Hydration should flow from `onAuthStateChange` events such as `INITIAL_SESSION` and `SIGNED_IN`.
- Do not reintroduce a parallel cold-start `getSession()` bootstrap path without explicit review.
- During auth hydration, pass the Supabase `session.user` hint into `loadUserProfile(...)` so the hot path does not stack a redundant `auth.getUser()` call.
- `refreshUser` may omit the hint.
- Keep these regression tests green:
  - `src/utils/auth/__tests__/loadUserProfile.sessionHint.test.ts`
  - `src/components/auth/__tests__/authContext.invariants.test.ts`

## Backend Edge Functions

The backend is nine Supabase Edge Functions. Each is deployed from
`supabase/functions/<name>/index.ts`, which imports the code.

| Function               | Code                                       | What it is for                                                                                       |
| ---------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `make-server-91ed8379` | `src/supabase/functions/server/`           | Everything not listed below                                                                          |
| `wills`                | `src/supabase/functions/wills/`            | The will builder, and the public check of an issued will                                             |
| `notifications`        | `src/supabase/functions/notifications/`    | [Push notifications](push-notifications.md)                                                          |
| `funds`                | `src/supabase/functions/funds/`            | The [fund library](fund-library.md) and the public Our Funds list                                    |
| `operating-manual`     | `src/supabase/functions/operating-manual/` | The procedures staff, Vasco and agents follow                                                        |
| `calculators`          | `src/supabase/functions/calculators/`      | "Email me my report" on the public calculators                                                       |
| `reports`              | `src/supabase/functions/reports/`          | The policy summary PDF                                                                               |
| `agent-hub`            | `src/supabase/functions/agent-hub/`        | The MCP server [outside agents](../runbooks/password-manager.md) connect to, and the files they send |
| `advice-records`       | `src/supabase/functions/advice-records/`   | [Records of Advice](admin-modules.md#records-of-advice): the contracts, the record and its PDF       |

The main function is close to its deploy size limit, so a new server feature
gets a small function: see **Standing constraints** in [`../STATUS.md`](../STATUS.md).
The small ones are built in one shared shell, `server/function-shell.ts`, and may
import from `server/`. Nothing in `server/` may import from them.

The main function uses Hono and lazy route mounting. The three files are the list
of what is mounted:

- `mount-core.ts` registers sign-in, profile, security, applications, integrations, the Agent Hub's screens and OAuth, and the KV routes.
- `mount-fna.ts` registers the FNA, INA and FNA intake routes.
- `mount-modules.ts` registers everything else, one line per module.

Important backend behavior:

- Health endpoints are unauthenticated: `/make-server-91ed8379`, its `/health` and `/health/ready`, and `/<name>/health` on each small function.
- Business routes should enforce auth at router scope through `requireAuth` or stricter route-specific middleware.
- Every response carries or echoes an `x-request-id` header.
- CORS is controlled by `NW_ALLOWED_ORIGINS`. If unset, every function deliberately reflects browser origins and logs a warning. Do not casually remove this fallback; it exists to avoid another production lockout, and auth is the real security boundary.
