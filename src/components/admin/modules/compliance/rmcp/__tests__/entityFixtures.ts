/** Sample companies, trusts and related persons shared by the entity screens' tests. */
import {
  emptyEntityDetails,
  emptyRelatedPerson,
  type ComplianceEntity,
  type EntityKind,
  type RelatedPerson,
  type RmcpConfig,
} from '../../../../../../shared/compliance';

let seq = 0;

export function makeRelated(over: Partial<RelatedPerson> = {}): RelatedPerson {
  seq += 1;
  return {
    ...emptyRelatedPerson(`p${seq}`),
    fullName: `Person ${seq}`,
    roles: ['director'],
    addedAt: '2026-11-10T08:00:00.000Z',
    ...over,
  };
}

export const VERIFIED: Partial<RelatedPerson> = {
  verified: true,
  documentSeen: 'Smart ID card',
  verifiedOn: '2026-11-20',
  verifiedBy: 'Shawn Francisco',
};

export function makeEntity(
  over: Partial<ComplianceEntity> = {},
  kind: EntityKind = 'company',
): ComplianceEntity {
  return {
    ...emptyEntityDetails(kind),
    id: kind === 'company' ? 'e1' : 't1',
    name: kind === 'company' ? 'Acme Trading (Pty) Ltd' : 'The Zulu Family Trust',
    tradingName: kind === 'company' ? 'Acme' : '',
    registrationNumber: kind === 'company' ? '2015/123456/07' : 'IT 1234/2010',
    entityType: kind === 'company' ? 'Private company' : 'Inter vivos (family) trust',
    registeredAddress: '1 Long Street, Cape Town',
    business: kind === 'company' ? 'Wholesale of building materials' : 'Protecting dependants',
    status: 'active',
    relatedPersons: [],
    createdAt: '2026-11-10T08:00:00.000Z',
    createdBy: 'Shawn Francisco',
    updatedAt: '2026-11-12T08:00:00.000Z',
    updatedBy: 'Shawn Francisco',
    ...over,
  };
}

/** A company with one verified owner who is also a director and acts for it. */
export function completeCompany(over: Partial<ComplianceEntity> = {}): ComplianceEntity {
  return makeEntity({
    relatedPersons: [
      makeRelated({
        id: 'owner',
        fullName: 'Ayanda Zulu',
        roles: ['shareholder', 'director', 'acting'],
        idNumber: '8001015009087',
        dateOfBirth: '1980-01-01',
        percentage: 100,
        holding: 'direct',
        ...VERIFIED,
      }),
    ],
    ...over,
  });
}

/** Every question of one framework answered with its first (lowest) answer. */
export function lowestAnswers(config: RmcpConfig, kind: EntityKind): Record<string, number> {
  return Object.fromEntries(
    config.frameworks[kind].factors.flatMap((f) => f.questions.map((q) => [q.id, 0])),
  );
}
