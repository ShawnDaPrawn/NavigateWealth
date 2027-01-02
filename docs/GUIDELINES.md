# Engineering Guidelines

Navigate Wealth — engineering, architecture, design and compliance rules (v7.1)

> **What this is.** The _rules_: how code, UI, data and architecture must be
> structured. When in doubt about **how to do something**, read this file.
>
> **Who reads it.** Anyone changing the repository: people and coding agents.
>
> **Companion documents.** [`STATUS.md`](STATUS.md) is what is true today.
> [`ROADMAP.md`](ROADMAP.md) is what to do next. [`INCIDENTS.md`](INCIDENTS.md)
> is what went wrong before. [`../AGENTS.md`](../AGENTS.md) is how a change is
> verified, merged and deployed. If a document and the repository disagree,
> **check the repository first** and correct the document.

## How to read this document

**Section numbers are permanent.** Source files cite them (`Guidelines §8.3`,
`§12.3`, `§22`) in several hundred comments. Never renumber or reuse a number.
New material gets the next free number or a new sub-number. A retired section
keeps its number and says where its content went.

**Every section states how its rule is held.** A rule that nothing checks is
written differently from one that fails the build, so the document never claims
more than is true:

| Marker        | Meaning                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Enforced**  | A gate fails the pull request. The gate is named.                                                                 |
| **Ratcheted** | A known backlog exists. A committed number in `quality/baselines/` must not move the wrong way.                   |
| **Reviewed**  | Nothing automated checks it. Reviewers and authors hold it.                                                       |
| **Target**    | The existing code does not fully meet it yet. New code must. Existing code is brought in line when it is touched. |

The baseline numbers live in
[`../quality/baselines/README.md`](../quality/baselines/README.md). They are
not repeated here, because a repeated number goes stale.

**Code examples sit in fenced blocks.** Prettier formats this file. Outside a
fence it turns `*` and `_` into emphasis and corrupts the example, which is how
v6 came to show `5 _ 60 _ 1000`.

---

## 1. Purpose and scope

These guidelines cover the whole repository: the admin panel, the client
portal, the public website, the Edge Functions and the database. Section
8 is specific to the admin's design.

They exist to:

- reduce cognitive load in a large TypeScript codebase;
- prevent architectural drift and accidental coupling;
- lower production and compliance risk in a regulated financial business;
- allow safe, incremental improvement without rewrites;
- keep the UI consistent through one design language;
- hold the professional standard a wealth management platform needs.

They favour clear boundaries, predictable structure and consistency over clever
abstractions or early optimisation.

This is not a rewrite mandate. Changes are incremental, low-risk and
reversible.

## 2. Rule hierarchy

Not all rules carry the same weight. Review decisions follow this order.

**Tier 1 — non-negotiable (production or compliance risk).** A violation is a
real risk and must be fixed.

- Dependency direction and module boundaries (§3.1, §4.1)
- All frontend calls go through the central API client (§3.2)
- Typed boundaries: API, database, external integrations (§9.1)
- No personal information in logs (§12.2)
- Authorisation on the server, on every route (§12.4)
- Consistent error contracts (§10)
- No business logic in UI components (§7)
- One design language for shared UI (§8)
- Multi-entry data consistency for lifecycle operations (§5.4, §12.3)
- No stdout writes in the Edge runtime (§5.1)
- Migrations match what production ran (§21.4)
- Regulated wording and consent (§23)
- Agent and model access to client data (§24)

**Tier 2 — strong standards (technical debt control).** Violations build up
debt and should be fixed.

- Module structure, frontend and backend (§4)
- API and hooks separation (§5.1, §6)
- Query keys and cache invalidation (§11.2, §19.1)
- File size and responsibility (§20.1)
- Logging and observability (§5.1, §22)
- Spacing, typography and layout from the design tokens (§8)
- Accessibility, WCAG 2.1 AA minimum (§8.3)
- Phone-width behaviour of every admin screen (§8.6)
- Key naming and repository access for stored data (§5.4, §21.2)
- Filename and repository layout (§4.4)

**Tier 3 — guidelines (review and justification).** A deviation is acceptable
with a written reason.

- Component splitting heuristics
- Performance optimisations (§13)
- UI composition inside a module
- Animation, transitions and micro-interactions

## 3. Core architectural principles

### 3.1 Dependency direction

**Enforced** — `npm run depcruise` (`quality/dependency-cruiser.cjs`), zero
violations allowed.

All dependencies flow inward:

```text
Presentation (UI) → Hooks → API → Types
```

- Business logic never depends on UI frameworks, routing or rendering.
- A module directory is a hard boundary. Code outside a module imports only
  from its public barrel (§4.1).
- Circular dependencies are structural defects and are removed.
- When two modules need the same thing, move it to where it belongs
  (`src/shared/`, or its own module). Routing an import through a barrel that
  also exports the module's page usually creates a cycle.

### 3.2 Three-tier server architecture

```text
Frontend (React) → Server (Hono Edge Functions) → Data (Supabase Auth + Postgres)
```

- The frontend never writes data to Supabase directly. Every write goes through
  the server.
- The server is the single authority for business logic, validation and data
  integrity.
- Supabase Auth provides identity. The server enforces authorisation.
- Where data is stored, and how the server reaches it, is §21.

**Central API client.** **Ratcheted** — `raw-fetch-baseline` and
`anon-key-bearer-baseline`.

All frontend calls to the main Edge Function go through the central API client
at `src/utils/api/client.ts` (the exported `api` instance). It owns token
handling, endpoint resolution (`src/utils/api/config.ts`,
`resolveEndpoint.ts`), the error contract (`APIError`, §10) and dead-session
handling. It also sends `/operating-manual/` to that function.

The other small functions each have one thin client, which borrows the session
token from `api`: `fundsApi.ts`, `willsApi.ts`, `pushApi.ts` and
`reportsApi.ts` under `src/utils/`. `src/services/calculatorReport.ts` needs no
session.

- Raw `fetch()`, `axios` or `XMLHttpRequest` to a Supabase Functions URL from
  frontend code is forbidden. So are hand-built endpoint URLs and a hardcoded
  project ref.
- The only place that knows the Supabase URL and anon key is
  `src/utils/supabase/info.tsx`. The API client and the Supabase Auth client
  read it. Feature code uses `api`.
- A new endpoint is added as a typed method on the API client, not as a fetch
  in a component or hook.
- The client repeats a read that got no answer. It sends a write once, because
  one that got no answer may have been done all the same. Pass
  `{ retryTransientFailures: true }` for a write only when the server
  recognises the repeat, or when doing it twice does no harm.
- While a write is on its way, the same write to the same address is not sent
  again: each press gets the one answer (`repeatedWrite.ts`). The button still
  has to show that it waits, because each press also gets its own message.

## 4. Module structure

### 4.1 Frontend module structure

Each module is one domain responsibility. If a file does not clearly belong in
the structure below, the module is probably doing too much.

```text
module-name/
├── index.ts(x)     # The public barrel: the only file other modules import
├── api.ts          # Data boundary: calls the central API client
├── types.ts        # Type definitions
├── constants.ts    # Labels, mappings, configuration
├── hooks/          # React Query hooks, the only consumers of api.ts
├── components/     # Module-scoped components
├── utils.ts        # Pure functions (optional)
├── __tests__/      # Tests, next to the code (§20.2)
└── README.md       # Why the module is built the way it is (§16)
```

**File set — Target.** `index.ts` or `index.tsx`, `api.ts` and `types.ts` are
required in a new module. Older modules are brought in line when they are
reworked.

**Cross-module imports — Enforced** by dependency-cruiser's
`no-cross-feature-internals` and `no-outsider-admin-internals`.

Code outside a module imports only from that module's barrel. Importing another
module's `api.ts`, `types.ts`, `hooks/` or `components/` is forbidden.

```ts
// Good: the barrel
import { ClientList } from '@/components/admin/modules/client-management';

// Bad: another module's internals
import { useClientList } from '@/components/admin/modules/client-management/hooks';
```

Types and contracts that cross module boundaries belong in `src/shared/`.

Client-facing feature modules live under `src/components/features/` and follow
the same rules; see that folder's README.

### 4.2 Backend module structure

**Reviewed.** Body validation is **Ratcheted** — `route-validation-baseline`.

The main function's code lives in `src/supabase/functions/server/`:

```text
server/
├── {domain}-routes.ts       # Hono handlers: thin, delegate to the service
├── {domain}-service.ts      # Business logic and orchestration
├── {domain}-validation.ts   # Zod schemas for input
├── {domain}-types.ts        # Server-side types (optional)
└── repositories/            # Storage access (§21.2)
```

- Route files parse input, call the service and return the response.
- Services own business logic and cross-entity consistency.
- Validation schemas are defined separately and applied in the route handler.
  Derive a schema from what the handler actually reads, not from what the
  payload is imagined to be.
- Services may call other services. They never import route handlers.

The eight small functions live beside it, in `src/supabase/functions/<name>/`.
Each builds its app with `createFunctionShell`
(`server/function-shell.ts`: CORS, body limit, request id, error handler and
health probe) and imports from `server/` only what it needs. A new server
feature goes in a small function: see **Standing constraints** in `STATUS.md`.

```ts
// {domain}-routes.ts: thin dispatcher
app.post(
  '/action',
  requireAuth,
  asyncHandler(async (c) => {
    const input = ActionSchema.parse(await c.req.json());
    const result = await service.performAction(input);
    return c.json({ success: true, ...result });
  }),
);

// {domain}-service.ts: business logic
async function performAction(input: ActionInput): Promise<ActionResult> {
  // rules, repository calls, cross-entry consistency
}
```

### 4.3 Barrel exports

**Reviewed.**

- Each module has exactly one barrel: `index.ts` or `index.tsx` on the
  frontend, `export default app` for a backend route module.
- Never have both `types.ts` and `types/index.ts` in one module. If types need
  splitting, use `types/index.ts` re-exporting from sub-files.
- Prefer named exports. Route modules are the exception.

### 4.4 Filenames, storage and repository layout

**Reviewed.**

**Frontend (`src/`)**

- React components: PascalCase, `.tsx` (`ClientList.tsx`).
- Hooks: `use` + camelCase, `.ts`, under `hooks/` (`useClientList.ts`).
- Module scaffolding: the fixed names in §4.1.
- Admin module folders under `src/components/admin/modules/`: kebab-case
  (`client-management/`).

**Server (`src/supabase/functions/server/`)**

- `{domain}-routes.ts`, `{domain}-service.ts`, `{domain}-validation.ts`,
  optional `{domain}-types.ts`.
- Routes are registered in the existing `mount-*.ts` files. Do not create a
  parallel entry tree.
- Each function's deploy entrypoint is `supabase/functions/<name>/index.ts`. The
  main one, `make-server-91ed8379`, imports
  `src/supabase/functions/server/index.tsx`.

**Storage boundaries**

- Database: structured records (§21). Never large binaries.
- Supabase Storage: files (PDFs, images, uploads). The owning service and its
  module README document each bucket and path scheme, in the change that adds
  it.
