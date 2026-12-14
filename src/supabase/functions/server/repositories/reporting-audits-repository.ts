/** Only return the flags and fields used by the audit spreadsheets. */
import { CLIENT_PROFILE_NAMESPACE } from './integration-book-repository.ts';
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

const profileFields = [
  'firstName',
  'lastName',
  'email',
  'accountStatus',
  'createdAt',
  'created_at',
];
const consentFields = [
  '_applicationMeta->popiaConsent',
  '_applicationMeta->faisAcknowledged',
  '_applicationMeta->electronicCommunicationConsent',
  '_applicationMeta->communicationConsent',
];

export async function* complianceProfiles() {
  for await (const profile of exportRows(CLIENT_PROFILE_NAMESPACE, [
    ...profileFields,
    ...consentFields,
  ])) {
    const userId = profile.key.slice(CLIENT_PROFILE_NAMESPACE.length, -':personal_info'.length);
    if (!userId) throw new Error('Missing audit profile identity');
    yield { userId, profile };
  }
}
