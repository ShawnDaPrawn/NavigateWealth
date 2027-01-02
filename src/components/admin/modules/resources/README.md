# Resources Module

## Purpose

The Resources screen (`ResourcesModule`) holds the tools staff use: document
tools, the vCard builder, calculators, the key manager and the corporate identity.

This folder also owns the code for two workspaces that are **shown in the
Compliance module**, where staff now find them (moved 2026-11):

- **Forms** (`components/FormsWorkspace.tsx`): the forms page, listing every
  form and letter (`components/library/`); a form's own page, to fill it with
  a client's details and download it (`?form=<id>`, or several ids joined by
  commas to download them as one PDF); and the block-based builder
  (`builder/`), a page of its own at `?build=form`, `?build=letter` or
  `?build=<form id>`. Mounted by `compliance/FormsTab.tsx`. The legal
  documents' old `Legal` sources are not listed: they belong to Legal.
  The list also holds the PDFs uploaded as a provider made them
  (`hooks/useUploadedForms.ts`, the `/form-templates` routes): each opens on
  its own page (`library/UploadedFormView.tsx`), which draws the PDF with
  pdf.js (`shared/pdf/PdfPreview.tsx`) and fills it from a client's record on
  the server. Its "Link the boxes" opens `?link=<id>`
  (`library/LinkBoxesView.tsx`), where each box is linked to a detail of the
  client record; Tools › Form Mapping Studio links the same boxes. Ticked with built
  forms, an uploaded PDF downloads in the same PDF after them: its pages are
  drawn as A4 page pictures (`library/UploadedSheets.tsx`, filled for the
  same client through `library/uploadedPdf.ts`), and `library/FormPages.tsx`
  says the download is ready only once every page is drawn.
  Forms ticked together can be kept as a pack ("Save as a pack",
  `library/SavePackDialog.tsx`): the packs list above the forms
  (`library/PacksList.tsx`, `hooks/useFormPacks.ts`, the `/form-packs`
  routes and `public.form_packs`), and a pack's page (`?pack=<id>`) opens its
  forms on the forms' page (`library/FormView.tsx`) under the pack's name.
  "Edit pack" (`library/EditPackDialog.tsx`) renames a pack and ticks its
  forms, in print order (`inPrintOrder` in `library/formLibrary.ts`); it
  opens only once both lists of forms have loaded. The practice keeps at
  most 200 packs, as many as one read lists.
  The firm's letterhead, blank, has a page too (`?letterhead=everyday` or
  `?letterhead=legal`, `library/LetterheadView.tsx`): page one and the
  pages after it as they print (`templates/BlankLetterhead.tsx`), and as a
  Word file (`templates/letterheadDocx.ts`), both worded from
  `templates/letterheadParticulars.ts`. The legal version is the composed
  letter's own letterhead and footer (`LetterheadBlock`, `LetterFooter`).
  Letters are composed from that page (`?build=letter`).
- **Legal documents** (`legal-documents/LegalDocumentsManager.tsx`): each
  document's draft, live version and history. Mounted by
  `compliance/LegalTab.tsx`. `?legalDoc=<slug>` opens one, `?legalView=` picks
  Draft, Live or History.

Both are exported from `index.ts` as lazy components, so importing the barrel
for something light never pulls the builder or the legal editor into that
chunk. Render them inside a `<Suspense>`.

Old links into Resources (`?resourcesTab=legal-docs`, `?legalDoc=`,
`?legalView=`, `?build=`, `?resourcesTab=forms`) are sent on to
`/admin?module=compliance&tab=legal` or `&tab=forms` with their page
parameters kept: see `movedLinks.ts`.

Permissions for forms are still the `resources` capabilities (create, edit,
delete): the server checks those on the forms endpoints.

## vCard builder

Resources → Tools → vCard builder (`/admin?module=resources&tool=vcard`) runs
in the browser. Staff and business edits are separate and last until the tool
closes. Only the signed-in person's name and a work address at the firm's
domain can prefill a staff card. Office details come from `COMPANY`.