- Deleting a stored file: remove the file first, and drop the record that
  points at it only once Storage confirms. If Storage refuses, answer an error
  and keep the record, so the delete can be tried again. Dropping it anyway
  leaves the file stored with nothing pointing at it, while the user is told it
  is gone. Storage treats a path that is already missing as success, so a
  missing file never blocks a delete. Storage reports a refusal in `error`
  rather than by throwing, so check it.
- Storage refuses a path with an accent, a long dash or a bracket in it
  (`InvalidKey`). Build the path from safe letters and keep the name as it was given
  in the record. A link saves under that name with `&download=<name>`.
- A text file that somebody chose is read with `fileText`
  (`src/shared/formatting/fileText.ts`), never as UTF-8 straight away: Excel on
  Windows saves in another alphabet (§20.3). A file field stays silent when the same
  name is chosen again, so empty it where a corrected file is likely.
- Browser `localStorage` and `sessionStorage`: non-sensitive UX state only.
  Never secrets, tokens or durable personal information.

**Repository layout**

- `src/`: application source. The alias `@/` maps to `src/`.
- `src/shared/`: types, Zod schemas and pure utilities used by both the SPA and
  the Edge Functions.
- `src/site/`: the public website in the Navigator design.
- `public/`: static assets served as they are.
- `scripts/`: build and maintenance automation. Never imported by runtime code.
- `supabase/migrations/`: the database's history (§21.4).
- `design-system/`: the Untitled UI kit, **not used by the site yet** (§8.1).
- `middleware.ts`: the Vercel edge middleware. It imports only
  `src/middleware/`, which copies what it needs from the app. An import from the
  rest of the SPA breaks the Vercel build.

## 5. File responsibility by layer

### 5.1 API layer and logging

**Reviewed.**

A module's `api.ts` is the only frontend layer that talks to the server. It:

- holds all queries and mutations for the module;
- maps raw responses into stable application models where that helps clarity;
- returns typed results or controlled fallbacks;
- never lets a raw error escape (§10).

Client-side permission checks are for UX only. They are never security (§12.4).

**Logging**

- Logs are structured and carry context. They never carry personal information
  (§12.2).
- The Edge runtime writes HTTP responses to stdout. A stray stdout write
  corrupts a response. `console-override.ts` redirects `console.log` and
  `console.info` to stderr and is imported first in `index.tsx`. Never remove
  it or import anything before it.
- On the server, use `createModuleLogger` (`stderr-logger.ts`). It writes
  through `console.error` and `console.warn`, which is all that Supabase keeps
  of a function's output, and attaches the request id (§22). Errors and
  warnings are always written; the other levels only while the secret
  `NW_LOG_LEVEL` is `info`.
- The logger hides email addresses, phone numbers, identity numbers, the names
  of stored files, the text a JSON parser quotes in its error and the keys in
  `SENSITIVE_KEYS`. It cannot recognise a person's name in a sentence, so never
  pass one. A refusal that someone may have to look into is a `warn`, not an
  `info`.
- In the SPA, `console.log` is a lint warning, and warnings fail CI.
  **Enforced** — ESLint `no-console` with the zero-warning ratchet.
- Decorative logging (emojis, verbose traces) does not reach production.

### 5.2 Types layer

**Reviewed.**

- A module's types live in its `types.ts`. Public types are exported from the
  barrel; internal types are not.
- Database row types may mirror the schema exactly. Application models may
  differ where that is clearer. Map explicitly; do not leak database shape into
  the UI.
- Input, update and filter types are separate and deliberate.
- Frontend response types match what the server returns. When the server adds a
  field, the frontend type changes in the same change (§9.3).
- Over-exporting types increases coupling.

### 5.3 Constants and configuration

**Reviewed.**

Non-trivial constants are centralised and typed:

- labels and enum mappings;
- status mappings, including badge styling and labels;
- default filters;
- query behaviour (stale times, debounce values);
- date, number and currency formats;
- table column configuration.

Status presentation is config-driven, never inlined in JSX:

```ts
export const ACCOUNT_STATUS_CONFIG = {
  active: { label: 'Active', tone: 'ok' },
  suspended: { label: 'Suspended', tone: 'warn' },
  closed: { label: 'Closed', tone: 'bad' },
} as const;
```

The tone is a `DsTone`. It resolves to a colour through the design tokens
(§8.3). Do not put hex
values or one-off colour classes in a config map.

### 5.4 Key-value store conventions

**Reviewed** for naming. Direct access is **Ratcheted** (§21.2).

A large part of the data still lives in the `kv_store_91ed8379` table. Section
21 says where new data goes. These rules apply to everything that remains in
the key-value store.

Key naming:

```text
{entity_type}:{entity_id}:{facet}

user_profile:{userId}:personal_info    # client profile
security:{userId}                      # auth and security flags
policies:client:{userId}               # a client's policies
user_profile:{userId}:client_keys      # aggregated financial keys
```

- Keys are deterministic and can be rebuilt from entity identifiers.
- Key prefixes define scan boundaries.
- Values are JSON objects, not raw strings. No large binaries.
- Check the keys production actually holds before reading a new prefix. A route
  has shipped reading keys that nothing writes.

**Multi-entry consistency (non-negotiable).** When one logical entity spans
several entries, all of them change together.

```ts
// Good: both entries change in one operation
await Promise.all([
  kv.set(`security:${userId}`, { ...security, deleted: true, suspended: true }),
  kv.set(profileKey, { ...profile, accountStatus: 'closed' }),
]);

// Bad: one entry changes, the other still says 'active'
await kv.set(`security:${userId}`, { ...security, deleted: true });
```

Breaking this has caused production bugs in which deleted clients kept
receiving communications.

## 6. Hooks (data access layer)

**Reviewed.**

Hooks are the only consumers of `api.ts`.

- All server state is managed by React Query. Server data is never copied into
  local UI state.
- Hooks are narrow and named after intent (`useClientDetails`).
- Query keys come from the central factory (§19.1).
- Mutations invalidate the queries they affect and give the user feedback.
- Hooks orchestrate data flow. They hold no business rules.

```ts
export function useClientList(filters: ClientFilters) {
  return useQuery({
    queryKey: clientKeys.list(filters),
    queryFn: () => api.getClients(filters),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}
```

### 6.1 Client-side permission checks are for UX only

A hook or component may hide what a role cannot use (`canDo()` and similar).
That is a convenience for the user. The server checks the same permission again
on every route (§12.4). A screen that hides a button is never the control.

## 7. Presentation layer (UI)

**Reviewed.**

UI components:

- handle layout, interaction and local UI state only;
- never fetch data directly;
- never hold business logic;
- handle loading, empty and error states explicitly;
- are built from the shared components (§8).

```tsx
// Good: clear separation
function ClientList() {
  const { data, isLoading } = useClientList(filters);

  if (isLoading) return <ModuleSkeleton />;
  if (!data?.length) return <DsState title="No clients yet" />;

  return <ClientTable data={data} />;
}

// Bad: data access and a business rule inside the component
function ClientList() {
  const [data, setData] = useState([]);

  useEffect(() => {
    fetch('/api/clients').then((res) => {
      setData(res.filter((c) => c.status === 'active'));
    });
  }, []);

  return <div>{/* ... */}</div>;
}
```

### 7.1 Derived display state

When a display status depends on several source fields, derive it in a pure
function. Never inline the logic in JSX.

```tsx
// utils.ts
export function deriveAccountStatus(client: Client): 'active' | 'suspended' | 'closed' {
  if (client.deleted || client.accountStatus === 'closed') return 'closed';
  if (client.suspended || client.accountStatus === 'suspended') return 'suspended';
  return 'active';
}

// in the component
const status = deriveAccountStatus(client);
const cfg = ACCOUNT_STATUS_CONFIG[status];
return <DsPill tone={cfg.tone}>{cfg.label}</DsPill>;
```

## 8. Design system

The admin wears the website's **Navigator** design: navy ink, ivory paper, warm
hairlines, and one violet used for actions, active states and focus only.
[`STATUS.md`](STATUS.md) describes how it is wired; this section is the rules.

### 8.1 Where the design lives

**Reviewed.**

| What                           | Where                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| Tokens (`--nw-*`)              | `src/styles/globals.css`                                                             |
| Admin and portal theme         | `src/styles/admin-navigator.css`, on `html.nw-admin-theme` or `html.nw-portal-theme` |
| Admin component styles (`ds-`) | `src/styles/admin-ds.css`                                                            |
| Admin building blocks (`Ds*`)  | `src/components/admin/layout/page/ds.tsx`                                            |
| Page scaffolding               | `src/components/admin/layout/page/` (header, tabs, skeleton, error, URL)             |
| Shared primitives              | `src/components/ui/`                                                                 |
| Public website                 | `src/site/`                                                                          |
| Platform emails                | `src/shared/email/emailLayout.ts` (§25)                                              |
| The admin design boards        | The reference a screen is checked against                                            |

- Before building new UI, look at how the same pattern is already built in
  another module and match it.
- If a pattern is missing, add it to the shared layer. Do not build a private
  variant inside a module.
- `design-system/untitled-ui-react/` is the Untitled UI kit kept for a future
  migration. **The site does not use it and cannot import from it.** See
  [`../design-system/README.md`](../design-system/README.md).
- The admin theme is scoped. `AdminLayout` puts `nw-admin-theme` on `<html>`
  while the admin is open. Client documents previewed or exported from the
  admin keep their own palette, so a theme change never alters an exported PDF.
  The client portal wears the same sheet: `PortalShell` puts
  `nw-portal-theme` on `<html>` while it is mounted. The public site wears
  neither. **Enforced** — `AdminLayout.theme.test.tsx`, `PortalShell.test.tsx`.

### 8.2 Design system rules

**Reviewed.**

Tier 1:

- Shared UI comes from the shared components.
- Colours, spacing, radii and fonts come from the tokens. No hard-coded hex
  values or one-off sizes in module code.
- If the design does not cover a pattern, extend the shared layer rather than
  work around it.

Tier 2:

- Modules may compose components. They do not re-implement primitives.
- Custom UI uses the tokens for spacing, colour and type.

### 8.3 UI standards

**Reviewed**, except where a gate is named.

**The look**

- Violet (`--nw-violet`) is for actions, active states and focus. It is not a
  decoration colour.
- Text on a violet button is white. Never dark text on violet.
- Corners: 4px for controls, 8px for cards and panels. Nothing rounder.
- Type: Inter for everything. Newsreader for page and dialog titles only.
  Section and card titles stay Inter, so one page never mixes the two at the
  same rank.
- Form controls are outlined in `--nw-control-border`, which meets the 3:1
  contrast WCAG 1.4.11 needs. The lighter hairline is for dividers only.

**Visual hierarchy**

- One primary action per view, in violet.
- Secondary actions are quieter.
- Destructive actions use the danger colour and ask for confirmation
  (`useConfirm`).

**Data presentation**

