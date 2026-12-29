/** Only return the flags and fields used by the audit spreadsheets. */
import { clientConsents } from '../../../../shared/compliance/clientConsents.ts';
import { resolveClientFullName } from '../client-display-name.ts';
import { personnelProfiles } from './client-adviser-repository.ts';
import { CLIENT_PROFILE_NAMESPACE } from './integration-book-repository.ts';
import { answersSentIn } from './reporting-applications-repository.ts';
import { exportRows } from './reporting-export-pages.ts';

const securityPrefix = 'security:';
export async function readAuditSecurity() {
  const flags = new Map<string, { deleted: boolean; suspended: boolean }>();
  for await (const row of exportRows(securityPrefix, ['deleted', 'suspended'])) {
    const id = row.key.slice(securityPrefix.length);
    if (!id) throw new Error('Missing security record identity');
    flags.set(id, { deleted: row.deleted === true, suspended: row.suspended === true });
  }
  return flags;
}

// What was given at sign-up stays in a block of its own until the profile is
// edited, and the day of the sign-up stands among the record's own dates.
const profileFields = [
  'firstName',
  'lastName',
  'surname',
  'email',
  'signupFirstName:personalInformation->firstName',
  'signupLastName:personalInformation->lastName',
  'signupEmail:personalInformation->email',
  'accountStatus',
  'createdAt',
  'created_at',
  'signedUpAt:metadata->createdAt',
];
const consentAnswers = [
  'popiaConsent',
  'faisAcknowledged',
  'electronicCommunicationConsent',
  'communicationConsent',
] as const;
// Both blocks hold nothing but consents and their dates.
const consentFields = [
  'ownConsents:complianceDeclarations->consents',
  '_termsConsent',
  ...consentAnswers.map((name) => `_applicationMeta->${name}`),
];

async function* auditProfiles(columns: readonly string[]) {
  for await (const row of exportRows(CLIENT_PROFILE_NAMESPACE, columns)) {
    const userId = row.key.slice(CLIENT_PROFILE_NAMESPACE.length, -':personal_info'.length);
    if (!userId) throw new Error('Missing audit profile identity');
    const signup = { firstName: row.signupFirstName, lastName: row.signupLastName };
    const client = {
      name: resolveClientFullName({ ...row, personalInformation: signup }, null, 'Unknown'),
      email: String(row.email || row.signupEmail || ''),
      accountStatus: String(row.accountStatus || ''),
      createdAt: String(row.createdAt || row.created_at || row.signedUpAt || ''),
    };
    yield { userId, client, row };
  }
}

/** Every client with what they have agreed to, wherever that was written down. */
export async function* complianceProfiles() {
  const sentIn = await answersSentIn(consentAnswers);
  for await (const { userId, client, row } of auditProfiles([...profileFields, ...consentFields])) {
    const profile = {
      complianceDeclarations: { consents: row.ownConsents },
      _termsConsent: row._termsConsent,
      _applicationMeta: row,
    };
    yield { userId, client, consents: clientConsents(profile, sentIn.get(userId)) };
  }
}

// Preserve the union of IDs without a second map of personal information.
// Only an exhaustive, successful profile scan can establish an orphan.
export async function* lifecycleRecords() {
  const remaining = await readAuditSecurity();
  for await (const { userId, client } of auditProfiles(profileFields)) {
    const security = remaining.get(userId);
    remaining.delete(userId);
    yield { userId, client, security };
  }
  // A colleague has a sign-in record too, and no client profile.
  for (const { key } of await personnelProfiles.listWithKeys('client lifecycle audit')) {
    remaining.delete(key.slice(personnelProfiles.key('').length));
  }
  for (const [userId, security] of remaining) {
    yield { userId, client: undefined, security };
  }
}
