# Browser tests

## Isolated desktop and mobile tests

Run from the repository root with the Node version in `.nvmrc` and dependencies
installed. Leave `PLAYWRIGHT_BASE_URL` unset.

```bash
npx playwright install --with-deps chromium
npm run test:e2e:isolated -- --workers=2 --repeat-each=2
```

[The isolated configuration](../playwright.isolated.config.ts) runs only
`isolated/*.pw.ts`. It builds the application in a temporary directory,
supplies a synthetic project and discards the build afterwards. It needs
neither a running server nor credentials. A non-local base URL stops the run.
The advisory workflow runs the suite twice on relevant pull requests.
The required E2E Smoke workflow runs the public render check and the
isolation, session, quote and signing tests on every pull request.

Import `test` and `expect` from [the fixture](isolated/fixture.ts). It installs
an in-memory router on the browser context before opening a page. Use
`isolate` on each extra context before opening any pages. Requests for assets
read only the generated files. The SDK and project URLs are virtual addresses.
The [local service](isolated/service.ts) checks the calling origin and records
mail, document invitations, provider jobs and AI requests by category. No
request is forwarded. Service workers and WebSockets are blocked.

Use the two synthetic clients, adviser and administrator supplied by the
fixture. Keep all calls inside the routed browser context. Playwright's Node
request client and server-side fetches do not use the browser router. Unknown
writes fail the test. These checks cover browser behaviour and isolation.
Server access rules need their own tests against the actual handlers.

[Session exercises](isolated/sessions.pw.ts) use the login form, the
verification dialog and the application's own session installation code.
The local identity provider generates disposable inputs for each test. It
records the sequence of events using labels only. The tests assert that an
incorrect code never releases the profile, a client cannot open the staff
area, signing out survives navigation and a refused refresh returns to login.
They also retry a failed proof of residence upload and check that saving the
profile sends only the confirmed file details.

The [profile access tests](../src/supabase/functions/server/__tests__/client-profile-isolation.test.ts)
exercise the actual server router and access policy with local identity and
storage fixtures. Run them with the browser suite when changing access rules.

```bash
npx vitest run src/supabase/functions/server/__tests__/client-profile-isolation.test.ts
```

[PDF placement](isolated/placement.pw.ts) runs the real field studio and PDF
worker in a second HTML entry built only for this suite. It generates the
form locally with a rotated second page. The fixture replaces the enclosing
wizard's save callback with session storage, including a failed save. The
test passes the resulting coordinates to the server's drawing conversion.
It never sends an envelope. Preparation uses a wide workspace on both
device profiles. The read-only retry case uses the actual phone viewport.

[Agent Hub](isolated/agent-hub.pw.ts) signs in as a super admin, switches an
agent's tasks off and checks that the agent list and the form fit on a small
phone.

[Signing zoom](isolated/signing-zoom.pw.ts) opens the signer's page with a
local session and a generated PDF that has a coloured block under each field.
At each zoom it reads the drawing's pixel under the middle of each field, as
the screen shows it, and checks that each page's drawing fills its page box,
that a page wider than the screen scrolls sideways, and that zooming keeps
the spot in the middle of the view. It never submits.

[Quote submission](isolated/quote.pw.ts) follows the tax planning wizard from
the service picker through the review step. It checks input validation,
the link between the contact and the full request, and draft retention
when the first full submission fails.

[Document signing](isolated/signer.pw.ts) uses a generated PDF and a disposable
invitation. It checks that signing requires consent, the final request carries
the adopted signature even if profile storage fails, and expired invitations
keep the document closed. A photo of a signature is stored the right way up,
measured with the library that prints the signed document. A tab that is loaded
again opens the document again, and says so once it is signed.

[Signing steps](isolated/signing-steps.pw.ts) follows "Start" and "Next field"
through the required fields in reading order: text opens in place, a date or a
tick is asked for, and the signature and the initials get a fresh pad each. A
field left empty comes round again. On a phone each field is asked in a sheet.

[Long lists](isolated/long-lists.pw.ts) opens the template picker and a batch
from a CSV file on a small screen, and checks that every row can be reached
and the batch can be sent.

[PDF export](isolated/export.pw.ts) prints a long document of the app the way
"Export PDF" does and counts the pages of the result, because a document that is
printed from a layer over the screen loses everything after its first page.

## Tests using a running app

The separate `*.spec.ts` tests use [the standard configuration](../playwright.config.ts).
The public smoke test needs only a running build. The optional signing flows
call real endpoints and can consume signing tokens or send invitations. Use
a dedicated test project and disposable accounts for those flows.

### Running the optional signing tests

```bash
# 1. start the app
npm run dev

# 2. install browsers (first time only)
npx playwright install --with-deps chromium

# 3. set up env so tests can sign in / fetch a signing token
cp -n e2e/.env.example e2e/.env.local   # configure the test project and disposable users

# 4. run all e2e specs (desktop + mobile viewports)
npm run test:e2e

# helpful flags
npm run test:e2e -- --headed                  # see the browser
npm run test:e2e -- --project=desktop-chromium
npm run test:e2e -- e2e/decline.spec.ts
```

### Signing environment

| Variable                   | Purpose                                                                                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLAYWRIGHT_BASE_URL`      | Base URL for the running app (default `http://localhost:3000`)                                                                                                                                       |
| `E2E_ADMIN_EMAIL`          | Admin user used by the _sender_ spec to log in                                                                                                                                                       |
| `E2E_ADMIN_PASSWORD`       | Admin password                                                                                                                                                                                       |
| `E2E_SIGNER_TOKEN`         | A pre-generated, single-use signer token used by the _signer_ and _decline_ specs. Generated by sending a draft envelope from a seed account; copy the token from the magic-link in the activity log |
| `E2E_SIGNER_DECLINE_TOKEN` | Same as above but a separate envelope so the decline test can run independently                                                                                                                      |

Signing tests skip when their required environment variables are missing.
The isolated suite runs without these values.
