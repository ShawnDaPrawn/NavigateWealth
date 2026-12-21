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

- [advice-engine](../../src/components/admin/modules/advice-engine/) — Check both the active contract and its fallback when changing evidence requirements or document sections. [Contract runtime](../../src/components/admin/modules/advice-engine/roaModuleRuntime.ts)
- [fna](../../src/components/admin/modules/fna/) — The shared shell owns the four steps and the publish flow. [Shared wizard guide](fna-wizards.md)
- [estate-planning-fna](../../src/components/admin/modules/estate-planning-fna/) — Check that changing the estate analysis preserves the link from the client record to its published version. [Shared wizard guide](fna-wizards.md)
- [investment-ina](../../src/components/admin/modules/investment-ina/) — The visible label is Goals. Stored identifiers and routes keep the INA name. [Shared wizard guide](fna-wizards.md)
- [medical-fna](../../src/components/admin/modules/medical-fna/) — Check client key mappings when changing the medical aid inputs. [Shared wizard guide](fna-wizards.md)
- [retirement-fna](../../src/components/admin/modules/retirement-fna/) — Exercise the retirement route contract separately when changing the shared publish or draft flow. [Shared wizard guide](fna-wizards.md)
- [risk-planning-fna](../../src/components/admin/modules/risk-planning-fna/) — Verify the adviser name in the published analysis and PDF. [Shared wizard guide](fna-wizards.md)
- [tax-planning-fna](../../src/components/admin/modules/tax-planning-fna/) — Keep saved tax inputs readable when the wizard resumes a draft. [Shared wizard guide](fna-wizards.md)

## Content and communications

- [ai-management](../../src/components/admin/modules/ai-management/) — Check audience restrictions through to the answering engine when changing knowledge visibility. [Ask Vasco](ask-vasco.md)
- [communication](../../src/components/admin/modules/communication/) — Use [getDraftGroups](../../src/components/admin/modules/communication/groupSelection.ts) so campaigns saved with a single group and newer multi-group drafts both work.
- [newsletter](../../src/components/admin/modules/newsletter/) — Keep intake, approval and delivery distinct. Test with a fake sender. [Newsletter intake](../runbooks/newsletter-intake.md)
- [publications](../../src/components/admin/modules/publications/) — Check visibility in the public feed as well as the editor when changing a publication state. [Module guide](../../src/components/admin/modules/publications/README.md)
- [social-media](../../src/components/admin/modules/social-media/) — Check scheduling and repeat attempts with delivery disabled. [Social automation](../runbooks/social-automation.md)
- [resources](../../src/components/admin/modules/resources/) — Check template consumers before changing a shared field or key. [Module guide](../../src/components/admin/modules/resources/README.md)
