# Product Management Module

## Purpose

Manages financial product providers and product category schemas (field definitions). Allows administrators to configure what data fields are collected for each product category (e.g., life insurance, retirement annuity).

## Architecture

- **Providers**: `useProviders` uses React Query for the provider list with client-side duplicate name checking before create/update. Mutations use toast-based loading/success/error feedback.
- **Product schemas**: `useProductSchema` is a hybrid hook: the initial schema fetch uses React Query, while local field edits (add, remove, reorder fields) remain in `useState` as legitimate UI state. The dirty flag (`hasUnsavedChanges`) tracks divergence from the persisted schema.
- **Products** (`?tab=products`, design PM-Products): `ProductStructureList` lists every structure, grouped as an adviser thinks of them (`productStructures.ts`), with its field count, the providers that offer it, when it was last saved ("Built-in, never saved" when only the default exists) and what it still needs ("Funds and Beneficiaries to add"). The list reads every structure in one call (`GET /integrations/schemas/batch`, query key `productKeys.structures()`, invalidated on save). A row opens the structure on a page of its own (`&structure=<categoryId>`), which replaces the module header and tabs with "‹ Products"; leaving it with unsaved edits asks first. The key dictionary (`?tab=keys`) is reached from the "Key dictionary" link beside the tabs, also as a page of its own.
- **A structure's page** (design PM-Structure): the page header holds "Preview on a policy", "Add field" and "Save structure". `SchemaEditor` lists the fields full width: name, type, what the field fills in the client's record ("Fills the client's", the key's name in plain words), a dropdown's options as a count, and Required. A Funds or Beneficiaries field says under its row what it captures, checks and shows (`FieldDetails.tsx`). Ticks are what every such field does; the checkboxes and the heading choice are the field's settings, stored as `settings` on the field (`profile-sections/fieldSettings.ts`): units and unit price for each fund (the form works the value out from them), an ID number for each beneficiary, and whether beneficiaries are "Nominated beneficiaries" (section 37C) or "Beneficiaries" (paid directly). Left unchosen, the heading follows the category; a living annuity and business cover keep their own headings whatever is chosen. Changing a field's type drops its settings. ID numbers are left out of the one-line text the portal and documents use; a spreadsheet keeps them as JSON. "Preview on a policy" (`StructurePreviewDialog.tsx`) draws the structure being edited, saved or not, in the client page's real policy layout (`renderPolicyTables`) with made-up values from `structurePreview.ts`, funds taken from the fund library so the look-through shows; the policy's buttons are switched off.
- **Headings, not structures**: Retirement Planning, Investments and Employee Benefits are headings over their products (`isGroup` in `types.ts`, `PORTAL_PARENT_CATEGORIES`). None has a structure of its own: the general Employee Benefits structure overlapped Employee Benefits (Risk) and (Retirement) and was retired (owner, 2026-12-15). A policy still filed under a heading asks which product it is when edited, and its values go onto the product's fields: Retirement Planning and Investments by field id (`policyFormModel.ts`), general Employee Benefits by meaning (`retiredEmployeeBenefits.ts`), because the products' ids do not line up with it.
- **Defaults**: `defaults.ts` provides fallback field definitions per product category, used when no persisted schema exists in the KV store.
- **Integrations → Portfolio** (`integrations/PortfolioTableTab.tsx`): the provider/product policy book, one row per client policy with the Product Structure fields as columns. The tab owns the data and the page; `PortfolioGrid.tsx` draws the table (pinned columns, sorting), `PortfolioUploadReport.tsx` the upload preview, and `portfolioFormat.ts` holds the formatting, search and sort logic. Download / amend / upload round trip and the `/integrations/portfolio-table` endpoint an external agent uses are documented in [`docs/runbooks/portfolio-table.md`](../../../../../docs/runbooks/portfolio-table.md).

## Query Keys

Centralised in `hooks/queryKeys.ts`. Schema keys include the `categoryId` parameter for per-category cache granularity.

## Key Constraints

- Provider name uniqueness is enforced client-side before API calls; the server may also enforce this.
- Schema saves reload from the server after persistence to pick up any server-side normalisation.
