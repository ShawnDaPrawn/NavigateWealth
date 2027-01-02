# Admin module guide

Start with the folder link to see the code. Each entry records a constraint
that can affect another screen, a stored record or an outside service.
Follow the linked guide before changing that behaviour.
When a constraint changes, explain why here or update the linked guide in
the same change. Keep the [engineering guidelines](../GUIDELINES.md) as
the source for conventions shared by every module.

## Daily work

- [dashboard](../../src/components/admin/modules/dashboard/) — Keep prefetch and dashboard query keys aligned so the first screen can reuse the result when the admin profile is ready. [Prefetch](../../src/components/admin/modules/dashboard/prefetch.ts)
- [reporting](../../src/components/admin/modules/reporting/) — Saved reports select columns by heading. Keep [report sources](../../src/components/admin/modules/reporting/reportSources.ts) aligned with the server exports when a heading changes. [Profile counts and access](../../src/components/admin/modules/reporting/README.md)
- [issues](../../src/components/admin/modules/issues/) — Reopening a recurring issue must reuse its linked task. Resolving it archives the task when no unresolved issue still needs it. [Issue automation](../../src/supabase/functions/server/quality-issues-automation.ts)
- [tasks](../../src/components/admin/modules/tasks/) — Keep task IDs stable across comments, checklists and issue updates. Test deletion and reopening separately because archiving preserves the task. [Module guide](../../src/components/admin/modules/tasks/README.md)
- [calendar](../../src/components/admin/modules/calendar/) — Preserve date boundaries and the client filter together. The [events API](../../src/components/admin/modules/calendar/api.ts) sends start and end values as supplied.
- [notes](../../src/components/admin/modules/notes/) — Pin order belongs to the signed-in staff member. A missing or corrupt [saved order](../../src/components/admin/modules/notes/pinOrder.ts) must leave the notes usable.

## Clients, records and staff

- [client-management](../../src/components/admin/modules/client-management/) — Check downstream records and access when changing a client identifier or lifecycle action. [Module guide](../../src/components/admin/modules/client-management/README.md)
- [applications](../../src/components/admin/modules/applications/) — The incomplete badge and tab must agree. Use [getIncompleteCount](../../src/components/admin/modules/applications/utils.ts) to handle both split counts and older summaries.
- [submissions](../../src/components/admin/modules/submissions/) — The shared Invite action must open its dialog on both the board and the archived tab. [Regression tests](../../src/components/admin/modules/submissions/__tests__/SubmissionsModule.invite.test.tsx)
- [client-keys](../../src/components/admin/modules/client-keys/) — Analysis modules share this [public API](../../src/components/admin/modules/client-keys/index.ts) so they can read client values without importing client management internals.
- [product-management](../../src/components/admin/modules/product-management/) — Check the review and duplicate handling rules before changing a policy import. [Policy document intake](../runbooks/policy-document-intake.md) [Module guide](../../src/components/admin/modules/product-management/README.md)
- [compliance](../../src/components/admin/modules/compliance/) — Client and personnel records supply [people](../../src/components/admin/modules/compliance/subjects.ts) by ID. Companies and trusts have separate compliance records.
- [personnel](../../src/components/admin/modules/personnel/) — Coordinate permission changes with [staff sign-in](../runbooks/staff-two-factor.md) and check sessions after the change. [Module guide](../../src/components/admin/modules/personnel/README.md)
- [password-manager](../../src/components/admin/modules/password-manager/) — The Agent Hub. Check who may use each action before changing access to a record. [Access rules](../runbooks/password-manager.md) [Module guide](../../src/components/admin/modules/password-manager/README.md)
- [esign](../../src/components/admin/modules/esign/) — Keep draft fields aligned with the rendered PDF and check the signing audit history. [Signing sessions](../../src/components/esign-signer/README.md) [Module guide](../../src/components/admin/modules/esign/README.md)
- [form-prefill](../../src/components/admin/modules/form-prefill/) — Review approved sources and overrides before changing how a value reaches a document. [Form prefill](../runbooks/form-prefill.md)

## Advice and financial analysis

