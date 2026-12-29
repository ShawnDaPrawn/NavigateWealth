/**
 * The people Compliance works with: clients from Client Management and staff
 * from Personnel, in one shape. Compliance keeps no copy of either list: it
 * reads them where they live and stores only its own records against their ids.
 *
 * Companies and trusts are not client records: Compliance keeps its own
 * records for them (`entities.ts`), so only individuals and staff appear here.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { clientKeys } from '../../../../utils/queryKeys';
import { fetchClientList, type Client } from '../client-management';
import { usePersonnel, type Personnel } from '../personnel';
import { isStoredFile } from '../../../../shared/client-profile';
import {
  COMPLIANCE_DECLARATIONS_PROFILE_KEY,
  normalizeComplianceDeclarations,
  saDate,
  type SubjectKind,
} from '../../../../shared/compliance';
import { staffRoleLabels } from '../../../../shared/personnel-permissions';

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
  /**
   * What the client declared about themselves in the portal, one plain line
   * each, for the adviser to check their answers against. Empty for staff and
   * for a client who has declared nothing.
   */
  declared?: string[];
  /** Companies and trusts: the registration or Master's reference number. */
  registrationNumber?: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function occupationOf(info: Record<string, unknown>): string {
  const employers = Array.isArray(info.employers) ? info.employers : [];
  const first = (employers[0] ?? {}) as Record<string, unknown>;
  return (
    text(first.jobTitle) ||
    text(first.position) ||
    text(info.selfEmployedDescription) ||
    text(info.selfEmployedIndustry) ||
    text(info.occupation)
  );
}

/** The client's own declarations, in words an adviser can check an answer against. */
function declaredLines(info: Record<string, unknown>): string[] {
  const raw = info[COMPLIANCE_DECLARATIONS_PROFILE_KEY];
  if (!raw || typeof raw !== 'object') return [];
  const d = normalizeComplianceDeclarations(raw);
  const lines: string[] = [];
  if (d.isPep === 'yes') {
    lines.push(
      `Politically exposed: yes${d.pepCategory ? `, ${d.pepCategory}` : ''}${d.pepPosition ? ` (${d.pepPosition})` : ''}`,
    );
  } else if (d.isPepRelated === 'yes') {
    lines.push(
      `Politically exposed: related to or associated with one${d.pepRelatedName ? ` (${d.pepRelatedName}${d.pepRelatedPosition ? `, ${d.pepRelatedPosition}` : ''})` : ''}`,
    );
  } else if (d.isPep === 'no' && d.isPepRelated === 'no') {
    lines.push('Politically exposed: no, and not related to or associated with one');
  }
  const funds = [...d.sourceOfFunds, d.sourceOfFundsDetails].map(text).filter(Boolean);
  if (funds.length) lines.push(`Source of funds: ${funds.join(', ')}`);
  const wealth = [...d.sourceOfWealth, d.sourceOfWealthDetails].map(text).filter(Boolean);
  if (wealth.length) lines.push(`Source of wealth: ${wealth.join(', ')}`);
  const tax = d.taxResidencies.map((t) => text(t.country)).filter(Boolean);
  if (tax.length) lines.push(`Tax resident in: ${tax.join(', ')}`);
  if (d.isUsPerson === 'yes') lines.push('US person: yes');
  if (lines.length && d.confirmedAt)
    lines.push(`Confirmed by the client on ${saDate(d.confirmedAt)}`);
  return lines;
}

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
    // The client list folds a passport number into its own idNumber. Read the
    // profile, where the two are separate.
    idNumber: text(info.idNumber),
    passportNumber: text(info.passportNumber),
    dateOfBirth: text(info.dateOfBirth).slice(0, 10),
    nationality: text(info.nationality),
    address,
    city: text(info.residentialCity),
    country: text(info.residentialCountry),
    occupation: occupationOf(info),
    roleLabel: 'Client',
    adviserId: text(info.adviserId) || text(record.adviserId),
    // The profile can name a file that never reached the server.
    proofOfAddressOnFile:
      info.proofOfResidenceUploaded === true && isStoredFile(info.proofOfResidencePath),
    declared: declaredLines(info),
  };
}

export function staffToPerson(member: Personnel): Person {
  return {
    id: member.id,
    kind: 'staff',
    name: member.name || [member.firstName, member.lastName].filter(Boolean).join(' ') || 'Staff',
    email: member.email ?? '',
    // Kept on the staff record for FIC Directive 8 screening. Empty when
    // nobody has entered them, or when the server withheld them.
    idNumber: text(member.idNumber).replace(/\s+/g, ''),
    passportNumber: text(member.passportNumber),
    dateOfBirth: text(member.dateOfBirth).slice(0, 10),
    nationality: text(member.nationality),
    address: '',
    city: '',
    country: '',
    occupation: member.jobTitle ?? '',
    roleLabel: member.jobTitle || staffRoleLabels[member.role] || 'Staff',
    adviserId: '',
    proofOfAddressOnFile: false,
    declared: [],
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
    /** Did not load, so those people are missing from `people`. Never read that as "there are none". */
    clientsFailed: clients.isError && !clients.data,
    staffFailed: staff.isError && !staff.data,
  };
}