The QR and downloaded image encode the same UTF-8 vCard 3.0 as the contact
file. No public profile, directory lookup or remote QR service is involved.
Saved copies do not update. Generate a fresh copy after a change. If a code
would be too dense, the file and text remain available without dropping fields.

## Calculators

`calculators/CalculatorsManager.tsx` shows the catalogue; one calculator opens
as a page of its own (`?calculator=<id>`).

- A calculator is a pure `CalculatorDefinition` in `src/shared/calculators/`
  (the contract is `types.ts`): what it is for, its fields, and a `compute`
  that returns a headline sentence, figures, tables and notes as raw numbers.
  `framework/CalculatorWorkspace.tsx` renders any definition, so a new
  calculator needs no screen of its own: add the definition, list it in
  `catalogue.ts`, and test its maths.
- A field can sit under a `group` heading, show only while the other inputs
  call for it (`visible`), and be a `select` or a `toggle`. The report follows
  the screen: a field the screen hides is not printed.
- Every percentage a definition compounds or divides by is given a range in
  `problem` (`percentProblem`, `inflationProblem`, `escalationProblem`,
  `netReturnProblem` in `maths.ts`). The catalogue test feeds each percentage
  field −100%, −150% and 1000% and fails a calculator that answers anyway.
- The card and its "About" dialog come from the definition's `summary`,
  `answers`, `needs` and `gives`, so what a calculator does is readable before
  it is opened.
- Every calculator shares three things, all in `framework/`: who it is for
  (`CalculatorSubject`: an existing client, or a person who is not on the
  system), a client's saved scenarios (`CalculatorScenarios`, stored per
  calculator through `/resources/calculators/:calculatorId/scenarios`; saving
  under a name already in use replaces that scenario, after asking: the new
  one is saved and then every scenario of that name is removed, because the
  server has no update), and the printed report
  (`src/shared/calculators/report.ts`, which the public calculators print
  too: one Navigator-look layout built from the same result the screen shows,
  printed through the browser so text stays real).
- A client's saved scenarios open side by side from the saved scenarios card
  once there are two (`framework/compare.ts`, `ScenarioComparison.tsx`): the
  inputs that differ, then every figure. Rows are matched by label, so a
  figure whose label changes with the inputs gets a row for each wording;
  keep labels fixed and put what varies in `meta`.
- A definition can name the calculators that follow from its answer
  (`handOffs`: where to, the button's wording, and `carry`, which turns the
  inputs and the result into the next calculator's inputs, or `null` when
  there is nothing to carry). The workspace lists them under "Take this
  further". `CalculatorsManager` keeps the carry and the way back: the next
  calculator opens for the same client with a notice naming what was brought,
  and Back returns to the first with its inputs as they were. Carried fields
  count as typed, so a client's profile does not overwrite them. The catalogue
  test fails a hand-off to a calculator that does not exist or to inputs it
  rejects.
- `PLANNED_CALCULATORS` is the build list. Staff do not see it; super admins
  see it marked "Soon" (GUIDELINES §8.5 rule 8). It is empty: everything
  planned in `docs/ROADMAP.md` §9c is built. The next calculator goes on it
  first.
- A definition with `prefill` starts from the client's profile when a client
  is chosen (`framework/usePrefill.ts`): only the fields the profile has, once
  per client, with a notice naming what was filled. The figures come from the
  FNA auto-populate of the same name, so a calculator and its FNA read a
  client the same way.
- Tax-year figures (brackets, rebates, exemptions, limits, the lump sum,
  transfer duty and travel tables, the exchange control allowances) come from
  `src/shared/tax/taxYear.ts`. Beside it, one file applies each table:
  `incomeTax.ts`, `lumpSumTax.ts`, `transferDuty.ts`. The Tax Planning and
  Estate Planning FNAs read the same table, so a calculator and an FNA cannot
  disagree, and a Budget is applied in one place. No calculator carries a tax
  figure of its own.