- Rand amounts display as `R1,234,567` or `R1,234,567.89`: an "R", a comma
  every three digits, a full stop for cents. Use `formatCurrencyWhole` and
  `formatCurrency` from `src/utils/currencyFormatter.ts`. Never
  `toLocaleString()` or `Intl.NumberFormat('en-ZA')`, which print spaces in
  some runtimes.
- Numeric input. **Enforced** — ESLint (`eslint.config.mjs` §3b). Every number
  a user types goes through one of two components:
  - `NumberInputField` (`components/ui/number-input`) for plain numbers: ages,
    counts, years, percentages. What is typed is what shows. No separators, no
    leading zero.
  - `CurrencyInputField` (`components/ui/currency-input`) for rand amounts. It
    shows its own "R", and the commas and the cents separator appear while the
    user types.

  A native `type="number"` input, or the blur-time helpers
  `formatCurrencyInput` and `cleanCurrencyInput` in a component, is a lint
  error.

- Dates display as `dd MMM yyyy` (for example 05 Dec 2026) in every module. Use
  `formatDay` and `formatDayTime` from `src/shared/formatting/format.ts`.
- **A date or a number never follows the reader's browser.** `toLocaleString()`,
  `toLocaleDateString()` and `toLocaleTimeString()` without a locale print
  2 November as 11/2/2026 on a computer set to American English. **Enforced** —
  `src/shared/formatting/__tests__/format.test.ts`.
- **Spreadsheet files are written and read in one place.** `toCsv` and `parseCsv`
  (`src/shared/formatting/csv.ts`) keep accents, accept semicolons, and stop a
  name that starts with "=" from running as a formula. `saveCsv` offers the file.
- Tables use the same column sizing, sorting, filtering and pagination
  patterns everywhere.

**Status colour vocabulary**

| Tone (`DsTone`) | Colour | Meaning             | Used for                               |
| --------------- | ------ | ------------------- | -------------------------------------- |
| `ok`            | Green  | Active, approved    | Active accounts, approved applications |
| `warn`          | Amber  | Needs attention     | Suspended accounts, pending actions    |
| `bad`           | Red    | Closed, failed      | Closed accounts, failed operations     |
| `info`          | Blue   | Neutral information | Preview modes, neutral indicators      |
| `brand`         | Violet | Platform or system  | Platform actions, system operations    |

The tones resolve to the Navigator status colours through the theme. Status
indicators are config-driven (§5.3). Colour is never the only signal: a status
always has a label.

**Summary figures.** Use `DsStats` and `DsStat` (or `StatCard`). Do not build a
module-specific stat card.

**Forms**

- Validation and error display are the same everywhere.
- Required fields are marked. Labels are descriptive.
- Multi-step forms show progress (`DsSteps`).
- A submission gives immediate feedback: a toast on success, an inline message
  on failure.
- **What is wrong with a field is said while it is wrong**: not before anything was
  typed, and not once it is put right.
- **A page whose work is stored only at the end asks before it is left.** Use
  `useUnfinishedWork` (`src/components/shared/unsaved-changes/`) and draw its
  `leaveDialog` on every way the component can return. Opening a page and looking
  at it never asks.
- **A field that changes nothing is not offered.** Show it as text, with the way to
  the place that does change it.

**Navigation**

- Module navigation works the same in every module. Level 1 tabs are
  `NavTabs`. Tabs and sub-tabs never behave differently from one module to the
  next.
- Breadcrumbs show where the user is.
- Cmd+K opens global search.
- A record has its own address (`useRecordInUrl`), so Back returns to the list
  and a link opens the record.
- Another module or record is a new entry in the browser's history. A tab replaces
  the one before. So Back returns to the page that was open.
- A card or a shortcut that leads to another module is shown only to somebody who
  can open it: `useCurrentUserPermissions().can(module)`.

**Feedback and states**

- Loading: `ModuleSkeleton` or a skeleton that matches the layout.
- Empty: say what belongs here and what to do next (`DsState`).
- Error: say what went wrong and offer a retry (`ErrorState`).
- Success: a brief toast.
- **Nothing is claimed before the answer is there.** A figure, "none" or "all read"
  appears once the server has answered. Until then a placeholder or "—". After a
  failed read the screen shows the failure, and never an empty form that can be
  saved over what is stored.
- **A stored code is shown in words**, and the words stand in one place (§19.4).

**Accessibility (WCAG 2.1 AA minimum)**

- **Every interactive element works from the keyboard.** Use a real `<button>` or a
  link. Where a whole card or row reacts to a press, spread `pressable(onPress)`
  (`src/utils/pressable.ts`) on it. A row that holds buttons of its own keeps the
  mouse shortcut, and its name is the button. Never put a control inside another
  control. What shows only under the pointer uses the class `ds-reveal`, so that
  the keyboard and a tablet reach it too. **Enforced** — `keyboard-reach.test.ts`.
- **Every field and every icon-only button has a name.** The shared `Label` names
  the one field beside it. A group of choices is a `role="group"` with a name. An
  icon-only button, a progress bar and a meter need an `aria-label`. **Enforced** —
  `named-fields.test.ts`.
- **A choice says that it is chosen**, not only by its colour: `aria-pressed` on a
  button that shows a choice, `aria-current` on a step or a page, `aria-expanded`
  on what opens something, `aria-sort` on a sorted column.
- **The keyboard is never left nowhere.** A window gives the focus back to what
  opened it (the shared `Dialog` and `useConfirm` do this). A box that is switched
  off while an answer is on its way uses `useKeyboardBack`.
- **A file field that opens by its label** is `sr-only` inside a `relative` label. The
  keyboard cannot reach one that is `hidden`. **Enforced** — `keyboard-reach.test.ts`.
- A page has one `<main id="main-content">`, which "Skip to content" jumps to.
- Focus is clearly visible.
- Colour is never the only way information is carried.
- Form errors are announced to screen readers.
- Text contrast meets AA.
- Meaningful images have alt text.

**Responsive behaviour** is §8.6.

### 8.4 Rules for AI builders, and platform constraints

**Reviewed.**

An AI builder working on the UI must:

- build from the shared components and tokens in §8.1;
- look at existing modules for the established pattern first;
- avoid introducing a parallel UI abstraction;
- follow the house rules in §8.5 and the phone rules in §8.6.

**Keep Ask Vasco informed.** Vasco reads the platform through tools
(`vasco-tools.ts`), and `vasco-client-record.ts` shapes what a client record
tool returns. When a change touches the client-facing schema, stored key
patterns, portfolio summary logic, FNA or INA storage, communication history or
document history, update what those tools return in the same change, and keep
reads backward compatible during a migration. How Vasco is built is in
[`architecture/ask-vasco.md`](architecture/ask-vasco.md).

**Platform constraints**

- Routing imports come from `react-router`. `react-router-dom` is not a
  dependency of this project.
- Package imports are bare (`import { toast } from 'sonner'`). Never add a
  version suffix.
- Config-driven UI resolves icons through `resolveIconComponent()` or
  `resolveIcon()`, which fall back to `FileText`.
- The Figma Make workarounds from v5 and v6 are retired. The project no longer
  runs in that environment.

### 8.5 House design rules

**Reviewed.** These are the owner's standing decisions. They apply to every
admin screen.

1. **No side panels.** A record or a long form is a full page with its own
   address. A short form is a centred dialog. The admin uses no sheet or
   drawer.
2. **No placeholder or explanatory filler text.** A screen shows the real
   design and real content. Text that explains the design to the reader of a
   mock-up is not shipped.
3. **White text on violet buttons.** Never black or dark text on violet.
4. **Hover states are universal.** Every interactive element has one, and it
   follows the website's standard. No module invents its own.
5. **A sub-navigation bar is as wide as its items.** It does not stretch across
   the page when the items do not fill it.
6. **Tabs and sub-tabs work the same on every page.**
7. **The real Navigate Wealth logo**, the one the logged-out website uses.
   Never a stand-in. Draw it with `Logo.tsx` or from
   `src/shared/brand/brandLogo.ts`, never from a file path of your own.
8. **Unfinished features are switched off** for every role except super admin,
   and are marked with `SoonBadge`. A half-working feature is never shown to
   staff or clients.
9. **A redesign starts from what exists.** Check the live screen before
   redesigning it. Do not infer or invent functionality. No feature or function
   may be lost in a redesign.
10. **Simplicity first.** When two layouts do the same job, the simpler one
    wins.
11. **No ellipsis in a button, tab or menu.** A label is the plain word:
    "Publish", "Delete", "Saving". Never "Publish…" or "Saving…", in either
    spelling ("…" or "..."). A label is never clipped to "Product Managem…"
    either: the control is as wide as its label, the label wraps, or the row of
    tabs scrolls (§8.6). **Enforced** for the ellipsis — ESLint
    (`eslint.config.mjs` §3b), and for the sidebar — `Sidebar.test.tsx`.

### 8.6 Phone and tablet

**Reviewed.** There is no automated gate for admin screens at phone width yet.

Every admin screen must work on a phone. This is a requirement, not graceful
degradation. Desktop remains where the densest work is done.

Check every new or changed screen at 360px and 390px wide:

- The page never scrolls sideways.
- No control is clipped, overlapped or pushed off screen.
- A row of tabs that does not fit scrolls sideways (`.tab-strip`,
  `useTabStrip`). Tabs are never squeezed until their labels collide.
- A wide table scrolls inside its card, or becomes a list of cards. It never
  widens the page.
- Dialogs fit the screen and their actions stay reachable.
- Grids stack to one column.
- Nothing depends on hover alone.

The client portal is held to a stricter rule (§8.7), and every screen also runs
inside the store app (§8.8).

### 8.7 Client portal: phone and desktop equally

**Reviewed.** No automated gate checks a portal screen at both sizes yet.

The client portal is built for the phone and for the desktop at the same time,
to the same standard. Neither is a squeezed or stretched copy of the other.
Clients will use it in a browser and in the store app (§8.8).

- **Two layouts, designed together.** A portal screen has a phone layout and a
  desktop layout before it is built.
- **The same features on both.** Nothing is desktop-only or app-only, unless
  the device itself is the reason (Face ID, push notifications).
- **Navigation fits the device.** A phone gets a bottom tab bar and a back
  control on every inner page. A desktop gets the full navigation. Both lead to
  the same routes.
- **Built once, in the shared layer.** A table that becomes a list of cards on
  a phone, or a dialog that becomes a full-screen sheet, is one shared
  component. A module does not build its own.
- **Made for touch.** A tap target is at least 44px. Nothing depends on hover.
- **Done means both pass.** Check a new or changed portal screen at 360px and
  390px wide, and at desktop width, against the list in §8.6.

### 8.8 The store app

**Enforced** in part — `src/utils/platform/__tests__/nativeApp.test.ts` and
`src/utils/pwa/__tests__/displayMode.test.ts` hold the detection rules, and
`cors-origin.test.ts` holds the server's side. The `Mobile Build` workflow
builds both apps but does not block a merge. The rest is **Reviewed**.

