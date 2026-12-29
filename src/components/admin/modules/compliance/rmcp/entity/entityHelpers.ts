/** Pure helpers for the company and trust screens. */
import {
  emptyRelatedPerson,
  type ComplianceEntity,
  type EntityDetails,
  type EntityKind,
  type RelatedPerson,
} from '../../../../../../shared/compliance';
import type { RelatedPersonInput } from '../../api';
import { formatDate } from '../../format';
import type { Person } from '../../subjects';

/** "company" / "trust", for sentences. */
export const kindWord = (kind: EntityKind) => (kind === 'trust' ? 'trust' : 'company');

/** A new, blank related person as the form holds it. */
export function blankPerson(): RelatedPersonInput {
  const { id: _id, addedAt: _addedAt, verifiedBy, ...rest } = emptyRelatedPerson();
  return { ...rest, verifiedBy };
}

/** A stored related person as the form edits it. */
export function toInput(person: RelatedPerson): RelatedPersonInput {
  const { id: _id, addedAt: _addedAt, ...rest } = person;
  return rest;
}

/** What picking an existing client or staff member fills in. The link is by id. */
export function fromPicked(person: Person): Partial<RelatedPersonInput> {
  return {
    personType: 'natural',
    linkedKind: person.kind === 'staff' ? 'staff' : 'individual',
    linkedId: person.id,
    fullName: person.name,
    idNumber: person.idNumber || person.passportNumber,
    dateOfBirth: person.dateOfBirth,
    nationality: person.nationality,
    address: person.address,
  };
}

/** "40", "12,5" or "12.5%" → a number; empty → null; anything else → NaN. */
export function parsePercentage(text: string): number | null {
  const cleaned = text.replace(/%/g, '').replace(',', '.').trim();
  if (!cleaned) return null;
  return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

/** The fields a person edits, lifted off a stored entity. */
export function detailsOf(entity: ComplianceEntity): EntityDetails {
  const {
    id: _id,
    status: _status,
    relatedPersons: _relatedPersons,
    createdAt: _createdAt,
    createdBy: _createdBy,
    updatedAt: _updatedAt,
    updatedBy: _updatedBy,
    ...details
  } = entity;
  return details;
}

/** How one person's identity stands, in a word or two. */
export function identityState(person: RelatedPerson): {
  label: string;
  tone: 'ok' | 'warn' | 'bad';
  detail: string;
} {
  if (person.verified) {
    return {
      label: 'Verified',
      tone: 'ok',
      detail: [
        person.documentSeen,
        person.verifiedOn && formatDate(person.verifiedOn),
        person.verifiedBy && `by ${person.verifiedBy}`,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }
  if (person.notVerifiedReason.trim()) {
    return { label: 'Not verified, reason given', tone: 'warn', detail: person.notVerifiedReason };
  }
  return { label: 'Not verified', tone: 'bad', detail: '' };
}
