# FNA and INA wizards

**What this is.** How the six adviser analysis wizards (Risk Planning, Medical
Aid, Retirement Planning, Tax Planning, Investment Needs Analysis, Estate
Planning) are built, and the rules that keep them looking, behaving and reading
the client the same way. Read it before changing any of them or adding a
seventh.

The Investment Needs Analysis is shown to advisers and clients as **Goals**
(a goals analysis of the client's discretionary needs). Its registry entry
carries `labels` so the list, button and wording read "Goals" / "goals
analysis" instead of "FNA"; the module, routes and stored keys keep the INA
name. It is the only goals store: the old standalone Goal Planner was removed.

## One shell, one flow

Every wizard runs the same four steps, defined once in
`src/components/admin/modules/fna/wizard/fnaWizardFlow.ts`:

| Step | Title            | What happens                                        |
| ---- | ---------------- | --------------------------------------------------- |
| 1    | Client details   | Client data, prefilled from the client keys         |
| 2    | Calculation      | Formula-driven results; nothing editable            |
| 3    | Adjustments      | Optional overrides, each with a recorded reason     |
| 4    | Review & publish | Review, adviser notes, publish to the client record |

The titles were "Information Gathering", "System Auto-Calculation", "Adviser
Manual Adjustment" and "Finalise & Publish" until 2026-12; advisers read the
middle two as two jobs they had to do. The split they record is unchanged: the
system's figure, then the adviser's override with its reason. Step 1's button
is "Run calculation", because that is what it does.

A wizard may give each step its own one-line description
(`buildFNAWizardSteps`), but not its own titles, order or navigation labels.
The description is what the step is for, in plain words ("Optional: change a
cover amount, with a reason"), and the stepper shows it under the current
step in place of "In progress".

The pieces every wizard uses, all exported from the `fna` module barrel:

- `FNAWizardShell` — a full page (not a dialog): "‹ &lt;category&gt;" back link,
  the analysis name as the H1 with "&lt;client&gt; · Draft" under it, the stepper,
  the step body in one white panel, and the publishing overlay. The stepper is
  one compact row (number, title, state, joined by a hairline); on a phone it
  becomes "Step n of 4 · &lt;title&gt;" over a four-part progress bar. Nothing is
  stored before Step 4 publishes, so the shell asks before a wizard that is under
  way is left: by the back link, another tab, client or module, the browser's
  Back or closing the window (`useUnfinishedWork`).
- `FNAStepNavigation` — the footer each step ends with: "Back" on the left
  ("Step 1 of 4" on Step 1), the step's primary action on the right. It is
  sticky to the bottom of the window on a solid white background, and on a phone its buttons stack full
  width. The client intake portal reuses the Step 1 forms and is the only
  caller that relabels the primary action.
- `FNASectionTrigger`, `FNAStep1Problems` — the tabs of a Step 1 split into
  sections, and the one notice naming what stops "Run calculation" in each.
- `FNAFormPanel`, `FNAFormSection`, `FNAFieldHint` — the Step 1 form layout:
  one card, sections divided by hairlines, each section's title down the left
  and its fields to the right (stacked on a phone). A derived value (an annual
  figure, years to retirement) is a hint under the field it comes from, never
  a read-only box beside it. Risk Planning uses them; the other Step 1 forms
  still use cards and can move over one at a time.
- `PrefillBanner` (form-prefill module) — the one notice at the top of every
  Step 1: how many client values were found, "Review n matches", "Load from
  policies", "Re-apply". When nothing matched, only "Load from policies" is
  offered; the other two would have nothing to show or apply. Step 1 forms do not add their own "use Review matches"
  or "Next step" notices; the footer already names the next step.
- `useFNAPublish` — the Step 4 sequence: publishing flag, success and failure
  messages, `onFNAComplete(fnaId)`, close.
- `FNAAssumptionOverrides` — the Step 3 table for analyses whose adjustment is
  an assumption override (Investment INA, Estate). Any change needs a reason
  of at least ten characters.
- `resolveInitialFNAStep` — where a wizard opens. Step 1, unless an accepted
  client intake is supplied, in which case Step 2 with the calculation already
  run.

Amounts on every step use the shared numeric inputs: `CurrencyInputField` for
rands (the comma every three digits and the "." for cents appear as they are
typed, never a stray leading 0) and `NumberInputField` for ages, counts, years
and percentages. Rands display as `R1,234,567` through `formatCurrencyWhole`.
See GUIDELINES §8.3.

Every wizard takes the same props, `FNAWizardProps`, so the FNA registry
(`profile-sections/fna-config.ts`) and the intake hand-off
(`client-management/components/IntakeWizardHandoff.tsx`) treat all six
identically. The registry mounts a wizard only while it is open, so each
session starts on Step 1 with fresh state.

## Publishing lands on the FNA list

Publishing ends with `onFNAComplete(fnaId)`. Wherever the wizard was opened,
the adviser lands on the client's Policy Details → that analysis's category →
FNA list, with the new FNA highlighted:

- From a policy category tab, `PolicyCategoryTab` switches to its FNAs view.
- From an accepted client intake, `ClientManagementModule` opens the client
  drawer with `fnaFocus` (`FNA_POLICY_CATEGORY` maps the analysis to its
  category).

## After publish: list, view, publish, unpublish, delete

Everything done to an FNA after the wizard goes through the registry —
`FNAConfig.listForClient`, `getById`, `publishFNA`, `unpublishFNA` and
`deleteFNA` — which call each module's own API. Nothing builds an FNA URL by
hand: a hand-written URL map sent the Investment and Estate list and "View" to
routes that do not exist, so their published FNAs answered 404. Every call but
the list also takes the client id, because an FNA created from a client intake
has an id that does not name its client; the server authorizes that client and
builds the key from it. Every category with an FNA, Estate Planning included,
has two views, one at a time: "Policies" and "FNAs" ("Goals" for Investments).
The switch is in the category header and the open view is in the address as
`?pview=`; opening another category drops it, so a category always opens on
its policies. The header's one primary action follows the view: "Add policy",
or "Run new FNA". The FNA list is `FNAManagementView`; it is not under the
policies (owner, 2026-12-12) and there is no separate FNA page or "All FNAs"
button. The Portfolio overview shows each category's FNA as a status ("FNA
published 05 Dec 2026", "No FNA yet") that opens the category on its FNAs.

A risk policy can carry a purpose: personal cover, or business cover such as
key person, buy and sell or contingent liability (owner, 2026-12-12). It is an
ordinary dropdown field in the Risk planning structure, found by its key
`risk_policy_purpose` or by the name "Purpose" (`src/shared/policyPurpose.ts`),
so its name and options are edited in Product Management; no purpose, or
"Personal", is personal cover and any other option is business cover. When a
client has business cover, `renderPolicyTables` shows it in a slate "Business
cover" band under a "Personal cover" band, each with its own summary and
totals, and never a total across the two; a client with none keeps one group
and sees no purpose at all. A business policy's schedule shows its purpose in
the heading strip and calls its beneficiaries "Proceeds paid to" (empty: "No one
captured to receive the proceeds"). The client's own cover leaves business cover
out (owner, 2026-12-15): the stored risk totals (`risk_life_cover_total`, severe
illness, disability and both income protection totals, `integrations-derive.ts`),
and so the existing cover a Risk FNA starts from, and the client overview's
cover figures (`clientOverview/policyFields.ts` `ownCover`) count personal and
unmarked policies only. Premiums still count every risk policy, because the
client pays them. Stored totals change on the client's next policy save or
totals refresh.

Beneficiaries are rows, not a paragraph (owner, 2026-12-13). A field of type
`beneficiary_table` ("Beneficiaries" in the Product Management type picker)
stores `[{ name, relationship, share }]` on the policy, with the share in
percent; `src/shared/beneficiaries.ts` reads and writes it for the admin, the
client portal and the Edge Function. The form edits the rows and adds up the
shares; the schedule shows them as a table and says when the shares do not add
up to 100%. The heading follows how the benefit is paid
(`profile-sections/beneficiaryHeading.ts`): "Nominated beneficiaries", with a
section 37C note, for a retirement fund other than a living annuity;
"Beneficiaries", paid directly, for a living annuity, an endowment and risk
cover; "Proceeds paid to" for business cover. A spreadsheet or portal value
may be the rows, their JSON, or text written "Name, relationship, 60%" with one
beneficiary per line or semicolon. The export writes that text when it reads
back as the same rows, and JSON when it would not (a name with a comma, a row
without a share). Text that
does not read that way (an older free-text entry) is kept and shown as written,
never guessed into rows.

Every type has a server route behind each call. Investment INA, Estate and Tax
store a session under its client (`<prefix>:client:<clientId>:<id>`) and share
`fna-client-scoped-sessions.ts`; Medical finds a wizard FNA or an intake one
(`findMedicalFna`); Risk and Retirement keep each FNA at `<prefix>:<id>` with
the client's `:list` and `:latest` alongside, and every lifecycle change keeps
those two true. "Delete" on a Risk FNA archives it (kept on record, off the
list); on the others it removes the record.

"View" on an FNA with no calculated results — a draft made from a client
intake — says it is not calculated yet instead of rendering a results view.

### What the client may open

An analysis is the practice's record until it is published. Every route of the
six analyses, the will drafts and their documents asks for the practice, an
administrator or the client's own adviser (`assertStaffClientAccess` in
`client-access.ts`), except six reads of the published analysis.
`practice-records-staff-only.contract.test.ts` sends a client's own session to
every route as registered.

What those six reads and the portal's overview send a client is decided in
`needs-analysis-client-view.ts` and nowhere else: a published analysis without
the reasons for changed figures, who changed them and the points still to check;
of a draft, its dates only. The portal shows the adviser's notes of an estate or
tax analysis word for word, and the wizard's box says so. The notes and reasons
of an investment analysis stay with the practice. The saved result shows them on
the "Adviser Adjustments" card, which is left off the printed page.

### Client intakes

Accepting a client intake makes a draft FNA from the client's answers
(`linkedFnaId`), on the client's FNA list like any other FNA, and opens the
wizard on it. Publishing creates the published FNA and then removes that draft
(`removeIntakeDraft`), so the list shows one FNA, not a leftover draft beside
it. If the wizard closes without publishing, an adviser can open the client's
category, choose **View** on the draft and select **Resume draft**. This opens
Step 1 with the original client answers. Unsaved adviser edits and reviewed
prefill selections are not stored in that draft. Both routes use
`AcceptedIntakeWizard`, which waits for cleanup before returning to the list.
If cleanup fails, a warning directs the adviser to the published FNA because
the original draft may still be visible.

`resumeIntakeDraft` checks that the uncalculated draft belongs to this client,
matches the selected record and carries the intake factory's source and session
markers. Risk reads `inputData`, the other five read `inputs`. A previously
published analysis returned to draft is not a new intake.

### Tests

- `src/components/admin/profile-sections/__tests__/fna-config.routes.test.ts`
  pins the path of every registry call for every type.
- `src/supabase/functions/server/__tests__/fna-view-by-id.contract.test.ts` and
  `fna-session-lifecycle.contract.test.ts` pin that the server opens,
  publishes, unpublishes and deletes each kind of id, and refuses another
  client's adviser; `retirement-fna-routes.contract.test.ts` covers the
  Retirement lifecycle and its `:list` / `:latest` bookkeeping.
- `IntakeWizardHandoff.test.tsx` pins that publishing from an intake removes
  its draft before landing.

## One way to read the client

**Client keys** — single named values such as age, gross income, marital
status, total life cover or medical aid premium — reach a Step 1 form only
through the shared review prefill, `useFormPrefill` in the `form-prefill`
module. It asks the server resolver (`form-prefill-resolver.ts`) for matches
against `src/shared/form-prefill/form-field-registry.ts`, and the adviser
reviews them before anything is applied. "Load from policies" recalculates the
client's keys from their saved policies and opens the same review. No wizard
reads the client keys, the profile or the policies for these values itself.

A new analysis asks for the matches as it opens (`autoStart`). It hands over what an
unanswered form holds (`startingValues`: R0, "No", "Single"), and a field that has held
nothing else counts as open, so the client's record fills it instead of standing under
"The form already has a different value". A draft and an accepted intake leave
`startingValues` out: there the same value can be an answer. A form that redraws only the
field being typed in passes `currentValues` as a function, because its own copy is older
than what stands on the screen.

The keys the analyses share are declared once, in `FNA_CLIENT_KEYS`: one
canonical key, one label. A form maps its own field name onto a shared key with
`clientKey()`. Where a form's field is an enum (marital status for Tax and
Estate, hospital cover for Medical), the resolver shapes the one value into
that form's vocabulary; the form does not get a canonical key of its own.

**Client records** — lists, which the prefill cannot carry — come from the
analysis's auto-populate endpoint, and only the list fields are taken from it:
discretionary investments for the INA; assets, liabilities, life policies and
dependants for Estate.

**An accepted client intake** is normalised before a wizard uses it: Estate
turns the intake's `{ description, value }` asset and liability rows into the
shapes its calculation reads and maps the intake's marital status options onto
its own (`normalizeEstateIntake`). Where the client already has records for a
list, the records replace the client's rough rows for that list, so nothing is
counted twice; a list with no records keeps the client's rows.

Two tests hold this in place:

- `src/shared/form-prefill/__tests__/fna-client-keys.test.ts` — a canonical key
  has the same label wherever it is used, and any key used by two analyses is
  declared in `FNA_CLIENT_KEYS`.
- `src/components/admin/modules/fna/__tests__/fnaClientKeyFields.test.ts` —
  every mapped field exists on that analysis's Step 1. A mapping for a missing
  field shows the adviser a match and then silently drops it.

## Adding or changing a wizard

- Render inside `FNAWizardShell`; end every step with `FNAStepNavigation`;
  publish through `useFNAPublish`.
- Take `FNAWizardProps` and nothing else from callers.
- Add client values to the registry, not to the wizard. Reuse a shared key if
  the fact is shared; add it to `FNA_CLIENT_KEYS` the moment a second analysis
  needs it.
- Name the signed-in adviser wherever the analysis records who did something
  ("Calculated by", "Overridden by"). It is stored with the FNA and printed on
  the published copy and its PDF. Risk Planning recorded the literal text
  "Current User" until 2026-12; FNAs published before then still show it.
- When a Step 1 split into sections refuses "Run calculation", open the
  first section with a problem, mark its tab (`FNASectionTrigger`) and name
  the section and the problem in words in `FNAStep1Problems`, whose button
  opens the section. Derive the notice from the inputs once a run has been
  refused, so it clears as soon as the problem is fixed, and raise no toast
  as well. Every wizard's Step 1 does this: Risk, Medical Aid, Estate,
  Investment, Retirement and Tax.

## Calculation engines

Where a server route stores or recalculates results, the wizard and the Edge
Function share one pure engine in `src/shared/fna-calculations/`:

- `riskPlanning.ts` — capital needs analysis (present value of the household
  income need, education and immediate capital, less liquid assets and existing
  cover); disability as the present value of lost income to retirement, less
  existing permanent income protection. `PUT /risk-planning-fna/update` used to
  recalculate with its own divergent copy.
- `retirement.ts` — the wizard's Step 2 and the server's `/calculate` (whose
  result is stored) run the same code, so they cannot drift.
- `investment.ts` — the Investment INA, calculated on the server.

Tax, Medical and Estate are calculated only in the wizard, in their own module.

A change to `src/shared/fna-calculations/**` alone redeploys the Edge Function
(it is in the deploy workflow's paths). Every result field added since these
engines changed is optional, and every view renders analyses published before
it — keep it that way: published FNAs are records of advice and are never
recalculated.
