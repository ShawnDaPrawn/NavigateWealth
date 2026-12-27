/**
 * Companies and trusts beside the people Compliance already knows.
 *
 * Clients and staff come from Client Management and Personnel (`subjects.ts`).
 * A company or a trust is a record Compliance keeps itself. The screens that
 * list or open "whoever a report is about" read both through `useSubjects`,
 * which hands an entity over in the same shape as a person.
 */
import { useMemo } from 'react';
import {
  entityRescreenSubjects,
  type ComplianceEntity,
  type RescreenSubject,
} from '../../../../shared/compliance';
import { useEntityRecords } from './hooks';
import { usePeople, type Person } from './subjects';

/** A company or trust in the shape the lists and the wizard already handle. */
export function entityToPerson(entity: ComplianceEntity): Person {
  return {
    id: entity.id,
    kind: entity.kind,
    name: entity.name || (entity.kind === 'trust' ? 'Unnamed trust' : 'Unnamed company'),
    email: entity.contactEmail,
    idNumber: '',
    passportNumber: '',
    dateOfBirth: '',
    nationality: '',
    address: entity.registeredAddress || entity.operatingAddress,
    city: '',
    country: entity.country,
    occupation: entity.business,
    roleLabel: entity.entityType || (entity.kind === 'trust' ? 'Trust' : 'Company'),
    adviserId: entity.adviserId,
    proofOfAddressOnFile: false,
    declared: [],
    registrationNumber: entity.registrationNumber,
  };
}

/** The records that did not load, in words: "client", "staff, company and trust". Empty when all did. */
function missingRecords(
  base: { clientsFailed: boolean; staffFailed: boolean },
  entitiesFailed: boolean,
): string {
  const names = [
    ...(base.clientsFailed ? ['client'] : []),
    ...(base.staffFailed ? ['staff'] : []),
    ...(entitiesFailed ? ['company', 'trust'] : []),
  ];
  return [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(' and ');
}

/** Clients, staff, companies and trusts: everyone a report can be about. */
export function useSubjects() {
  const base = usePeople();
  const records = useEntityRecords();

  const entities = useMemo(() => records.data ?? [], [records.data]);
  const entityById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const people = useMemo<Person[]>(
    () =>
      [...base.people, ...entities.map(entityToPerson)].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    [base.people, entities],
  );
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  return {
    people,
    byId,
    entities,
    entityById,
    staffName: base.staffName,
    isLoading: base.isLoading || records.isLoading,
    /** Which records did not load and are left out of `people`. Empty when nothing is missing. */
    missing: missingRecords(base, records.isError),
  };
}

/**
 * Everyone screened when a list changes: clients, staff, every active company
 * and trust, and each person behind one who is not already a client or staff
 * member. Built with the same shared function the nightly job uses, so the two
 * agree on who "everyone" is.
 */
export function useScreeningPopulation() {
  const base = usePeople();
  const records = useEntityRecords();
  const population = useMemo<RescreenSubject[]>(() => {
    const people = base.people.map((p) => ({
      id: p.id,
      name: p.name,
      ...(p.dateOfBirth ? { dob: p.dateOfBirth } : {}),
      ...(p.idNumber ? { idNumber: p.idNumber } : {}),
    }));
    return [
      ...people,
      ...entityRescreenSubjects(records.data ?? [], new Set(people.map((p) => p.id))),
    ];
  }, [base.people, records.data]);
  return {
    population,
    clientsAndStaff: base.people.length,
    isLoading: base.isLoading || records.isLoading,
    /** Which records did not load: screening now would leave those people out. */
    missing: missingRecords(base, records.isError),
  };
}