- [advice-engine](../../src/components/admin/modules/advice-engine/) — Nothing in a Record of Advice may stop it from being finished. [Records of Advice](#records-of-advice)
- [fna](../../src/components/admin/modules/fna/) — The shared shell owns the four steps and the publish flow. [Shared wizard guide](fna-wizards.md)
- [estate-planning-fna](../../src/components/admin/modules/estate-planning-fna/) — Check that changing the estate analysis preserves the link from the client record to its published version. [Shared wizard guide](fna-wizards.md)
- [investment-ina](../../src/components/admin/modules/investment-ina/) — The visible label is Goals. Stored identifiers and routes keep the INA name. [Shared wizard guide](fna-wizards.md)
- [medical-fna](../../src/components/admin/modules/medical-fna/) — Check client key mappings when changing the medical aid inputs. [Shared wizard guide](fna-wizards.md)
- [retirement-fna](../../src/components/admin/modules/retirement-fna/) — Exercise the retirement route contract separately when changing the shared publish or draft flow. [Shared wizard guide](fna-wizards.md)
- [risk-planning-fna](../../src/components/admin/modules/risk-planning-fna/) — Verify the adviser name in the published analysis and PDF. [Shared wizard guide](fna-wizards.md)
- [tax-planning-fna](../../src/components/admin/modules/tax-planning-fna/) — Keep saved tax inputs readable when the wizard resumes a draft. [Shared wizard guide](fna-wizards.md)

### Records of Advice

The screens are in [`advice-engine/records/`](../../src/components/admin/modules/advice-engine/records/)
and talk to the `advice-records` function only. A record is one page with its own
address: what is still open, the files and notes, each part of the text, and the
document itself beside them.

- **Saving** ([`useRecordDraft.ts`](../../src/components/admin/modules/advice-engine/records/useRecordDraft.ts))
  happens while the adviser types, one save at a time, on the revision it was
  made from. A record that somebody else changed is never overwritten: the
  screen says so and offers the newest.

- **Contracts**: [`src/shared/advice-records/contracts/`](../../src/shared/advice-records/contracts/),
  one per kind of advice. Each holds what to ask, explain, compare, price and
  disclose, and the rules it follows. Nothing in a contract is required. An
  open question is a gap ([`gaps.ts`](../../src/shared/advice-records/gaps.ts)):
  the adviser sees it, and what is still open when the record is finished is
  printed for the client. A super admin changes, hides or adds contracts in the
  admin; those are rows in `advice_contracts` that stand in for the file's
  ([`contract-store.ts`](../../src/supabase/functions/advice-records/contract-store.ts)).
  A record keeps the contract it was started with.
- **The document**: [`document.ts`](../../src/shared/advice-records/document.ts)
  decides every part and word, and `record-pdf.ts` in the function draws it.
  Neither knows who or what wrote the text, so a different AI provider cannot
  change how a record looks. The firm's details, the ombuds and the signing
  wording are in [`standing.ts`](../../src/shared/advice-records/standing.ts).
- **The table** `advice_records` has one row per version. A finished record
  cannot be changed or deleted, not even by the server
  (`quality/advice-records.test.mjs`). A correction is a new version under the
  same number.
- **Writing**: [`write.ts`](../../src/supabase/functions/advice-records/write.ts)
  asks a model for every topic at once and then for the opening parts. It fills
  in what is empty. Only "write again" replaces text, and never an answer the
  adviser gave. The summary and the next steps follow from the topics, so they
  are written anew when a topic is added or removed. What the model is told, and
  what is left out of it, is in
  [`prompts.ts`](../../src/supabase/functions/advice-records/prompts.ts).
- **Amounts**: one in the assistant's text that is in none of its sources is
  listed for the adviser to check
  ([`figures.ts`](../../src/shared/advice-records/figures.ts)). It may be right.
- **Signatures**: `record-pdf.ts` returns where each person signs while it draws
  the page, and [`signing.ts`](../../src/shared/advice-records/signing.ts) turns
  those boxes into fields for the E-Signature module. The browser gives the issued
  PDF to that module, links its envelope to the record, and only then has the
  emails sent. How far the signatures are is read from the envelope each time and
  never copied. Where the record leaves the decision open, the client chooses
  while signing.
- **The model** is the first one in `ask.ts` that the account serves.
  `ADVICE_RECORDS_MODEL` sets another, a Claude one too. Both answer in the
  same JSON schema.
- **A draft** shows its clients as their files have them today. A record keeps
  the copy of each contract it was made with, so a later change to a contract
  leaves it alone.

## Content and communications

- [ai-management](../../src/components/admin/modules/ai-management/) — Check audience restrictions through to the answering engine when changing knowledge visibility. [Ask Vasco](ask-vasco.md)
- [communication](../../src/components/admin/modules/communication/) — Use [getDraftGroups](../../src/components/admin/modules/communication/groupSelection.ts) so campaigns saved with a single group and newer multi-group drafts both work.
- [newsletter](../../src/components/admin/modules/newsletter/) — Keep intake, approval and delivery distinct. Test with a fake sender. [Newsletter intake](../runbooks/newsletter-intake.md)
- [publications](../../src/components/admin/modules/publications/) — Check visibility in the public feed as well as the editor when changing a publication state. [Module guide](../../src/components/admin/modules/publications/README.md)
- [social-media](../../src/components/admin/modules/social-media/) — Check scheduling and repeat attempts with delivery disabled. [Social automation](../runbooks/social-automation.md)
- [resources](../../src/components/admin/modules/resources/) — Check template consumers before changing a shared field or key. [Module guide](../../src/components/admin/modules/resources/README.md)
