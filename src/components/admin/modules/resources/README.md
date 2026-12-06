# Resources Module

## Purpose

The Resources screen (`ResourcesModule`) holds the tools staff use: document
tools, calculators, the key manager and the corporate identity.

This folder also owns the code for two workspaces that are **shown in the
Compliance module**, where staff now find them (moved 2026-11):

- **Form builder** (`components/FormsWorkspace.tsx`): the library of forms and
  letters, the pre-fill flow, and the block-based builder (`builder/`).
  Mounted by `compliance/FormsTab.tsx`. One form opens in the builder as a
  page of its own: `?build=form`, `?build=letter` or `?build=<form id>`.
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

## Printed forms

A built form prints on the Navigate Wealth letterhead
(`templates/FormPdfLayout.tsx`): the primary logo
(`public/brand-assets/navigate-wealth-primary.svg`) and document title on page
one, a small running head on later pages, the regulatory footer and page number
on every page. Margins and break rules live in `templates/formDocument.ts` and
are shared by the builder canvas, the preview and the print window.

Pages break at the form's "page break" blocks and, automatically, wherever the
next block would run into the footer. `BlockMeasurer` lays the blocks out once
off screen to learn their heights; `paginateBlocks` (pure, unit tested) then
moves a block that does not fit to the next page whole and keeps a section
heading with the block after it. The builder canvas does not draw the
automatic breaks: the preview does. Letters (`templates/LetterheadPdfLayout`)
carry the same logo but still break only at "page break" blocks.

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
