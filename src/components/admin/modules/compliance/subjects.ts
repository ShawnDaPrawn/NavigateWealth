/**
 * The people Compliance works with: clients from Client Management and staff
 * from Personnel, in one shape. Compliance keeps no copy of either list: it
 * reads them where they live and stores only its own records against their ids.
 *
 * Companies and trusts are not client records yet, so only individuals and
 * staff appear here.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { clientKeys } from '../../../../utils/queryKeys';
import { fetchClientList, type Client } from '../client-management';
import { usePersonnel, type Personnel } from '../personnel';
import type { SubjectKind } from '../../../../shared/compliance';

export interface Person {
  id: string;
  kind: SubjectKind;
  name: string;
  email: string;
  /** South African ID number, when there is one. */
  idNumber: string;
  passportNumber: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  nationality: string;
  /** Residential address on one line. */
  address: string;
  city: string;
  country: string;
  occupation: string;
  /** Staff: job title. Clients: "Client". */
  roleLabel: string;
  /** The adviser who looks after a client, when known. */
  adviserId: string;
  proofOfAddressOnFile: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function clientToPerson(client: Client): Person {
  const info = (client.profile?.personalInformation ?? {}) as Record<string, unknown>;
  const address = [
    info.residentialAddressLine1,
    info.residentialAddressLine2,
    info.residentialSuburb,
    info.residentialCity,
    info.residentialProvince,
    info.residentialPostalCode,
  ]
    .map(text)
    .filter(Boolean)
    .join(', ');
  const record = client as unknown as Record<string, unknown>;
  return {
    id: client.id,
    kind: 'individual',
    name:
      [text(record.firstName), text(record.lastName)].filter(Boolean).join(' ') ||
      text(client.preferredName) ||
      text(record.email) ||
      'Unnamed client',
    email: text(record.email),
    idNumber: text(record.idNumber) || text(info.idNumber),
    passportNumber: text(info.passportNumber),
    dateOfBirth: text(info.dateOfBirth).slice(0, 10),
    nationality: text(info.nationality),
    address,
    city: text(info.residentialCity),
    country: text(info.residentialCountry),
    occupation: text(info.occupation) || text(info.jobTitle),
    roleLabel: 'Client',
    adviserId: text(info.adviserId) || text(record.adviserId),
    proofOfAddressOnFile: info.proofOfResidenceUploaded === true,
  };
}

export function staffToPerson(member: Personnel): Person {
  return {
    id: member.id,
    kind: 'staff',
    name: member.name || [member.firstName, member.lastName].filter(Boolean).join(' ') || 'Staff',
    email: member.email ?? '',
    idNumber: '',
    passportNumber: '',
    dateOfBirth: '',
    nationality: '',
    address: '',
    city: '',
    country: '',
    occupation: member.jobTitle ?? '',
    roleLabel: member.jobTitle || 'Staff',
    adviserId: '',
    proofOfAddressOnFile: false,
  };
}

/** Every client and staff member Compliance can report on. */
export function usePeople() {
  const clients = useQuery({
    queryKey: clientKeys.lists(),
    queryFn: fetchClientList,
    staleTime: 5 * 60 * 1000,
  });
  const staff = usePersonnel();

  const people = useMemo<Person[]>(() => {
    const fromClients = (clients.data ?? []).filter((c) => !c.deleted).map(clientToPerson);
    const fromStaff = (staff.data ?? []).map(staffToPerson);
    return [...fromClients, ...fromStaff].sort((a, b) => a.name.localeCompare(b.name));
  }, [clients.data, staff.data]);

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  return {
    people,
    byId,
    /** Name of a staff member by id, for showing a client's adviser. */
    staffName: (id: string) => (id ? (byId.get(id)?.name ?? '') : ''),
    isLoading: clients.isLoading || staff.isLoading,
    isError: clients.isError && staff.isError,
  };
}
