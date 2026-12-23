import { completeRoAClient } from '../../../../shared/roaClient.ts';
import { ValidationError } from '../error.middleware.ts';
import type {
  AuthUserLike,
  RoAClientSnapshot,
  RoADraftRecord,
} from './advice-engine-roa-draft-types.ts';
import { buildClientContext } from './advice-engine-roa-service-helpers.ts';

// A manual profile belongs to the draft. It has no client file or policy register.
function manualSnapshot(data: unknown, capturedAt: string): RoAClientSnapshot | undefined {
  if (!completeRoAClient(data)) return undefined;
  const firstName = data.firstName.trim();
  const lastName = data.lastName.trim();
  return {
    clientId: '',
    displayName: [firstName, lastName].join(' '),
    personalInformation: { firstName, lastName, idOrDob: data.idOrDob.trim() },
    contactInformation: { email: data.email.trim(), cellphone: data.mobile.trim() },
    employmentInformation: {},
    financialInformation: {},
    familyMembers: [],
    assets: [],
    liabilities: [],
    policies: [],
    riskProfile: null,
    clientKeys: null,
    profile: null,
    capturedAt,
  };
}

// Older manually-entered drafts may predate snapshots. Restore the name before
// compiling, but never update the identity on an already issued document.
export function prepareRoAForCompilation(draft: RoADraftRecord): RoADraftRecord {
  if (draft.clientId || draft.lockedAt || !draft.clientData) return draft;
  const clientSnapshot = manualSnapshot(
    draft.clientData,
    draft.contextCapturedAt || draft.updatedAt,
  );
  return { ...draft, clientSnapshot };
}

// A date of birth is not unique. Compare each known name and ID independently,
// even when an older draft lacks a required field such as adviser or email.
// A missing value may be filled in, but clearing a known value must not allow
// a second save to reassign the evidence.
function manualIdentityChanged(existing: RoADraftRecord, incoming: unknown): boolean {
  const normalise = (value: unknown) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const previous = existing.clientData as Record<string, unknown> | undefined;
  const next = incoming as Record<string, unknown> | undefined;
  const snapshot = existing.clientSnapshot?.personalInformation;
  return ['firstName', 'lastName', 'idOrDob'].some((key) => {
    const known = normalise(previous?.[key]) || normalise(snapshot?.[key]);
    return known !== '' && known !== normalise(next?.[key]);
  });
}

export async function resolveDraftClient(
  input: Partial<RoADraftRecord>,
  existing: RoADraftRecord | null,
  user: AuthUserLike,
  now: string,
) {
  if (input.clientId && input.clientData)
    throw new ValidationError('Select one client for this draft before saving.');
  // Conversation saves carry neither field. An explicit choice replaces the other mode.
  const clientId = input.clientData ? undefined : input.clientId || existing?.clientId;
  const clientData = input.clientId ? undefined : (input.clientData ?? existing?.clientData);
  const changed = Boolean(
    existing &&
    (existing.clientId || existing.clientData || existing.clientSnapshot) &&
    ((clientId || undefined) !== (existing.clientId || undefined) ||
      (!clientId && input.clientData != null && manualIdentityChanged(existing, clientData))),
  );
  if (
    changed &&
    existing &&
    (existing.generatedDocuments?.length ||
      existing.compiledOutput ||
      [
        existing.moduleEvidence,
        existing.moduleData,
        existing.moduleOutputs,
        existing.moduleNarratives,
      ].some((data) => Object.keys(data ?? {}).length > 0) ||
      Object.values(existing.moduleConversationStatus ?? {}).some((state) => state !== 'pending'))
  ) {
    throw new ValidationError(
      'This draft already holds client-specific advice or evidence. Start a separate draft for another client.',
    );
  }
  let clientSnapshot = existing?.clientSnapshot;
  if (clientId && (!clientSnapshot || clientSnapshot.clientId !== clientId)) {
    clientSnapshot = (await buildClientContext(clientId, user)).clientSnapshot;
  } else if (!clientId && (input.clientData || !clientSnapshot)) {
    clientSnapshot = manualSnapshot(clientData, now);
  }
  return { clientId, clientData, clientSnapshot, contextCapturedAt: clientSnapshot?.capturedAt };
}