- Where an FNA already has the sum, the calculator calls it instead of
  repeating it: the risk needs calculators run
  `src/shared/fna-calculations/riskPlanning.ts`, and the retirement planner
  the Retirement FNA's engine.
- The medical aid late-joiner penalty bands are regulation 13 of the Medical
  Schemes Act regulations, not a tax-year figure, and live with their
  calculator (`utilities/lateJoinerPenalty.ts`).
- Definitions are filed by planning area: `src/shared/calculators/<area>/`.

## Printed forms

A built form prints like a standard South African compliance form: packed, so
a KYC form fits one A4 page, and boxed, so a question and its answer are never
in the same cell.

- **Masthead** (`FormLetterhead` in `templates/FormPdfLayout.tsx`): the True
  North logo at full size (`BRAND_LOGO` in `src/shared/brand/brandLogo.ts`),
  the firm's legal name, FSP and registration numbers from
  `src/config/companyFacts.ts`, and a navy title band with the issue date.
  Later pages carry a small running head; every page carries the regulatory
  footer (`FORM_FOOTER_TEXT`) and its page number.
- **The grid** (`templates/formSheet.ts`, `components/formSheetParts.tsx`): a
  section opens with a navy bar; each question sits in a shaded label cell and
  its answer in the white cell beside it, one to four pairs to a row. A
  question marked "Long answer" (`lines` on the field,
  `src/shared/forms/longAnswer.ts`) has its label across the grid and a box
  under it as tall as its lines, and is typed in a text box on screen. A list
  (repeater) with nothing in it prints its `blankRows` empty rows, 3 unless it
  says. Blocks drawn as grids (`GRID_BLOCK_TYPES`) that follow one another join into one
  table. Every rule hangs off `.nw-form-page`, so nothing reaches another
  document, and `BASE_PDF_CSS` is not changed.
- **One drawing everywhere**: the preview, the print window, the PDF export and
  the builder canvas all draw a block with `renderBlock`. On the canvas
  (`{ design: true }`) an answer that will be pre-filled shows the key it
  comes from as a violet chip; the printed form never does.
- **Answers**: every kind of question prints the answer given, read under the
  key the fill renderers save it by (`src/shared/forms/answerKeys.ts`): a
  details grid's answer in its cell, the option chosen ticked, Yes or No
  ticked with the details in place of the lines to write on, each box of a
  tick grid that was ticked, and a name typed to sign in the signature cell.
  `DynamicFormRenderer` with `answers` prints a completed copy: the answers
  over the pre-filled details, and a question its show when rule hides left
  out, inside a conditional section too. Without `answers` every question
  prints, but a conditional section still prints only when the pre-filled
  details meet its condition; `blank` prints it whatever the condition, the
  form to fill in by hand. A form's page (`library/FormPages.tsx`) uses
  `blank` until an answer is typed there.

### Details a text names

"Insert Variable" puts a detail into a text as `{{profile_first_name}}`. The builder's
page shows that name. Everything a reader sees has it filled in first, in one place,
`withDetails` in `src/shared/forms/blockDetails.ts`: the printed form (`renderBlock`),
a letter and its Word file (`templates/letterDocxBlocks.ts`), and both pages where a form
is filled in online. A detail that is not known prints as a line to write on.

- The picker (`builder/components/KeySelector.tsx`) offers what a client's record can
  fill, `ON_THE_RECORD` in `components/library/clientRecord.ts`. A detail added there is
  offered; one that the record cannot give is not. `OTHER_NAMES` reads the names that
  stood in the list before.
- A letter that names no recipient goes to the client it is made for
  (`templates/letterFor.ts`).
- A client opens a sent form through a public link, so nothing of the client's record is
  put into that page. A detail there is what the reader typed into the same form.
- `src/shared/forms/onlineBlocks.ts` lists the blocks that the online pages draw. The
  window that makes the link names what only prints.

### Pages and margins

