/**
 * The practice's clients who can be asked to sign, for the recipient form.
 * Read once, the first time the form is opened, and kept while the list of
 * recipients is on screen.
 */
import { useCallback, useState } from 'react';
import { fetchClientDirectory } from '../../../../../shared/api/clientDirectory';
import { logger } from '../../../../../utils/logger';
import { resolvePersonName } from '../../../../../utils/personName';

export interface SystemClient {
  id: string;
  name: string;
  email: string;
  status: string;
  nationalId?: string;
}

/**
 * The directory fields this picker reads. Passed to fetchClientDirectory so the
 * shared envelope is typed with exactly what is used here — the server may
 * return `profile` flat or nested, hence the loose record.
 */
interface DirectoryClient {
  id: string;
  email?: string;
  name?: string;
  user_metadata?: Record<string, unknown>;
  profile?: Record<string, unknown>;
  application_status?: string;
  account_status?: string | null;
  deleted?: boolean;
  suspended?: boolean;
}

/** Nobody is asked to sign whose application was declined or whose account is not open. */
const NOT_ASKED = ['declined', 'suspended', 'closed'];

const canBeAsked = ({ deleted, suspended, account_status, application_status }: DirectoryClient) =>
  !deleted &&
  !suspended &&
  !NOT_ASKED.includes(account_status ?? '') &&
  !NOT_ASKED.includes(application_status ?? '');

function toSystemClient(entry: DirectoryClient): SystemClient {
  // What was corrected last stands flat on the profile. The nested block and the
  // sign-in account can still hold the name or ID number of the first day.
  const { personalInformation, ...latest } = entry.profile ?? {};
  const own = { ...(personalInformation as object | undefined), ...latest } as Record<
    'firstName' | 'lastName' | 'idNumber' | 'passportNumber',
    string | undefined
  >;
  const { firstName, lastName } = resolvePersonName({
    profileFirstName: own.firstName,
    profileLastName: own.lastName,
    metadataFirstName: entry.user_metadata?.firstName as string | undefined,
    metadataLastName: entry.user_metadata?.surname as string | undefined,
    fullName: entry.name,
    fallbackFirstName: '',
    fallbackLastName: '',
  });
  return {
    id: entry.id,
    name: `${firstName} ${lastName}`.trim(),
    email: entry.email || '',
    status: (entry.application_status || 'active').replace(/_/g, ' '),
    nationalId: own.idNumber?.trim() || own.passportNumber?.trim() || undefined,
  };
}

export interface ClientChoices {
  clients: SystemClient[];
  loading: boolean;
  /** The list could not be read. */
  failed: boolean;
  load: () => void;
}

export function useClientChoices(): ClientChoices {
  const [clients, setClients] = useState<SystemClient[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const response = await fetchClientDirectory<DirectoryClient>();
      setClients(
        (response?.users || response?.clients || [])
          .filter(canBeAsked)
          .map(toSystemClient)
          .filter((client) => client.email),
      );
    } catch (error) {
      logger.error('Failed to load the clients for the recipient form:', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    clients: clients ?? [],
    loading,
    failed,
    load: useCallback(() => {
      if (!clients && !loading) void load();
    }, [clients, loading, load]),
  };
}
