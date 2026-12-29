/**
 * Who a client of the directory (`GET /profile/all-users`) is, for lists and
 * pickers. One reading, so that a client has the same name everywhere.
 *
 * What was corrected last stands flat on the profile. The nested
 * `personalInformation` and the sign-in account can still hold the name or the
 * date of birth of the first day.
 */
import { resolvePersonName } from '@/utils/personName';

interface DirectoryRecord {
  name?: string | null;
  user_metadata?: Record<string, unknown> | null;
  profile?: unknown;
}

export interface DirectoryPerson {
  firstName: string;
  lastName: string;
  /** First and last name, or '' when neither is known. */
  name: string;
  /** The ID number, or the passport number of somebody without one. */
  idNumber?: string;
  dateOfBirth?: string;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim()) || undefined;

export function directoryPerson(record: DirectoryRecord): DirectoryPerson {
  const flat = (record.profile ?? {}) as Record<string, unknown>;
  const nested = (flat.personalInformation ?? {}) as Record<string, unknown>;
  const own = (field: string) => text(flat[field]) ?? text(nested[field]);
  const { firstName, lastName } = resolvePersonName({
    profileFirstName: own('firstName'),
    profileLastName: own('lastName'),
    metadataFirstName: text(record.user_metadata?.firstName),
    metadataLastName: text(record.user_metadata?.surname),
    fullName: record.name,
    fallbackFirstName: '',
    fallbackLastName: '',
  });
  return {
    firstName,
    lastName,
    name: `${firstName} ${lastName}`.trim(),
    idNumber: own('idNumber') ?? own('passportNumber'),
    dateOfBirth: own('dateOfBirth') ?? text(record.user_metadata?.dateOfBirth),
  };
}

const CLOSED = ['closed', 'suspended'];

/** Whether a client's account is closed or suspended. */
export function isClosedAccount(record: {
  deleted?: boolean;
  suspended?: boolean;
  account_status?: string | null;
}): boolean {
  return !!record.deleted || !!record.suspended || CLOSED.includes(record.account_status ?? '');
}