Margins and break rules live in `templates/formDocument.ts`. Pages break at the
form's "page break" blocks and, automatically, wherever the next block would
run into the footer. `BlockMeasurer` lays the blocks out once off screen to
learn their heights; `paginateBlocks` (pure, unit tested) then moves a block
that does not fit to the next page whole and keeps a section heading with the
block after it. The builder canvas does not draw the automatic breaks: the
preview does. Letters (`templates/LetterheadPdfLayout`) carry the same logo
but keep their own look and still break only at "page break" blocks. A
letter's body is drawn by the same block renderers, so `LETTER_CSS` carries
the sheet's block styles too (`LETTER_SHEET_CSS`), with text and headings in
the letter's own type. On the builder's page a conditional section always
shows its contents, under a line that says when it is shown.

## Architecture

- **Data fetching**: `useResources` uses React Query for the resource list. The full list is always fetched (no server-side filtering); category, search, and client-type filters are applied client-side via `useMemo` for responsive filtering without extra API calls.
- **Mutations**: Create, update, delete, and duplicate operations use `useMutation` with automatic cache invalidation.
- **Filter state**: Filter/sort state is local UI state (`useState`) per Guidelines 11.1, not stored in the query cache.
- **Form builder**: The `builder/` subdirectory contains the block-based editor types (`FormBlock`, `BlockData`, etc.) and rendering components.
- **Letter rendering**: `LetterRenderer` and `LetterheadPdfLayout` handle letterhead-style PDF generation with company branding.

## Query Keys

Centralised in `hooks/queryKeys.ts`.

## Key Constraints

- `FormDefinition.component` is a React component reference (not a string), assigned at transformation time based on the resource category.
- Block data types use `unknown` (not `any`) for the index signature to maintain type safety.

## Resource form builder

`builder/registry.ts` registers block definitions. Import the registry at the
builder boundary and use `block-store.ts` inside blocks to look up a child
without re-entering registration.

A block's `editor` is a React component. Mount it with JSX. The properties panel
uses the selected block id as its key. Each nested child has a keyed parent.
That keeps editors open as their values change and isolates transient state
when switching between sections of the same type. Keep saved field values in
the block data passed through `onChange`.

Run `npm test -- PropertiesPanel.test` to check editing a child, changing the
selection and returning to a section with a reused child id.

### Layout

