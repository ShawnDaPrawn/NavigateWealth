/**
 * Companies and trusts: the Compliance-only records a practice keeps so it can
 * risk-rate a legal person or a trust and identify the people behind it
 * (FICA s21B, PCC 59; Trust Property Control Act s11A).
 *
 * Nothing here talks to CIPC or the Master's Office. A person reads the
 * registration documents and records what they saw; who verified an identity,
 * and when, is what the record holds.
 */

import {
  emptyRelatedPerson,
  validateEntityDetails,
  validateRelatedPerson,
  type ComplianceEntity,
  type EntityDetails,
  type RelatedPerson,
} from '../../../shared/compliance/entities.ts';
import type { Actor } from './compliance-config-service.ts';
import { listReports, updateSubject } from './compliance-reports-service.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import { complianceEntities } from './repositories/compliance-repository.ts';

/** More people than this behind one entity is a data-entry mistake, and slows every screening run. */
export const MAX_RELATED_PERSONS = 60;

const now = () => new Date().toISOString();

export async function listEntities(): Promise<ComplianceEntity[]> {
  const entities = await complianceEntities.listAll(
    'compliance companies and trusts: the People list and registers',
  );
  return entities.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getEntity(id: string): Promise<ComplianceEntity> {
  const entity = await complianceEntities.get(id);
  if (!entity) throw new NotFoundError('Company or trust not found');
  return entity;
}

function assertValid(problems: string[]): void {
  if (problems.length) throw new APIError(problems[0], 400, 'ENTITY_INVALID');
}

export async function createEntity(
  details: EntityDetails,
  actor: Actor,
): Promise<ComplianceEntity> {
  assertValid(validateEntityDetails(details));
  const at = now();
  const entity: ComplianceEntity = {
    ...details,
    id: crypto.randomUUID(),
    status: 'active',
    relatedPersons: [],
    createdAt: at,
    createdBy: actor.name,
    updatedAt: at,
    updatedBy: actor.name,
  };
  await complianceEntities.put(entity.id, entity);
  return entity;
}

/** Change the details. The kind never changes: a company does not become a trust. */
export async function updateEntity(
  id: string,
  details: Omit<EntityDetails, 'kind'>,
  actor: Actor,
): Promise<ComplianceEntity> {
  const entity = await getEntity(id);
  assertValid(validateEntityDetails({ ...details, kind: entity.kind }));
  const next: ComplianceEntity = {
    ...entity,
    ...details,
    kind: entity.kind,
    updatedAt: now(),
    updatedBy: actor.name,
  };
  await complianceEntities.put(id, next);
  return next;
}

export type RelatedPersonInput = Omit<RelatedPerson, 'id' | 'addedAt' | 'verifiedBy'> & {
  id?: string;
  verifiedBy?: string;
};

/**
 * Add a person behind the entity, or change one already there. Who verified an
 * identity defaults to the person saving; the date they first appeared is kept.
 */
export async function saveRelatedPerson(
  entityId: string,
  input: RelatedPersonInput,
  actor: Actor,
): Promise<{ entity: ComplianceEntity; person: RelatedPerson }> {
  const entity = await getEntity(entityId);
  const existing = input.id ? entity.relatedPersons.find((p) => p.id === input.id) : undefined;
  if (input.id && !existing) throw new NotFoundError('Related person not found');
  if (!existing && entity.relatedPersons.length >= MAX_RELATED_PERSONS) {
    throw new APIError(
      `An entity can hold ${MAX_RELATED_PERSONS} related people. Remove one first.`,
      409,
      'ENTITY_FULL',
    );
  }
  const at = now();
  const natural = input.personType === 'natural';
  const person: RelatedPerson = {
    ...emptyRelatedPerson(existing?.id ?? crypto.randomUUID()),
    ...input,
    id: existing?.id ?? crypto.randomUUID(),
    idNumber: input.idNumber.replace(/\s+/g, ''),
    // A link, a date of birth and exposure describe a natural person only.
    dateOfBirth: natural ? input.dateOfBirth : '',
    linkedKind: natural && input.linkedId ? input.linkedKind : '',
    linkedId: natural && input.linkedKind ? input.linkedId : '',
    pep: natural && input.pep,
    pepCategory: natural && input.pep ? input.pepCategory : '',
    behind: natural ? '' : input.behind,
    holding: input.percentage === null ? '' : input.holding,
    documentSeen: input.verified ? input.documentSeen : '',
    verifiedOn: input.verified ? input.verifiedOn : '',
    verifiedBy: input.verified
      ? input.verifiedBy?.trim() || existing?.verifiedBy || actor.name
      : '',
    notVerifiedReason: input.verified ? '' : input.notVerifiedReason,
    addedAt: existing?.addedAt || at,
  };
  assertValid(validateRelatedPerson(person, entity.kind));
  const next: ComplianceEntity = {
    ...entity,
    relatedPersons: existing
      ? entity.relatedPersons.map((p) => (p.id === person.id ? person : p))
      : [...entity.relatedPersons, person],
    updatedAt: at,
    updatedBy: actor.name,
  };
  await complianceEntities.put(entityId, next);
  return { entity: next, person };
}

export async function removeRelatedPerson(
  entityId: string,
  personId: string,
  actor: Actor,
): Promise<ComplianceEntity> {
  const entity = await getEntity(entityId);
  if (!entity.relatedPersons.some((p) => p.id === personId)) {
    throw new NotFoundError('Related person not found');
  }
  const next: ComplianceEntity = {
    ...entity,
    relatedPersons: entity.relatedPersons.filter((p) => p.id !== personId),
    updatedAt: now(),
    updatedBy: actor.name,
  };
  await complianceEntities.put(entityId, next);
  return next;
}

/**
 * Decline or end the relationship (FICA s21E). The reason goes on the entity's
 * compliance record, exactly where a client's does, so reviews stop and the
 * People list shows it. The entity record itself is kept.
 */
export async function endEntity(
  id: string,
  reason: string,
  actor: Actor,
): Promise<ComplianceEntity> {
  const entity = await getEntity(id);
  await updateSubject(id, entity.kind, { ended: { reason } }, actor);
  return markEntityEnded(id, actor);
}

/** Mark the entity as ended once its compliance record says so. Unknown ids are left alone. */
export async function markEntityEnded(id: string, actor: Actor): Promise<ComplianceEntity> {
  const entity = await getEntity(id);
  if (entity.status === 'ended') return entity;
  const next: ComplianceEntity = {
    ...entity,
    status: 'ended',
    updatedAt: now(),
    updatedBy: actor.name,
  };
  await complianceEntities.put(id, next);
  return next;
}

/**
 * Remove an entity that was added by mistake. One with a risk report is a
 * record the firm must keep (FICA s22, s23): end the relationship instead.
 */
export async function removeEntity(id: string): Promise<ComplianceEntity> {
  const entity = await getEntity(id);
  if ((await listReports()).some((r) => r.subjectId === id)) {
    throw new APIError(
      'This record has a risk report, so it must be kept. End the relationship instead.',
      409,
      'ENTITY_HAS_REPORTS',
    );
  }
  await complianceEntities.remove(id);
  return entity;
}
