/**
 * Everyone the firm screens, read on the server: clients from their profile
 * records and staff from Personnel. The Screening lists page builds the same
 * population in the browser (`compliance/subjects.ts`); the nightly job cannot,
 * so it reads the records here.
 *
 * Left out, as the client list leaves them out of Compliance:
 *   - a client whose account was deleted (`security:<id>.deleted`) or closed;
 *   - a declined or rejected application;
 *   - a profile that belongs to a staff member (they are screened as staff).
 *
 * KNOWN LIMIT: this reads profile records, not sign-in accounts. A profile left
 * behind by an account that no longer exists is still screened. That errs
 * towards one possible match too many, never one too few.
 */

import {
  entityRescreenSubjects,
  type RescreenSubject,
} from '../../../shared/compliance/entities.ts';
import { resolveClientFirstName, resolveClientLastName } from './client-display-name.ts';
import { isRejectedClientStatus } from './client-management-visibility.ts';
import {
  clientProfiles,
  personnelProfiles,
  type ClientProfileRecord,
} from './repositories/client-adviser-repository.ts';
import { completeClientFiles } from './repositories/client-file-repository.ts';
import { clientSecurityFlags, complianceEntities } from './repositories/compliance-repository.ts';
import { MAX_PAGE_SIZE } from './repositories/kv-repository.ts';

/** `label` is set for a person behind a company or trust: the alert names the entity too. */
export type ServerSubject = RescreenSubject;

const PROFILE_SUFFIX = ':personal_info';
const HEX = '0123456789abcdef'.split('');
const READ_BATCH = 100;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * Every row under `user_profile:` with its key. One keyed scan returns at most
 * 1,000 rows, so a full page is split by the next character of the id (ids are
 * UUIDs) and read again, until every slice fits.
 */
async function scanProfiles(
  prefix = '',
): Promise<Array<{ key: string; value: ClientProfileRecord }>> {
  const rows = await clientProfiles.listWithKeys(
    'compliance nightly re-screening: every client profile',
    prefix || undefined,
  );
  if (rows.length < MAX_PAGE_SIZE || prefix.length >= 8) return rows;
  const slices: Array<{ key: string; value: ClientProfileRecord }> = [];
  for (const next of HEX) slices.push(...(await scanProfiles(prefix + next)));
  return slices;
}

function clientSubject(id: string, profile: ClientProfileRecord): ServerSubject | null {
  const info = (profile.personalInformation ?? {}) as Record<string, unknown>;
  const name = [resolveClientFirstName(profile, null), resolveClientLastName(profile, null)]
    .filter(Boolean)
    .join(' ');
  if (!name) return null;
  const idNumber = text(info.idNumber) || text(profile.idNumber);
  const dob = (text(info.dateOfBirth) || text(profile.dateOfBirth)).slice(0, 10);
  return { id, name, ...(dob ? { dob } : {}), ...(idNumber ? { idNumber } : {}) };
}

/**
 * Clients, staff, companies and trusts, and the people behind each entity who
 * are not already screened as a client or staff member, in a stable order (by
 * id) so a cursor can resume. The browser builds the same population with the
 * same shared function (`entityRescreenSubjects`).
 */
export async function loadScreeningSubjects(): Promise<ServerSubject[]> {
  const staff = await personnelProfiles.listAll(
    'compliance nightly re-screening: every staff member',
  );
  const subjects = new Map<string, ServerSubject>();
  for (const member of staff) {
    if (!member?.id) continue;
    const extra = member as unknown as Record<string, unknown>;
    const name = [text(member.firstName), text(member.lastName)].filter(Boolean).join(' ');
    if (!name) continue;
    const idNumber = text(extra.idNumber);
    const dob = text(extra.dateOfBirth).slice(0, 10);
    subjects.set(member.id, {
      id: member.id,
      name,
      ...(dob ? { dob } : {}),
      ...(idNumber ? { idNumber } : {}),
    });
  }

  const prefixLength = clientProfiles.key('').length;
  const clients = (await scanProfiles())
    .filter((row) => row.key.endsWith(PROFILE_SUFFIX) && row.value)
    .map((row) => ({
      id: row.key.slice(prefixLength, -PROFILE_SUFFIX.length),
      profile: row.value,
    }))
    .filter(
      ({ id, profile }) =>
        id &&
        !subjects.has(id) &&
        text(profile.accountStatus).toLowerCase() !== 'closed' &&
        !isRejectedClientStatus(profile.applicationStatus, profile.accountStatus),
    );
  for (let at = 0; at < clients.length; at += READ_BATCH) {
    const page = clients.slice(at, at + READ_BATCH);
    const [flags, files] = await Promise.all([
      clientSecurityFlags.getMany(page.map((c) => c.id)),
      // The ID number of a client whose application still waits stands there.
      completeClientFiles(new Map(page.map((c) => [c.id, c.profile]))),
    ]);
    page.forEach((client, i) => {
      if (flags[i]?.deleted === true) return;
      const subject = clientSubject(client.id, files.get(client.id)!);
      if (subject) subjects.set(client.id, subject);
    });
  }
  const entities = await complianceEntities.listAll(
    'compliance nightly re-screening: every company and trust',
  );
  for (const subject of entityRescreenSubjects(entities, new Set(subjects.keys()))) {
    subjects.set(subject.id, subject);
  }
  return [...subjects.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