`FormBuilder.tsx` holds the form's state and lays out four parts from
`builder/shell/`. The builder only builds (owner's request, 2026-12-19): a new
form starts on an empty page, with no templates, and filling a form in,
printing it and sending it are on the form's own page (`library/FormView.tsx`).

- **Top bar** (`BuilderTopBar`): on a desktop, back and the form's name on the
  left, undo and redo in the middle, and the save status, how many form
  checks are open, the shortcuts list and Save on the right; below 1024px,
  back, the name and Save, then the status, the checks, undo and redo. Back
  saves what is not saved first (autosave waits five seconds, and leaving
  cancelled it), then opens the form's page, a new form's too; a new form
  left as it opened is not saved, and a failed save keeps the builder open.
  Category is set in the inspector's "This form" panel.
- **Rail** (`BuilderRail`): Add lists every block by purpose (Questions, Client
  record, Layout, Text, Tables, Signing, Compliance, Office), with a search.
  A block added from the list goes below the selected block, and the list
  says which; "Add at the end" clears the selection. Outline lists the form's
  blocks in order, marking rules and checks; clicking one selects it and
  scrolls the page to it. The builder's names and one-line descriptions for
  blocks are in `shell/blockCatalogue.ts`, not in the registry.
- **Page** (`FormCanvas`): the printed form, drawn smaller where an A4 page is
  wider than its column (`hooks/usePageFit.ts`). The selected block has move,
  duplicate and delete in the right margin; a block's drag handle shows in the
  left margin on hover. Only the selected block has the buttons because they
  are taller than a short block and would overlap the next block's. A touch
  screen uses the inspector instead.
- **Inspector** (`PropertiesPanel`): the selected block's Content and Show when
  tabs, and Letter for letters. With nothing selected, "This form" shows the
  form checks, the category and counts.

The builder's Fill and Print views moved to the form's page as "Type
answers" (`library/TypedAnswers.tsx`): the form as a client fills it in, over
the client's details when one is chosen, and the pages below print the
answers, leaving out the questions they skip. `library/givenAnswers.ts`
decides which answers say something. Nothing typed there is saved.

Below 1024px wide one part shows at a time, chosen from a bar at the bottom
(Page, Add, Outline, Settings). Block operations are in
`hooks/useBlockOperations.ts` and keyboard shortcuts in
`hooks/useBuilderShortcuts.ts`; `shell/ShortcutsDialog.tsx` lists them.

The canvas puts `BASE_PDF_CSS` on the page, and its unlayered utilities
(`.w-full`, `.flex-1`, `.p-4`, `.gap-1` and others) beat a Tailwind responsive
class on the same property anywhere on the screen. The builder's panels size
with `basis-*` and `grow` for that reason.

### Form checks

`shell/formChecks.ts` lists what to look at before a form goes out. A check
opens the block it is about; the form still saves with checks open.

- A details-grid field, single choice or yes-or-no question with no label.
- A section heading with nothing under it before the next one, or a
  conditional section with no blocks.
- Two questions that save to the same answer key, so they always hold the
  same answer: a copied details grid keeps its keys. A key from the client
  record (`@/shared/product-keys`, the set is `RECORD_KEYS` in `gridFields.ts`)
  is left out, because showing the client's name twice is one answer on
  purpose. Keys are compared as the fill renderers write them
  (`src/shared/forms/answerKeys.ts`), including the ones made from a block's
  id (`radio_<block>`, `field_<block>_<n>`, `chk_<block>_<row>_<col>`). Copying a block gives it and every block inside
  it new ids (`copyBlock` in `formBuilderModel.ts`); before that, a copied
  conditional section kept its children's ids and saved over the original's
  answers. Deleting such a copy and copying the section again fixes it.
- A show when rule that asks about a question no longer on the form.

### Details grid answers

A details-grid field saves its answer under its key. A field with no key
falls back to `field_<block>_<position>`, so moving or removing a field
would hand its answer to another question. The grid editor
(`components/GridFieldsEditor.tsx`, helpers in `gridFields.ts`) gives every
field without a key the key it has now before it moves or removes one.

- A question added in the editor gets a key made from its label when the
  label is first left ("Source of wealth" saves as `sourceOfWealth`), never
  as it is typed. Editing a label never changes a key: answers already
  collected stay where they are. A saved question without a key keeps
  answering under its fallback key, which the key box shows, because its
  answers and any show when rule about it already use it. The key is shown
  and can be edited.
- An answer can fill from the client record instead (a key from
  `@/shared/product-keys`).
- A grid has one to four questions per row on the printed form.

### Sending a form to fill in

Send (`shell/SendFormDialog.tsx`) makes a link to the form for one person, a
client picked from the list or anyone named, and the admin copies it. The form
is saved first if it has changes, and the server copies its blocks into the
link's row, so later edits do not change what was sent. The client fills it in
at `/requests/:id` on the site and sends it once; the link closes after 30
days. The server keeps only answers to the form's own questions
(`src/shared/forms/formAnswers.ts`), in `form_requests`, through
`form-requests-routes.ts`. Until the answers can be read here, Send shows only
to super admins, marked Soon.

### Show when rules

A block can be shown only when answers match: "Shown when Smoker is “Yes”".
The rule is saved on the block as `visibilityRule`; early versions wrote it to
`data.__visibilityRule`, which is still read and is removed on the next save.
`src/shared/forms/blockVisibility.ts` evaluates rules, lists the answers a
rule can read and words a rule. The admin's `InteractiveFormRenderer` (Type
answers on a form's page) and both client request pages skip a hidden block
and do not require its fields. The blank printed form draws every block; a
completed copy leaves the hidden ones out.