The Android and iOS apps are this same build inside a Capacitor shell. How that
works is in [`architecture/mobile-app.md`](architecture/mobile-app.md). A
screen needs no app version, and must not get one.

- **One codebase.** Do not fork a screen for the app. Do not add a second
  router, a second login or an app-only page.
- **Ask `isNativeApp()`** (`src/utils/platform/nativeApp.ts`) when the store
  app must behave differently. Do not read the user agent. Do not import
  `@capacitor/core` into code the website loads on its first page: it would
  land in the entry bundle (§13). "Is this the installed app?" stays
  `isStandaloneDisplay()`, which is already true in the store app.
- **A link that leaves the app uses `linkOrigin()`.** Inside the shell,
  `window.location.origin` is `https://localhost`. A link built from it and
  sent in an email, or handed to a sign-in provider, goes nowhere.
- **Target: new tabs, downloads, uploads and sharing go through shared
  helpers.** Existing code calls `window.open` and builds download links
  inline. New code must not add more. A WebView does not save a file the way a
  browser does.
- **Pad fixed and sticky bars for the safe area**
  (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`), and size
  full-height layouts with `dvh`, not `vh`. The shell keeps pages clear of the
  notch for now; these two habits are what let that be removed.
- **Everything that tells a client something goes through `sendEmail()`**,
  and push follows the email: a delivered email of a mapped kind becomes a
  push through `push_outbox`
  ([`architecture/push-notifications.md`](architecture/push-notifications.md)).
  A feature does not send its own push. To push for a new event, catalogue
  the kind in `PUSH_KINDS` and map its email kind in a migration.
- **Push text is generic.** It crosses Apple's and Google's servers and shows
  on a lock screen, so it never carries a client's details (§23.4). "You have
  a new document", not whose or what.
- **After adding a native plugin**, run `npx cap sync` and commit what changed
  under `android/` and `ios/`.
- **Never commit a signing key**: no keystore, no `.p8` or `.p12` file, no
  service-account JSON. They are secrets of the store accounts.

## 9. TypeScript standards

### 9.1 Type safety

`strict` is on in `tsconfig.json`. **Enforced** — `npm run typecheck` (SPA) and
`npm run typecheck:deno` (the nine Edge Functions), both at a zero-error
baseline.

- `any` is forbidden in new code except a documented edge case. Prefer
  `unknown`. **Target** — the lint rule is off while the existing uses are
  removed.
- Function inputs and outputs are typed. Component props are defined
  explicitly.
- Enum-like values use `as const` or a TypeScript enum.

Boundaries are where typing matters most: API inputs and outputs, database
queries, external integrations, form schemas. Untyped boundaries are the most
common source of production bugs. Parse data crossing a boundary with a shared
contract (`parseContract` in `src/shared/contracts/`). **Ratcheted** —
`contract-coverage-baseline`, which must not fall.

`tsconfig.typecheck.json` excludes the Edge Functions. Only `deno check`
type-checks server code.

### 9.2 Type organisation

```ts
// types.ts

// Database shape
export interface ClientRow {
  id: string;
  name: string;
  email: string;
  status: ClientStatus;
  created_at: string;
}

// Application model (may differ from the database)
export interface Client extends BaseClient {
  status: ClientStatus;
  createdAt: Date;
  deleted: boolean;
  suspended: boolean;
}

// Input types
export interface CreateClientInput {
  name: string;
  email: string;
}

export interface UpdateClientInput {
  name?: string;
  email?: string;
  status?: ClientStatus;
}

// Filter types
export interface ClientFilters {
  status?: ClientStatus[];
  search?: string;
  dateRange?: [Date, Date];
  accountStatus?: 'all' | 'active' | 'suspended' | 'closed';
}
```

Module client types extend `BaseClient` (§19.3).

### 9.3 API response type synchronisation

**Reviewed.**

When the server adds, removes or renames a response field:

- the frontend response type changes in the same change;
- the hook's mapping carries the new field into the application model.

A stale response type loses data silently.

## 10. Error handling

**Reviewed.**

- Never swallow an error silently.
- **A read that failed is not an empty answer.** Do not answer `[]`, `0`, a default
  or "not found" for it. Let the error through, or say which part is not known:
  `null` from the server, "—" with "Couldn't load" on the screen.
  `server/__tests__/every-route-failed-database.contract.test.ts` asks every route
  while the database fails, and names the one that hides it.
- **Before a `catch` is taken away, look at every caller.** What it guarded may
  serve something beside the main task, and the main task must still go on.
- Never show a raw stack trace to a user, nor the words of the database or of a
  provider. Log the reason; answer with a sentence.
- One error shape crosses the API boundary: `APIError` from
  `src/utils/api/client.ts`.
- Partial failures degrade gracefully.
- Every admin module loads inside `ModuleFrame`, which provides the error
  boundary, the loading skeleton and the no-access state.

```ts
class APIError extends Error {
  statusCode: number; // HTTP status
  code?: string; // machine-readable code
  details?: unknown; // context, never personal information
}
```

User-facing messages are clear, say what to do next, expose no implementation
detail, and suit a financial professional.

```text
Good: "Unable to load client data. Please check your connection and try again."
Bad:  "Error: ECONNREFUSED at Socket.connect (net.js:1174:16)"
```

Every 5xx response reaches the issues dashboard (§22).

## 11. State management

### 11.1 Client (UI) state

Local UI concerns only: dialog visibility, form input values, filter
selections, table sorting and pagination, collapse states. Keep state close to
where it is used. State a link should restore belongs in the address
(`useUrlState`, `useRecordInUrl`).

### 11.2 Server state

**Reviewed.**

React Query only.

- Invalidate on mutation, always.
- Optimistic updates only when the UX needs them and they are demonstrably
  safe.
- Handle error and loading states explicitly.
- Query keys come from the factory in §19.1.
- **One key, one content.** Two queries with the same key share what either of them
  fetched, so they fetch the same thing. A screen that needs it in another form
  uses `select`; one that fetches something else gets a key of its own.
  **Enforced** — `queryKeys.contract.test.ts`.
- **An answer belongs to the item it was asked for.** On a slow connection the
  answer for the record opened before can arrive last. React Query keeps the two
  apart by their keys. A screen that still fetches by hand checks, after every
  `await`, that the item is the one shown before it uses the answer.
- **An emptied text is sent as an empty text.** The server keeps every field a
  change leaves out, so `value.trim() || undefined` makes clearing a text do
  nothing while the screen says "saved". Send `''`, or `null` where the server
  knows it.
- **An editor holds only what was changed.** The rest follows the stored record. A
  record is read again when the window gets the focus back or another part of it is
  saved, and that must not replace what somebody is typing.
- **Changes that rewrite one record go one after the other**: `useChangesInTurn`
  (`src/components/shared/`).

## 12. Validation and security

### 12.1 Validation

- Client-side validation is for the user: immediate feedback, format guidance,
  required fields.
- Server-side validation is for security: every input is validated again with a
  Zod schema in `{domain}-validation.ts`. **Ratcheted** —
  `route-validation-baseline`.
- A route of the main function can rely on `c.req.json()` to give an object or a list.
  `lazy-router.ts` answers 400 to a body that is neither, and hands on an empty form
  when there is no body. What stands in it is still the route's to check: an odd form
  may be refused, but it never ends in a 500, which is an entry on the Issues screen.
  **Enforced** — `every-route.contract.test.ts`.
- Error messages are clear, specific and suited to financial professionals.

### 12.2 Security

**Reviewed**, except where a gate is named.

**Never log personal information**: names, account or policy numbers, financial
details, contact details, identity numbers. This covers logs, error reports and
analytics events.

**Never trust the client.** All authorisation is on the server (§12.4).
Client-side checks are UX only.

**Row Level Security** is on for every table. The server reaches the database
with the service-role key, which bypasses RLS. So RLS protects against direct
access with the public key; it is not a substitute for the server's own checks
(§12.4, §21.4).

**Stored HTML** (articles, legal documents, messages, form texts) is drawn through
`src/utils/safeHtml.ts` only. It keeps what says how a text reads, and nothing
that moves it, covers the page or calls another address. Do not import a
sanitiser directly, and change such a text before it is written out, not after:
parsing it again can bring back what was taken out.

**Only our own files run as a script.** The site's Content-Security-Policy in
`vercel.json` is enforced for scripts and workers. An inline `<script>`, an
`onclick="…"` in an HTML string, a `javascript:` link, `eval` and a script from a
host the policy does not name do nothing. **Enforced** — `csp-inline-hashes.test.ts`
(an inline script in `index.html` needs its hash there) and
`csp-origin-coverage.test.ts` (an outside host is named in the policy or explained).

**Audit trails** for sensitive actions record who, when and what changed.

**Soft-delete** compliance-relevant data: mark it deleted, keep the history,
allow recovery (§23.3).

**Secrets** live in Edge Function secrets or Supabase Vault. Never in source, a
commit message, a pull request, a document or a log.

**Super-admin checks** go through `isSuperAdminEmail()` in
`src/supabase/functions/server/constants.ts`. Never compare against an email
literal inline. The allowlist's own behaviour is tested
(`super-admin-allowlist.test.ts`); that nothing bypasses it is held by review.

**Signup creates an unverified account, on purpose.** Sign-in is refused until
the emailed link is clicked. Do not change `email_confirm` back to `true`.

### 12.3 Client lifecycle management

**Reviewed.** Non-negotiable.

```text
Active → Suspended → Active (unsuspend)
Active → Closed (soft-delete)
Suspended → Closed (soft-delete)
```

**Suspension**

- sets `suspended: true` on `security:{userId}`;
- stores the previous `accountStatus` in the security entry;
- sets `accountStatus: 'suspended'` on the profile entry;
- changes both entries together.

**Unsuspension**

- sets `suspended: false` on the security entry;
- restores the previous `accountStatus` (default `'approved'`).

**Closure (soft-delete)**

- sets `deleted: true` and `suspended: true` on the security entry;
- sets `accountStatus: 'closed'` on the profile entry;
- keeps the auth account (compliance retention).

Only `account-suspension-repository.ts` changes these states. No screen closes a
client's account yet, and lifting a suspension leaves a closed account closed.

**Downstream guards.** Any code that enumerates clients to act on them
(communication, group membership, reporting) must:

- check `profile.accountStatus` for fast filtering;
- cross-check the `security:{userId}` flags;
- exclude deleted and suspended clients from recipient lists, group
  calculations and active counts.

The second check exists because older records can hold inconsistent status
values. An account without a `security:` entry is in its normal state: nothing was
ever set.

**The security log** of a person is written by the code that does the thing
(`writeActivityLog` in `security-shared.ts`) and names the account that did it
(`actorId`). Staff see who it was. The person's own copy leaves such details out,
and no route lets anybody write into it.

### 12.4 Edge security posture

This number is cited by `create-app.ts`, `cors-origin.ts` and the server entry
point. Its text was missing from v5 and v6.

- **Every route is guarded on the server.** A route with no granular auth guard
  is classified, with a reason, in
  `__tests__/route-auth-classification.ts`. **Ratcheted** —
  `route-auth-baseline`.
- **Authentication is not authorisation.** An authenticated route that touches
  a client's data also checks that the caller may see that client.
  **Enforced** — `auth-without-authz.test.ts` finds a handler that signs a caller
  in and then ignores who it is, and `every-route.contract.test.ts` asks every
  route of the nine functions for somebody else's record, as each kind of caller.
- **Being staff is not enough either.** A super admin gives each colleague the modules
  they may open, and what they may do in each. On a route of another module, or for
  something they were not given, the sign-in check gives them no role, so `requireAdmin`
  and every other check by role refuses them, and only what is their own stays open.
  `admin-modules.ts` names the modules for each address; one it does not name answers a
  super admin only. Enter a new router there, and a screen that starts to use another
  module's route. A DELETE asks for `delete`, and any other change for a right to change
  something. Enter there what does not fit that: what sends, publishes or approves, a POST
  that only reads, a DELETE that takes a part out of something. It asks for what the
  button and the route's own guard ask for. A route that does two things asks `callerMay`
  for the second. **Enforced** — `every-route-module.contract.test.ts`.
- **Whose account it is decides who may change it.** With a password, the second step
  or the address a person signs in with comes everything that person may open. So a route
  that changes an account it is given the id of asks `ensureCanAdministerTarget`: a super
  admin's is for a super admin, a colleague's for whoever has Personnel, a client's for
  whoever has Clients. **Enforced** — `account-of-another.contract.test.ts`.
- **About a client is not the same as theirs to change.** The access rule lets the
  client themselves through. What the practice writes (needs analyses, will
  drafts, advice records) uses `assertStaffClientAccess`.
- **Send a client what the screen shows, no more.** The whole answer is in the
  browser, whatever the page draws. A draft, an adviser's reason or an internal
  note is taken out on the server.
- **One way to verify a caller.** `auth-mw.ts` is the only file that asks whose a
  token is. Do not add another. **Enforced** — `auth-consolidation.test.ts`.
- **CORS is not a security boundary.** `NW_ALLOWED_ORIGINS` is a strict
  allow-list when set. When it is unset the server reflects the browser origin
  and logs a warning. That fallback is deliberate: a strict fallback locked
  production out on 2026-04-18. Do not tighten it in passing.
  [`STATUS.md`](STATUS.md) lists every deliberate fallback and what must be
  true before one is removed.
- **Request bodies are size-limited** before they are parsed.
- **An address that somebody else names is asked for with `fetchPublic`**
  (`ssrf-guard.ts`), and the answer read with `readUpTo` or `readText`. That
  refuses one inside our own network, also when a page redirects to it, and
  stops at a time and a size. **Enforced** — `outgoing-addresses.contract.test.ts`.

## 13. Performance and bundling

**Frontend**

- Admin modules are lazy-loaded with `React.lazy()`.
- **A module's entry file only passes things on.** The build is told that an
  `index.ts` of an admin module does nothing by itself, so a page that takes one
  helper from it does not download the module. A line there that runs something
  would be dropped. **Enforced** — `admin-entry-files.test.ts`.
- A dependency must not land in an eagerly loaded chunk, and a page outside the
  admin never loads the text editor, the drag-and-drop kit or the spreadsheet
  reader. **Ratcheted** — `npm run bundle:check`.
- Debounce search inputs (300–500ms).
- Virtualise long lists (100+ items). Paginate large datasets.
- Use `useMemo` for expensive computations and `useCallback` only where it is
  needed.

**Server**

- Route modules load lazily through `lazy-router.ts`, on first request. Mount
  files (`mount-core.ts`, `mount-modules.ts`, `mount-fna.ts`) register them and
  load no module code. A new route module is added to a mount file with the
  `lazy()` pattern.
- Batch reads for one request with `Promise.all()`, `kv.mget()` or a single
  query.
- Reads on a request path or a timer are bounded (§21.3).
- A long job runs in bounded steps that the caller repeats. One request that
  does everything hits the Edge CPU limit.
- A bulk action is one request, not a loop over the single-item endpoint.

**Deno imports (server only)**

```ts
// External packages: npm: or jsr: specifiers
import { Hono } from 'npm:hono';
import { createClient } from 'jsr:@supabase/supabase-js@2.50.0';

// Node built-ins: node: specifier
import process from 'node:process';
import { Buffer } from 'node:buffer';

// Hono middleware: subpaths
import { cors } from 'npm:hono/cors';
```

**General**

- Correctness and clarity first. Measure before optimising.
- Document performance-critical sections.

## 14. Admin operations and maintenance

### 14.1 Destructive or batch operations

**Reviewed.**

Any operation that changes data in bulk is dry-run first:

- it takes a `dryRun` parameter that defaults to `true`;
- in dry-run mode it does every read and all the logic, and skips the writes;
- it returns a full audit summary in both modes;
- it needs explicit confirmation before a live run.

```ts
app.post(
  '/maintenance/cleanup',
  requireAuth,
  requireAdmin,
  asyncHandler(async (c) => {
    const { dryRun = true } = await c.req.json();
    const result = await runCleanup(dryRun);
    return c.json({ success: true, dryRun, ...result });
  }),
);
```

In the UI: confirm before a live run, label results "Preview" or "Applied",
show the duration and the number of records affected, offer a detail table, and
refresh dependent data afterwards.

### 14.2 Maintenance endpoints

Register static maintenance paths before parameterised `/:id` routes, or the
parameter route catches them.

```ts
// Good: static path first
app.post('/maintenance/cleanup', requireAuth, requireAdmin, handler);
app.get('/:id', requireAuth, requireAdmin, handler);
```

## 15. Testing strategy

Testing follows risk, not a coverage percentage. Coverage floors exist so that
it cannot fall (§20.2).

Priorities:

- business rules and financial calculations;
- validation logic;
- API error handling;
- critical user workflows;
- compliance-sensitive paths;
- data transformations;
- multi-entry consistency in lifecycle operations;
- authorisation: the wrong role, the wrong client, the wrong owner.

Avoid snapshot spam, tests of third-party internals, rendering tests with no
behavioural value, and over-mocking.

**Every layer passing is not the feature working.** In November 2026 e-sign
could not complete an envelope while every layer's tests passed
([`INCIDENTS.md`](INCIDENTS.md)). A workflow that crosses layers needs one test
that runs it end to end.

**Test data has the shape the app writes.** Let the app's own code store the people
and records of a test, or copy the shape from a stored one. In December 2026 three
reports passed their tests and called nearly everybody "Unknown", because the test
people had been made up in the shape the reports expected.

**A test does not depend on how fast it runs.** Give a list one fixed moment, not the
running clock for each entry. A stand-in stays until the page is closed: a file's own
`afterEach` runs before that.

**A capability is wired the day it is written.** A mechanism is not done until
something calls it and a test fails when it is removed.

**A screen is opened before it ships.** **Reviewed.** A change to a screen, or
to a flow that crosses the browser and the server, is opened once in a real
browser before the pull request. Whatever that finds gets a test before it is
fixed, so it stays found. In November 2026 a module rebuild merged, and the
fixes from its review and from a browser walkthrough followed as two more pull
requests (#578, #579, #580); the walkthrough belonged before the first merge.
If a session cannot open the screen, the pull request says so.

Levels: unit tests for utilities and business logic, integration tests for
hooks, API layers and routes, end-to-end tests for critical workflows
(`e2e/`).

## 16. Documentation and governance

**Enforced** in part — `src/__tests__/docs-links.test.ts` fails when a Markdown
link does not resolve or a document is not reachable from
[`README.md`](README.md).

- A module has a `README.md` when it has constraints a maintainer would not
  guess: compliance, performance, security, an unusual data layout. It explains
  why, not what.
- Status is rewritten, never appended to. The conventions are in
  [`README.md`](README.md).
- Comments explain why an approach was chosen, why alternatives were rejected,
  regulatory requirements, performance considerations and known limits. They do
  not repeat the code.

**Known workarounds.** A workaround for a bug or platform limit is documented
where it is used, with what the problem is, why this workaround, what the
proper fix would be, and a searchable tag:

```ts
// WORKAROUND: <description>
```

## 17. Enforcement and process

Standards that nothing enforces decay. The gates run in
`.github/workflows/quality-check.yml`, and locally as one command,
`npm run verify`, which reads each result the way the workflow does
([`runbooks/shipping.md`](runbooks/shipping.md)). A test fails when the
workflow enforces a result that `verify` does not cover. `main` requires
`quality-check` and `e2e-smoke` to pass, the branch to be up to date, and every
review conversation to be resolved.

- **Nothing waits on a person.** No rule in this document adds a manual
  approval, a sign-off or a required section to a pull request. A change that
  passes the gates and is safe merges straight away, by auto-merge. A question
  for the owner is asked before the work, never as a condition on the PR.
- An exception to a rule is written down with its reason.
- When a ratchet has to rise, the pull request says why.
- When debt is fixed, the baseline is lowered in the same pull request.
- Tooling changes (hooks, CI checks, formatter sweeps) ship separately from
  runtime fixes. A tooling change has blocked a hotfix before.
- **Large work is sliced before it is written.** Work likely to pass about
  1,000 changed lines is split into slices. Each slice is one pull request,
  works end to end by itself, and merges before the next starts. The author
  states the slices, and how each will be known to work in production, before
  writing code.
- **Review comes before the merge.** A correctness review and the browser
  check (§15) are part of the pull request that adds the work. A follow-up
  "fixes from review" pull request means the first merged too early.
- **Open work is finished before new work starts.** A pull request older than
  7 days is merged or closed, with the reason, before its author opens another.

The pull request checklist is `.github/pull_request_template.md`.

## 18. Definition of done

A change is complete only when:

1. Structure and boundaries are respected.
2. Types are as strict as before, or stricter.
3. No new coupling is introduced.
4. Errors and logs follow the standards. No personal information in logs.
5. Existing behaviour is preserved.
6. Critical flows remain covered by tests.
7. The design rules are followed, including the house rules (§8.5).
8. The screen works at phone width (§8.6). A client portal screen works at
   phone and desktop width alike (§8.7), and inside the store app (§8.8).
9. Accessibility standards are met.
10. Check the [admin module guide](architecture/admin-modules.md) for affected
    constraints. If one changes, explain why in the guide or link to its updated
    source. Keep [`STATUS.md`](STATUS.md) accurate.
11. Security is reviewed: authorisation, validation, sensitive data.
12. Data consistency is verified for lifecycle operations.
13. Frontend types match the server's responses.
14. Regulated wording and consent were not changed unasked (§23.1).
15. **It is on `main` and deployed, and that was checked.** A change that is
    pushed, or has auto-merge armed, is not done. See the shipping protocol in
    [`../AGENTS.md`](../AGENTS.md).
16. It shipped as one slice (§17), and what the review and the browser check
    (§15) found was fixed before the merge.

## 19. Central key registries

Each registry is a single source of truth and is never duplicated.

### 19.1 React Query key factory

**Reviewed.**

All React Query keys are defined in `src/utils/queryKeys.ts`.

```text
domainKeys.all            → root prefix (invalidates the whole domain)
domainKeys.lists()        → all list variants
domainKeys.list(filters)  → one filtered list
domainKeys.details()      → all detail variants
domainKeys.detail(id)     → one entity
```

- A new domain adds its factory to `src/utils/queryKeys.ts`, never to module
  code.
- A module's `hooks/queryKeys.ts` is a one-line re-export and never defines
  keys.
- Inline key arrays (`queryKey: ['foo', id]`) are forbidden.
- Root prefixes are unique. A collision invalidates the wrong cache.
- Extending a factory key inline for a one-off query is acceptable. A recurring
  pattern is promoted to the factory.

### 19.2 Product key registry

**Reviewed.**

Every financial data point has a registered product key. The definitions live
in `src/shared/product-keys/` (`registry.ts` and `definitions/`). The Universal
Key Manager screen is at
`src/components/admin/modules/resources/key-manager/`.

```text
{category}_{metric}               individual field      risk_life_cover
{category}_{metric}_total         calculated aggregate  risk_life_cover_total
{category}_{metric}_recommended   FNA recommendation    risk_life_cover_recommended
profile_{section}_{field}         client profile field  profile_personal_first_name
```

- A new data point is added to the definitions for its category.
- `KEY_USAGE_MAP` in `key-manager/constants.ts` is updated when a module starts
  using an existing key.
- A key is either assignable (`isCalculated: false`) or derived
  (`isCalculated: true`). Never ambiguous.
- Key ids are immutable once deployed. Renaming needs a data migration.

### 19.3 BaseClient type

**Reviewed.**

Module client interfaces extend `BaseClient` from
`src/shared/types/client.ts`.

- Module-specific fields go on the extending interface.
- `BaseClient` stays minimal: only what cross-module utilities need.
- If an API returns another shape, `api.ts` normalises it to `BaseClient`
  fields and types the raw shape separately.

### 19.4 One answer to a question

**Reviewed**, except where a gate is named in §20.3.

Each of these was once worked out in several places that disagreed. Use the one
that is there, and change it there.

| Question                                                          | Answer                                                                                                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Who is this client: name, phone, date of birth?                   | `directoryPerson` (`src/shared/client-profile/`), on the server `client-display-name.ts`                                            |
| Where does this client's mail go?                                 | `client.email` in every list, `resolveContactEmail` on the server. Only the verified change on the Security tab changes it          |
| Does this person match what was typed?                            | `matchesTyped` (`src/shared/utils/`), in a list to choose from `PeopleCommand`                                                      |
| Who is this colleague?                                            | The staff list, before the name on the sign-in account: `resolveAdminDisplayNames`                                                  |
| What is my role, and may I open the admin?                        | `accountRole` (`src/utils/auth/`), `canOpenAdmin` (`src/shared/personnel-permissions.ts`)                                           |
| What has this client agreed to?                                   | `clientConsents` (`src/shared/compliance/`)                                                                                         |
| How do they get no more emails?                                   | `recordOptOut` (`newsletter-opt-out.ts`)                                                                                            |
| What day is it, and how is it written?                            | `saToday` and `daysUntil` (`src/shared/compliance/calendar.ts`), never `toISOString()`; `formatDay`, `formatDayTime`                |
| What is the word for this code?                                   | `src/shared/client-application/words.ts` for an application, an account and an urgency; `profileAnswers.ts` for a profile's answers |
| Is this a web address, or an email address?                       | `toWebUrl`, `toLink` (`src/shared/formatting/webUrl.ts`), `isEmailAddress` (`src/shared/email/`)                                    |
| How is text shown that comes as HTML?                             | In `.formatted-text`. The Tailwind typography plugin is not loaded, so a `prose` class does nothing                                 |
| How is an answer of an AI model shown?                            | `readMarkdown` reads it, `MessageRenderer` draws it, `layOutMarkdown` sets it in a PDF                                              |
| What may a risk rating not fall below, and what did a check find? | `ratingFloors`, `listsInWords.ts`, `adverseMedia.ts`, `reportDecisions.ts` (`src/shared/compliance/`)                               |

## 20. Code quality invariants

### 20.1 Maximum file size

ESLint enforces **600 counted lines** for Navigate Wealth TypeScript under
`src/`, including tests. Blank lines, comment-only lines and declaration files
are excluded. The warning allowance stays at zero.

- Existing larger files have [individual limits](../quality/baselines/source-lines.json).
  Lower the matching number when splitting a file. Remove its entry at 600
  or below, or when the file is deleted. A new filename starts at 600.
- Extract a complete responsibility behind the existing module boundary.
  Preserve behaviour with a test before moving it.
- The existing rules for scripts and the provider-portal worker stay in place.

### 20.2 Test location and coverage floor

**Enforced** — `npm test -- --coverage` and `npm run test:coverage:server`.

- Tests sit next to the code in `__tests__/`, named `*.test.ts(x)` or
  `*.spec.ts(x)`. Playwright specs live in `e2e/`.
- A `.test.tsx` and the test of a hook (`useSomething.test.ts`) run in a page (jsdom), any
  other `.test.ts` in plain Node: a page costs up to a second for every file. A `.test.ts`
  that needs one, for `localStorage` or a download, says so in its first line:
  `// @vitest-environment jsdom`.
- Edge Function tests live in each function's own `__tests__/` under
  `src/supabase/functions/`. They mock the `npm:`, `jsr:` and `Deno.*`
  specifiers so they run under Node.
- Mock network requests in Vitest, including writes during component cleanup.
  The shared test setup rejects unmocked fetches and fails the suite even
  when a caller catches the error. Local data and blob URLs still work.
- Coverage must not fall below the floor in `vitest.config.ts`, or the
  per-layer floors in `quality/vitest.config.server.ts`. Floors rise over time
  and are never lowered to make a change pass.

### 20.3 Banned patterns

| Pattern                                                               | Held by                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| Raw fetch to a Supabase Functions URL from the SPA (§3.2)             | Ratcheted — `raw-fetch-baseline`                       |
| Calling an address that no server route answers (§3.2)                | Enforced — `app-calls.contract.test.ts`                |
| A source file that nothing running uses                               | Enforced — `unused-source.test.ts`                     |
| SQL that changes the schema outside a migration (§21)                 | Enforced — `schema-in-migrations.test.ts`              |
| Drawing stored HTML without `safeHtml.ts` (§12.2)                     | Enforced — `safeHtml.test.ts`                          |
| A field or an icon-only button without a name (§8.3)                  | Enforced — `named-fields.test.ts`                      |
| Something only a mouse can press (§8.3)                               | Enforced — `keyboard-reach.test.ts`                    |
| A date or a number in the browser's own language (§8.3)               | Enforced — `format.test.ts`                            |
| A link in an email or a push message to a page that does not exist    | Enforced — `server-links.test.ts`                      |
| An AI request without the instruction not to keep it (§24.2)          | Enforced — `ai-requests-not-stored.test.ts`            |
| Code that runs in an admin module's entry file (§13)                  | Enforced — `admin-entry-files.test.ts`                 |
| SPA importing Edge Function source at runtime (type imports are fine) | Enforced — ESLint `no-restricted-imports`, depcruise   |
| Importing another module's internals (§4.1)                           | Enforced — depcruise                                   |
| Two different things kept under one query key (§11.2)                 | Enforced — `queryKeys.contract.test.ts`                |
| Direct key-value calls outside a repository (§21.2)                   | Ratcheted — `kv-direct-access-baseline`                |
| A route with no auth guard (§12.4)                                    | Ratcheted — `route-auth-baseline`                      |
| A second token check, or a caller signed in and then ignored (§12.4)  | Enforced — `auth-consolidation`, `auth-without-authz`  |
| A route that answers for another client's record (§12.4)              | Enforced — `every-route.contract.test.ts`              |
| A route for staff that does not ask for the module (§12.4)            | Enforced — `every-route-module.contract.test.ts`       |
| A route that changes an account without asking whose it is (§12.4)    | Enforced — `account-of-another.contract.test.ts`       |
| A route with an unvalidated body (§12.1)                              | Ratcheted — `route-validation-baseline`                |
| A route that fails on an odd form (§12.1)                             | Enforced — `every-route.contract.test.ts`              |
| Asking an address somebody else named without `fetchPublic` (§12.4)   | Enforced — `outgoing-addresses.contract.test.ts`       |
| Authorising on an email literal (§12.2)                               | Reviewed                                               |
| A native `type="number"` input (§8.3)                                 | Enforced — ESLint                                      |
| Sending an email without a catalogued kind (§25.1)                    | Enforced — `deno check`                                |
| New high or critical dependency advisories                            | Ratcheted — `npm-audit-baseline`                       |
| `"*"`, `"latest"` or version-suffixed import specifiers               | Reviewed                                               |
| `console.log` on the server (§5.1)                                    | Reviewed; `console-override.ts` contains it at runtime |
| Personal information in logs (§12.2)                                  | Reviewed                                               |
| Reading a chosen text file without `fileText` (§4.4)                  | Enforced — `fileText.test.ts`                          |
| Text in a PDF that has not passed `pdfLetters.ts` (§25.4)             | Enforced — `pdf-letters.test.ts`                       |
| A `prose` class, or stored HTML without a style for its lists (§19.4) | Enforced — `formatted-text.test.ts`                    |
| Code the server ships that its deploy workflow does not watch         | Enforced — `deploy-trigger.test.ts`                    |
| A workflow without named rights, or an action not named by its commit | Enforced — `workflow-rights.test.ts`                   |
| A side panel in the admin (§8.5)                                      | Reviewed                                               |

## 21. Data layer

The database is Supabase Postgres. Much of the data still lives in one
key-value table. The direction is real tables, reached through repositories,
one entity at a time. [`ROADMAP.md`](ROADMAP.md) has the sequence.

### 21.1 Where new data goes

**Reviewed.**

- **A real table** for anything that is queried, filtered, joined, counted or
  reported on, and for any record a regulator may ask for.
- **The key-value table** for schemaless or short-lived state: drafts,
  rate-limit counters, job markers, settings.
- **Supabase Storage** for files.

Do not add a new entity to the key-value table because that is where its
neighbours are.

### 21.2 Access goes through repositories

**Ratcheted** by `__tests__/kv-access.test.ts` in the server suite.

- Services read and write through a repository in
  `src/supabase/functions/server/repositories/`.
- `kv-direct-access-baseline` counts calls to the imported store. The check
  resolves import bindings, including renamed imports, and ignores comments.
  `kv-store-importers-baseline` separately counts modules that import the store.
  Both measurements cover the production server tree outside repositories.
- `kv-table-access.json` tracks direct queries against the table by file,
  operation and key family. The [inventory command](../quality/baselines/README.md#direct-table-access)
  reports source lines and separates the recovery and standalone code. Keep
  table names statically identifiable and move the query into a repository.
- Keep the store inside the repository. Passing it to a service, re-exporting
  it or loading it dynamically in a route hides who owns the keys and fails CI.
- Lower each affected baseline in the same pull request as the move. If
  splitting a module would add an importer, extract the repository first.
- **Change a record with `change()`.** A function that reads a record, waits for
  something slow and writes the record whole undoes what was saved meanwhile.
  `change()` reads it again right before the write, writes only if nobody else was
  first, and otherwise asks again with what they left. `changeClientPolicies` in
  `client-policies-repository.ts` does the same for a client's list of policies.
- Records that only make sense together are stored in one statement
  (`putTogether`): all of them, or none.
- A job that clears old rows deletes each only as it was read (`mdelUnchanged`).
  Deleted by key, a row that was written in between goes too.
- The database does not keep the order of an object's fields. Where the order
  matters, store a list or sort where it is shown.

### 21.3 Reads are bounded

**Reviewed.**

- Nothing on a request path or a timer reads a whole namespace.
  `kv.getByPrefix` is for one-off admin reads.
- A scheduled job filters in the database
  (`kv.getByPrefixWhereFieldEquals`, or a query against a table). A job that
  runs every minute must not load every record to find none are due.
- Lists are paginated and say when they are truncated.
- The data API returns at most 1,000 rows for one request and gives no sign that
  there were more. The `kv` helpers page past that. A direct table query must
  page too, or filter until it cannot match that many. Accounts are read with
  `listAllAuthUsers`, never `auth.admin.listUsers()`, which returns 50.

### 21.4 Migrations

**Reviewed.** The full rules and the verified state of every file are in
[`../supabase/migrations/README.md`](../supabase/migrations/README.md).

- **The filename is the version production recorded.** If the two disagree, the
  folder is lying.
- **Apply through `apply_migration` or `supabase db push`.** Never the
  dashboard SQL editor, which records no matching version.
- **A migration file states what production ran.** Fix a defect in a new
  forward migration. Do not edit history.
- **Name every index, and use `IF NOT EXISTS`.** An unnamed `CREATE INDEX` once
  created over a thousand duplicate indexes.
- **Every new table has Row Level Security on, and policies that gate on role
  or ownership**, not merely on being signed in. Grants are the minimum the
  table needs.
- **Functions set a fixed `search_path`** and are not executable by `anon` or
  `authenticated` unless that is the design.
- Run the database advisors after a schema change.

### 21.5 Moving an entity to a table

**Reviewed.** Follow the pattern FNA intake proved, one entity per piece of
work:

```text
migration + RLS → dual-write → backfill → read flag → cutover → retire the old path
```

- Characterisation tests pin the behaviour before the move.
- The move changes no response shape.
- Authenticated Ask Vasco keeps reading correctly throughout (§8.4).

### 21.6 Scheduled work

**Reviewed.** See
[`runbooks/scheduled-jobs.md`](runbooks/scheduled-jobs.md).

- Scheduled work runs from `pg_cron`. **No scheduled work runs in an admin
  browser tab.**
- `pg_cron` reports `succeeded` for a job whose HTTP call did nothing. A job
  proves it worked by what it wrote, and something checks that.
- When a job's schedule changes, any screen threshold that judges staleness by
  that schedule changes with it.

## 22. Observability

This number is cited by `create-app.ts`. Its text was missing from v5 and v6.

**Enforced** in part — `__tests__/create-app.test.ts`.

- Every response carries an `x-request-id` header. A valid incoming id is kept;
  otherwise the server creates one.
- Every log line written during a request carries that id, through
  `createModuleLogger`.
- Every 5xx response, thrown or hand-built, is reported to the issues
  dashboard. So is a scheduled job that is refused (`refused-jobs.ts`): the
  database that sent it does not look at the answer.
- Every email attempt is recorded (§25.1).
- Log lines say what happened and to which record id. They never carry personal
  information (§12.2).
- Known harmless log noise is listed in [`STATUS.md`](STATUS.md). Do not add to
  it; fix the cause.

## 23. Regulatory compliance

Navigate Wealth is an authorised financial services provider. The platform
handles personal and financial information, records advice, and collects
signatures and consent. The laws that shape the code are FAIS (advice and its
records), POPIA (personal information), ECTA (electronic signatures and
records) and FICA (client identification and screening).

This section sets engineering rules. **It does not interpret the law.** Where a
rule turns on a legal judgement, that is a question for the compliance officer,
asked before the work starts.

### 23.1 Regulated wording is changed only when asked

**Reviewed.** Tier 1.

Wording with legal effect is not written or changed by an engineer or an agent
on their own judgement. It changes only when the owner has asked for that
change. That covers:

- consent text (e-sign, marketing, terms);
- disclosures and disclaimers on advice documents, emails and the website;
- statements about what a signature, a record or the firm's licence means;
- privacy notices.

This is a limit on what a change may touch unasked. It adds no approval step:
a change the owner asked for merges like any other (§17). If a task seems to
need new regulated wording nobody asked for, raise it with the owner before
building, not on the pull request. Records a compliance review would ask for go
in `docs/compliance/`.

### 23.2 Never claim more than is true

**Reviewed**, with gates on specific cases.

- **Legal effect.** State what a thing is, not a stronger thing. The e-sign
  certificate describes an electronic signature as ECTA defines it. It does not
  call it an advanced electronic signature, and it does not promise that the
  document is legally binding.
- **Facts about the firm.** The public site states only checkable facts, all
  from `src/config/companyFacts.ts`. Reviews render only from
  `src/config/publishedReviews.ts`, each with a public link and date. No
  headcounts, years-of-experience totals or untraceable testimonials.
  **Enforced** — `companyFacts.test.ts`.
- **Product state.** A document, email or screen never says something happened
  when it only was attempted. "Sent" means accepted by the provider. "Signed"
  means the signed copy exists.

### 23.3 Consent and records

**Reviewed.**

- **Consent is versioned and immutable.** Once a consent text is active, it is
  never edited. New wording is a new version. Each person's record holds the
  version they actually saw (`esign-consent-registry.ts`). Any new consent
  follows the same pattern.
- **Opt-outs must keep working.** A security or design change never breaks an
  unsubscribe or withdrawal path. Tighten it another way.
- **Compliance-relevant records are kept.** Advice records, signed documents,
  audit entries, screening results and communication history are soft-deleted
  at most (§12.2). How long a record is kept is a compliance decision, not a
  default chosen in code.
- **A published record is frozen.** A record of advice, a signed envelope or a
  compliance report does not change after it is issued. A correction is a new
  version.
- **Sensitive actions are audited**: who, when, what changed, on whose record.

### 23.4 Personal information

**Reviewed.** Tier 1.

- Collect and show the minimum a task needs.
- No personal information in logs, error reports, analytics, URLs or push
  notification text.
- A list endpoint returns only the fields its screen shows. Identity numbers,
  dates of birth and bank details are not returned to a list.
- A public endpoint that takes an id returns only what the public page needs.
- Personal information sent to a third party (an AI model, an email or
  messaging provider, a screening service) is the minimum that provider needs
  (§24.2).
- An export or bulk download of client data is an audited action.
- A suspected exposure of personal information is reported to the firm's
  Information Officer straight away. Do not quietly fix it and move on.

### 23.5 Advice and information

**Reviewed.**

- The website's Ask Vasco gives general information. It holds no client data and
  is not presented as advice. Its guardrails and quotas fail closed.
  **Enforced** — `vasco-guardrails.test.ts`.
- AI may draft advice documents. A licensed adviser reviews and approves
  anything that reaches a client as advice. No path sends AI-written advice to
  a client unapproved.
- Calculations behind an FNA are tested (§15). A needs analysis that is wrong
  is a compliance problem, not a display bug.

## 24. AI, agents and external connections

The platform calls AI models, and outside AI agents work in it through MCP
connections, routines and token-protected endpoints.

### 24.1 Model calls go through the server

**Reviewed.**

- A model is called only from an Edge Function. Provider keys are Edge
  secrets. No key or direct provider call ever ships in the browser bundle.
- Models and providers are configured in `ai-model-config.ts`. A new provider
  is opt-in and added there, not hardcoded in a feature. The `wills` function
  is deployed apart from the main one and calls one model, Claude, which is
  set in `wills/claude.ts` and nowhere else. Records of Advice are written by
  ChatGPT, or by Claude through that same file when `ADVICE_RECORDS_MODEL`
  names a Claude model (`advice-records/ask.ts`).
- Never name a model from memory. A model name that did not exist once took
  every AI feature down. Vasco picks from a ranked list the account can
  actually serve.
- Calls a member of the public can trigger sit behind quotas that fail closed
  (`vasco-guardrails.ts`). AI routes are rate-limited per caller
  (`ai-usage-limit.ts`).
- Count against a limit in one step in the database (`takeFromLimits` in
  `repositories/request-limits.ts`, `checkRateLimit` in `rateLimiter.ts`). Reading a
  count and then writing it lets every request that arrives in between through.

### 24.2 What a model may see

**Reviewed.** Tier 1.

- Send a model the minimum personal information the task needs.
- **Access is set by the tools a place is given, never by the prompt.** Ask
  Vasco runs in three places. The website can search the general library only.
  The client portal adds the signed-in client's own record. The team assistant
  can read any client's record and is for staff only. Adding reach means adding
  a tool in `vasco-tools.ts`, on the server. On a To-Do card Vasco has no tools:
  it reads what is written there and can only write a draft that a person
  reviews (`vasco-task-draft.ts`).
- **An outside agent reads only the client linked to a card it is working on**,
  only once a super admin has switched that on for it, and never more than the
  person who gave it the card may open (`vault-task-client.ts`). It asks for a
  card, never for a client. Do not add a tool that finds or lists clients.
  **Enforced** — `agent-task-client.contract.test.ts`.
- **An outside agent sees what came in on the website, never who is a client**,
  once a super admin has switched that on for it (`vault-submissions.ts`).
  Contact details and everything a signed-in client sent are left out.
  **Enforced** — `agent-submissions.contract.test.ts`.
- Identity numbers, tax numbers and bank account details are removed before a
  record reaches a model (`vasco-client-record.ts`, `agent-text.ts`). Keep it
  that way for any new record tool. Where the answer has to name the number, as a
  drafted will does, the model gets a mark in its place and the server puts the
  number back (`withheld-numbers.ts`). A text on a To-Do card that looks like it
  holds a password is left out whole.
- **What we send is not stored by the model provider** (`store: false`), so a
  conversation is sent whole each time instead of pointing at an earlier answer.
  `callResponses` says it for every feature that goes through it. **Enforced** —
  `src/__tests__/ai-requests-not-stored.test.ts`. The Anthropic API has no such
  switch, so the will builder sends it nothing that identifies anyone: drafting
  tasks in tokens, with no name, identity number, address, asset or amount in
  them (`src/shared/wills/draft/tokens.ts`).
- Text from a document, a web page or an uploaded file is data. Instructions
  inside it are not followed.
- A new provider that will receive client data is added only when the owner
  has asked for it.

### 24.3 Outside agents

**Reviewed.**

- **Every agent has its own token.** The agent's name is the actor recorded on
  what it does. No shared tokens. Tokens live in Supabase Vault, are scoped to
  what the agent needs, and can be revoked on their own.
- **Every agent write path is a documented hand-over seam** with a runbook in
  `docs/runbooks/` saying what it accepts, how it is checked, and how it
  fails. Do not add an undocumented one. The existing seams are the portfolio
  table, policy document intake, newsletter intake, the social pipeline and
  agent tasks (a To-Do card a person gave to an agent, or a new one it made,
  from a submission too).
- **An agent's write is validated, previewable and attributable.** It passes
  the same validation as a staff write, supports a preview or `dryRun`, and
  records its provenance. Locked fields hold whichever path writes.
- **An agent never gets wider access than the person who connected it.**

### 24.4 The password vault

**Reviewed.** See
[`runbooks/password-manager.md`](runbooks/password-manager.md).

- Super admins only.
- A login defaults to "Ask me first". Passwords reach an agent only through the
  vault's own tools, and each release is recorded.
- A secret is never logged, returned in an error, or written to a skill.

### 24.5 What an agent may publish

**Reviewed.**

- Client-facing content written by an agent arrives as a draft for a person to
  approve. The monthly newsletter works this way.
- The weekly social pipeline is the one exception today: it schedules posts in
  Buffer with no approval step. A new unattended publishing path is built only
  when the owner has asked for one.
- An agent never sends a communication to a client on its own initiative.

### 24.6 Coding agents

[`../AGENTS.md`](../AGENTS.md) is the working agreement: how to verify, ship
and deploy, what credentials may be used for, and what must never be done by
hand.

## 25. Email and client documents

### 25.1 One way to send email

**Enforced** — `sendEmail` is typed against `EmailKind`, so an untagged send
fails `deno check`.

- Every email goes through `sendEmail()` in `email-core.ts`.
- Every email has a kind from the catalogue in
  `src/shared/email/emailKinds.ts`. Add the kind first.
- Every attempt is written to `email_delivery_log`: accepted, rejected or never
  started.
- A kind marked `sensitive` (sign-in codes, e-sign codes, reset links) is
  logged without a preview of its content.
- Bulk sends carry a `batchId`.
- The text part of an email is made of its HTML by `emailText`
  (`src/shared/email/emailText.ts`). Do not write a second one by hand.

### 25.2 One layout

**Reviewed.**

- Every platform email is wrapped in `src/shared/email/emailLayout.ts`.
- No images and no web fonts in the layout.
- It carries the FSP and registration line in the footer. Do not remove it
  (§23.1).
- Check a changed email in light and dark mode, and in Outlook for Windows.

### 25.3 Who receives it

**Reviewed.**

- Recipient lists pass the lifecycle guards in §12.3. A closed or suspended
  client is never emailed by a bulk send.
- Marketing email goes only to people with marketing consent, and every one
  carries a working unsubscribe link (§23.3). A client's own answer on their profile
  comes before everything else.
- What is stored under an email address moves with the person whose address changes
  (`followNewAddress`).
- Notifying subscribers of a publication is opt-in at publish time.
- A failed notification never fails the request that triggered it, and is
  never silently lost: it is logged and retried or surfaced.

### 25.4 Generated documents

**Reviewed.**

- A PDF the platform issues (a record of advice, a certificate, a legal
  document) uses the shared document layout and is unchanged by the admin
  theme (§8.1).
- The issued file is stored. It is not regenerated from current data later, or
  it would no longer be what the client received (§23.3).
- **A PDF's built-in fonts hold 218 characters.** One outside them stops the whole
  document in pdf-lib and garbles the whole line in jsPDF. Every jsPDF document
  passes through `drawsAnyText`, every built-in pdf-lib font through `takesAnyText`
  (`src/shared/formatting/pdfLetters.ts`). **Enforced** — `pdf-letters.test.ts`.
- Measure text as it is drawn: `drawnWidth` (`textLayout.ts`).
- A time in a document or an email names its zone, `Africa/Johannesburg`. The server
  runs on UTC.
- What is printed from the browser and may need more than one sheet uses
  `FLOWING_SHEETS_CSS` (`src/components/shared/pdf/flowingSheets.ts`), placed after
  `BASE_PDF_CSS`. The base alone is for pages already cut to one sheet, and hides the
  rest of a longer one.
- A detail that a text names (`{{profile_first_name}}`) is filled in by
  `blockDetails.ts` before the text is drawn, wherever it is drawn.
- Read a produced file to its end before it ships, and test its words
  (`src/test/pdfText.ts`).

## Final principles

1. **Clarity over cleverness.** Code should be obvious, not impressive.
2. **Explicit over implicit.**
3. **Boring is beautiful.** Predictable patterns over novel solutions.
4. **Delete before you add.**
5. **Types are documentation.** Make illegal states unrepresentable.
6. **Test the paths that matter.**
7. **Security and compliance are not optional.**
8. **Consistency enables speed.**
9. **The UI is a contract with the user.**
10. **If two records describe one entity, both must be correct.**
11. **Say only what was checked.** "Done", "live" and "fixed" are claims about
    `main` and production, not about a branch.

When a rule conflicts with reality, write down the exception and change the
rule. The goal is shared understanding and long-term safety, not blind
compliance.

## Changelog

### v7 → v7.1 (2026-12)

| Section | Change                                                                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §4.4    | Added: which names storage takes, and how a chosen text file is read.                                                                                                                                                |
| §8.3    | Added what a test now holds: names for fields and buttons, keyboard use, and one way to write dates and numbers. Added: ask before work is lost, claim nothing before the answer is there, and what Back returns to. |
| §10     | Added: a failed read is not an empty answer, and what to look at before a `catch` is taken away.                                                                                                                     |
| §11.2   | Added: one key holds one content, a late answer belongs to the item it was asked for, an emptied text is sent as an empty text, and an editor holds only what was changed.                                           |
| §12.2   | Added: stored HTML is drawn through `safeHtml.ts` only.                                                                                                                                                              |
| §12.3   | Added: what a missing security entry means, who writes the security log, and that no screen closes an account.                                                                                                       |
| §13     | Added: a module's entry file only passes things on.                                                                                                                                                                  |
| §19.4   | New. One place for each answer that used to be worked out in several.                                                                                                                                                |
| §20.3   | Added fourteen patterns that a test holds.                                                                                                                                                                           |
| §21.2   | Added: change a record with `change()`, store in one statement what belongs together, and delete old rows only as they were read.                                                                                    |
| §25     | Added: an email's text part, what moves with a changed address, which characters a PDF's fonts hold, and printing over several sheets.                                                                               |
| §8.5    | Added rule 11: no ellipsis in a button, tab or menu, and no clipped label.                                                                                                                                           |
| §15     | Added "a screen is opened before it ships": a browser check before the pull request, and a test for whatever it finds. Test data has the shape the app writes.                                                       |
| §17     | The gates run locally as `npm run verify`. Added slicing of large work, review before the merge, and finishing open pull requests.                                                                                   |
| §18     | Added item 16: one slice, with review and browser findings fixed before the merge.                                                                                                                                   |

### v6 → v7 (2026-12)

| Section      | Change                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Whole file   | Headings, lists and section numbers restored. Code examples fenced and repaired. Changelog moved to the end.                           |
| Introduction | Section numbers declared permanent. Every section now says how its rule is held: Enforced, Ratcheted, Reviewed or Target.              |
| §1           | Scope widened from the admin panel to the whole repository.                                                                            |
| §3.2, §21    | The key-value store is no longer described as the primary persistence layer.                                                           |
| §4.1         | The barrel is `index.ts` or `index.tsx`. The mandatory file set is marked Target.                                                      |
| §4.2, §4.4   | Server path corrected to `src/supabase/functions/server/`.                                                                             |
| §8           | Rewritten for the Navigator design. The old stat-card and colour-class standards are replaced by tokens and the `Ds*` building blocks. |
| §8.4         | Figma Make workarounds retired.                                                                                                        |
| §8.5         | New. The owner's house design rules.                                                                                                   |
| §8.6         | New. Phone and tablet rules replace "optimised for desktop, graceful degradation".                                                     |
| §8.7         | New. The client portal is built for phone and desktop equally.                                                                         |
| §8.8         | New. The store app: one codebase in a Capacitor shell, and what a screen must do to work in it.                                        |
| §9.1         | `any` marked Target, because the lint rule is off.                                                                                     |
| §10          | Error shape corrected to `APIError`. `ModuleFrame` named as the module error boundary.                                                 |
| §12.2        | Explains what Row Level Security does and does not protect, given the service-role key. Signup and super-admin rules added.            |
| §12.4        | Restored. Edge security posture: route guards, ownership checks, CORS fallback.                                                        |
| §15          | Added end-to-end and "wired the day it is written" rules, from incidents.                                                              |
| §16          | A module README is required where there are constraints to explain, not everywhere.                                                    |
| §18          | Added phone width, regulated wording, and "on `main` and deployed, and checked".                                                       |
| §19.2        | Product key registry path corrected to `src/shared/product-keys/`.                                                                     |
| §20.1        | States the real ceiling (1000, enforced) and the target (600).                                                                         |
| §20.3        | Each banned pattern now names what holds it.                                                                                           |
| §21          | New. Data layer: where data goes, repositories, bounded reads, migrations, moving an entity to a table, scheduled work.                |
| §22          | Restored. Observability.                                                                                                               |
| §17          | States that no rule adds a manual approval or a required section to a pull request.                                                    |
| §23          | New. Regulatory compliance.                                                                                                            |
| §24          | New. AI, agents and external connections.                                                                                              |
| §25          | New. Email and client documents.                                                                                                       |

### v5 → v6

| Section | Change                                                                                      |
| ------- | ------------------------------------------------------------------------------------------- |
| §3.2    | Added the central API client rule.                                                          |
| §20     | New. Code quality invariants: file size, test location and coverage floor, banned patterns. |

### v4 → v5

| Section   | Change                                                                   |
| --------- | ------------------------------------------------------------------------ |
| §2        | Added multi-entry consistency and stdout corruption to Tier 1.           |
| §3.2      | New. Three-tier server architecture.                                     |
| §4.2–§4.4 | New. Backend module structure, barrel conventions, filenames and layout. |
| §5.1      | Expanded logging: `console-override.ts`, `createModuleLogger`.           |
| §5.3      | Added the status indicator config pattern.                               |
| §5.4      | New. Key-value store conventions.                                        |
| §7.1      | New. Derived display state.                                              |
| §8.3      | Added the status colour vocabulary and stat card standards.              |
| §9.3      | New. API response type synchronisation.                                  |
| §12.3     | New. Client lifecycle management.                                        |
| §13       | Added the lazy router, batch reads and Deno import conventions.          |
| §14       | New. Admin operations: dry-run first, maintenance endpoint ordering.     |
| §16       | New. Known workarounds register.                                         |
| §19       | New. Central key registries.                                             |
