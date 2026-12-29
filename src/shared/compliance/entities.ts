/**
 * Companies and trusts the firm risk-rates, and the people behind them.
 *
 * These are Compliance records only. The rest of the app knows natural-person
 * clients; a legal person or a trust is kept here so the firm can rate it and
 * keep its due diligence, with the people who own, control or act for it
 * (FICA s21B, FIC Public Compliance Communication 59; Trust Property Control
 * Act s11A for trusts).
 *
 * Nothing here is checked against CIPC or the Master's Office: a person reads
 * the registration documents and records what they saw.
 *
 * Imported by the SPA and by the Deno edge function: no aliases, and no
 * runtime imports beyond shared files that keep to the same.
 */
import { isEmailAddress } from '../email/emailAddress.ts';
import type { SubjectKind } from './rmcp.ts';
import type { ScreeningSubject } from './screening.ts';

export type EntityKind = 'company' | 'trust';
export const ENTITY_KINDS: readonly EntityKind[] = ['company', 'trust'];

export function isEntityKind(kind: SubjectKind | string | null | undefined): kind is EntityKind {
  return kind === 'company' || kind === 'trust';
}

/**
 * A natural person holding this share or more is a beneficial owner. PCC 59
 * and the firm's RMCP defaults both use 5%.
 */
export const BENEFICIAL_OWNER_THRESHOLD = 5;

export const COMPANY_TYPES = [
  'Private company',
  'Public company',
  'Close corporation',
  'Non-profit company',
  'Partnership',
  'Foreign company',
  'Other',
] as const;

export const TRUST_TYPES = [
  'Inter vivos (family) trust',
  'Testamentary trust',
  'Business or trading trust',
  'Charitable trust',
  'Foreign trust',
] as const;

export const entityTypesFor = (kind: EntityKind): readonly string[] =>
  kind === 'company' ? COMPANY_TYPES : TRUST_TYPES;

export type RelatedRole =
  | 'director'
  | 'shareholder'
  | 'controller'
  | 'senior-official'
  | 'signatory'
  | 'acting'
  | 'founder'
  | 'trustee'
  | 'beneficiary';

export const COMPANY_ROLES: readonly RelatedRole[] = [
  'director',
  'shareholder',
  'controller',
  'senior-official',
  'signatory',
  'acting',
];
export const TRUST_ROLES: readonly RelatedRole[] = [
  'founder',
  'trustee',
  'beneficiary',
  'controller',
  'acting',
];
export const rolesFor = (kind: EntityKind): readonly RelatedRole[] =>
  kind === 'company' ? COMPANY_ROLES : TRUST_ROLES;

const ROLE_LABELS: Record<RelatedRole, string> = {
  director: 'Director',
  shareholder: 'Shareholder or member',
  controller: 'Exercises control another way',
  'senior-official': 'Senior managing official',
  signatory: 'Authorised signatory',
  acting: 'Acts on behalf of the entity',
  founder: 'Founder',
  trustee: 'Trustee',
  beneficiary: 'Named beneficiary',
};

/** "Protector" is the usual word for a controller of a trust. */
export function roleLabel(role: RelatedRole, kind: EntityKind): string {
  if (role === 'controller' && kind === 'trust') return 'Protector or other person with control';
  if (role === 'acting' && kind === 'trust') return 'Acts on behalf of the trust';
  if (role === 'acting') return 'Acts on behalf of the company';
  return ROLE_LABELS[role];
}

export const rolesText = (person: Pick<RelatedPerson, 'roles'>, kind: EntityKind): string =>
  person.roles.map((r) => roleLabel(r, kind)).join(', ');

export const PEP_CATEGORIES = [
  'Domestic politically exposed person',
  'Prominent influential person',
  'Family member or close associate of a domestic politically exposed or prominent influential person',
  'Foreign politically exposed person',
  'Family member or close associate of a foreign politically exposed person',
] as const;

/** Foreign exposure is always High (FICA s21F); domestic is at least Medium (s21G). */
export const isForeignPep = (category: string): boolean => /foreign/i.test(category);

export interface RelatedPerson {
  id: string;
  roles: RelatedRole[];
  /** A shareholder, trustee or beneficiary can itself be a company or a trust. */
  personType: 'natural' | 'company' | 'trust';
  fullName: string;
  /** ID or passport number; a registration number when this is not a natural person. */
  idNumber: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  nationality: string;
  address: string;
  /** Share of ownership or voting rights, 0 to 100. Null when it does not apply. */
  percentage: number | null;
  holding: '' | 'direct' | 'indirect';
  /** For a company or trust in this list: who stands behind it, in words. */
  behind: string;
  /** Set when this person is also a client or staff member on the system. */
  linkedKind: '' | 'individual' | 'staff';
  linkedId: string;
  pep: boolean;
  pepCategory: string;
  verified: boolean;
  documentSeen: string;
  /** YYYY-MM-DD */
  verifiedOn: string;
  verifiedBy: string;
  /** Why identity has not been verified, when it has not. */
  notVerifiedReason: string;
  /** When this person was first recorded against the entity. */
  addedAt: string;
}

export function emptyRelatedPerson(id = ''): RelatedPerson {
  return {
    id,
    roles: [],
    personType: 'natural',
    fullName: '',
    idNumber: '',
    dateOfBirth: '',
    nationality: '',
    address: '',
    percentage: null,
    holding: '',
    behind: '',
    linkedKind: '',
    linkedId: '',
    pep: false,
    pepCategory: '',
    verified: false,
    documentSeen: '',
    verifiedOn: '',
    verifiedBy: '',
    notVerifiedReason: '',
    addedAt: '',
  };
}

export interface ComplianceEntity {
  id: string;
  kind: EntityKind;
  /** Registered name of the company, or the name of the trust. */
  name: string;
  tradingName: string;
  /** CIPC registration number, or the Master's reference (IT) number. */
  registrationNumber: string;
  /** One of {@link COMPANY_TYPES} or {@link TRUST_TYPES}. */
  entityType: string;
  /** Country of incorporation, or where the trust was registered. */
  country: string;
  registeredAddress: string;
  operatingAddress: string;
  /** Nature of the business, or the purpose of the trust. */
  business: string;
  taxNumber: string;
  listed: boolean;
  exchange: string;
  regulated: boolean;
  regulator: string;
  /** Trusts: how beneficiaries are determined when they are not all named. */
  beneficiariesDetermined: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  /** Staff id of the adviser who looks after the relationship. */
  adviserId: string;
  status: 'active' | 'ended';
  relatedPersons: RelatedPerson[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

/** What a person fills in. Everything else is stamped by the server. */
export type EntityDetails = Omit<
  ComplianceEntity,
  'id' | 'status' | 'relatedPersons' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'
>;

export function emptyEntityDetails(kind: EntityKind): EntityDetails {
  return {
    kind,
    name: '',
    tradingName: '',
    registrationNumber: '',
    entityType: '',
    country: 'South Africa',
    registeredAddress: '',
    operatingAddress: '',
    business: '',
    taxNumber: '',
    listed: false,
    exchange: '',
    regulated: false,
    regulator: '',
    beneficiariesDetermined: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    adviserId: '',
  };
}

/** "Registration number" or "Master's reference number". */
export const registrationLabel = (kind: EntityKind): string =>
  kind === 'company' ? 'Registration number' : 'Master’s reference (IT) number';

/** What the adviser reads the details from. */
export const REGISTRATION_DOCUMENTS: Record<EntityKind, readonly string[]> = {
  company: [
    'CIPC registration certificate (CoR14.3)',
    'CIPC disclosure certificate',
    'Founding statement (CK1 or CK2)',
    'Foreign certificate of incorporation',
    'Partnership agreement',
  ],
  trust: [
    'Trust deed and letters of authority',
    'Letters of authority from the Master',
    'Trust deed',
    'Will and letters of authority (testamentary trust)',
    'Foreign trust instrument',
  ],
};

// ============================================================================
// Beneficial ownership
// ============================================================================

export type OwnershipTier = 'ownership' | 'control' | 'senior-official' | 'trust' | 'none';

export const OWNERSHIP_TIER_LABELS: Record<OwnershipTier, string> = {
  ownership: `Natural persons holding ${BENEFICIAL_OWNER_THRESHOLD}% or more`,
  control: 'Nobody holds enough: the people who exercise control another way',
  'senior-official':
    'Nobody owns or controls it: the senior managing official, as the last step of the cascade',
  trust: 'Founder, trustees, named beneficiaries and anyone with control',
  none: 'Nobody identified',
};

export interface BeneficialOwner {
  person: RelatedPerson;
  /** Why this person counts: "Holds 40% directly", "Trustee". */
  basis: string;
  percentage: number | null;
}

export interface BeneficialOwnership {
  tier: OwnershipTier;
  owners: BeneficialOwner[];
  /** What is missing or does not add up, in words a person can act on. */
  gaps: string[];
}

const has = (person: RelatedPerson, role: RelatedRole) => person.roles.includes(role);
const natural = (person: RelatedPerson) => person.personType === 'natural';
const share = (person: RelatedPerson) =>
  typeof person.percentage === 'number' && Number.isFinite(person.percentage)
    ? person.percentage
    : null;
const percentText = (value: number) => `${Math.round(value * 100) / 100}%`;

/** A company or trust in the list with nothing recorded about who is behind it. */
function unresolvedLegalPersons(persons: readonly RelatedPerson[]): string[] {
  return persons
    .filter((p) => !natural(p) && !p.behind.trim())
    .map(
      (p) =>
        `${p.fullName || 'An owner'} is a ${p.personType}, and nothing is recorded about who is behind it. Add the natural persons behind it as indirect holders, and say so on its row.`,
    );
}

function companyOwnership(entity: ComplianceEntity): BeneficialOwnership {
  const persons = entity.relatedPersons;
  const gaps: string[] = [];
  const holders = persons.filter((p) => has(p, 'shareholder'));

  const missing = holders.filter((p) => share(p) === null);
  if (missing.length) {
    gaps.push(
      `${missing.length === 1 ? `${missing[0].fullName || 'A shareholder'} has` : `${missing.length} shareholders have`} no percentage recorded.`,
    );
  }
  // Direct holdings are the share register: they must add up. Indirect ones
  // look through a holder already counted, so they are left out of the sum.
  const direct = holders.filter((p) => p.holding !== 'indirect' && share(p) !== null);
  const total = direct.reduce((sum, p) => sum + (share(p) ?? 0), 0);
  if (direct.length && Math.abs(total - 100) > 0.01) {
    gaps.push(
      total > 100
        ? `Direct holdings add up to ${percentText(total)}, which is more than 100%. Check the percentages, and mark holdings through another entity as indirect.`
        : `Direct holdings add up to ${percentText(total)}. The other ${percentText(100 - total)} is not accounted for.`,
    );
  }
  gaps.push(...unresolvedLegalPersons(persons.filter((p) => has(p, 'shareholder'))));

  const byOwnership = holders
    .filter((p) => natural(p) && (share(p) ?? 0) >= BENEFICIAL_OWNER_THRESHOLD)
    .map((person) => ({
      person,
      basis: `Holds ${percentText(share(person) ?? 0)}${person.holding ? ` ${person.holding === 'indirect' ? 'indirectly' : 'directly'}` : ''}`,
      percentage: share(person),
    }));
  if (byOwnership.length) return { tier: 'ownership', owners: byOwnership, gaps };

  const byControl = persons
    .filter((p) => natural(p) && has(p, 'controller'))
    .map((person) => ({
      person,
      basis: 'Exercises control another way',
      percentage: share(person),
    }));
  if (byControl.length) return { tier: 'control', owners: byControl, gaps };

  const officials = persons
    .filter((p) => natural(p) && has(p, 'senior-official'))
    .map((person) => ({
      person,
      basis: 'Senior managing official',
      percentage: share(person),
    }));
  if (officials.length) return { tier: 'senior-official', owners: officials, gaps };

  gaps.unshift(
    `No beneficial owner is identified: no natural person holds ${BENEFICIAL_OWNER_THRESHOLD}% or more, nobody is recorded as exercising control another way, and no senior managing official is recorded.`,
  );
  return { tier: 'none', owners: [], gaps };
}

const TRUST_OWNER_ROLES: readonly RelatedRole[] = [
  'founder',
  'trustee',
  'beneficiary',
  'controller',
];

function trustOwnership(entity: ComplianceEntity): BeneficialOwnership {
  const persons = entity.relatedPersons;
  const parties = persons.filter((p) => TRUST_OWNER_ROLES.some((role) => has(p, role)));
  const gaps: string[] = [];
  if (!persons.some((p) => has(p, 'founder'))) gaps.push('No founder is recorded.');
  if (!persons.some((p) => has(p, 'trustee'))) gaps.push('No trustee is recorded.');
  if (!persons.some((p) => has(p, 'beneficiary')) && !entity.beneficiariesDetermined.trim()) {
    gaps.push(
      'No beneficiary is named, and nothing says how beneficiaries are determined. Name them, or describe the class from the trust deed.',
    );
  }
  gaps.push(...unresolvedLegalPersons(parties));
  const owners = parties.filter(natural).map((person) => ({
    person,
    basis: person.roles
      .filter((role) => TRUST_OWNER_ROLES.includes(role))
      .map((role) => roleLabel(role, 'trust'))
      .join(', '),
    percentage: share(person),
  }));
  if (!owners.length) {
    gaps.unshift(
      'No beneficial owner is identified: record the founder, every trustee, the named beneficiaries and anyone else with control.',
    );
    return { tier: 'none', owners, gaps };
  }
  return { tier: 'trust', owners, gaps };
}

/**
 * Who the beneficial owners are, by the PCC 59 process of elimination.
 *
 * Company: natural persons holding {@link BENEFICIAL_OWNER_THRESHOLD}% or
 * more; if there are none, those who exercise control another way; if there
 * are none, the senior managing official. Trust: the founder, every trustee,
 * every named beneficiary and anyone else with control are all beneficial
 * owners.
 */
export function beneficialOwners(entity: ComplianceEntity): BeneficialOwnership {
  return entity.kind === 'trust' ? trustOwnership(entity) : companyOwnership(entity);
}

/** The people who act on the entity's behalf: their identity and authority must be established. */
export const actingPersons = (entity: ComplianceEntity): RelatedPerson[] =>
  entity.relatedPersons.filter((p) => has(p, 'acting'));

/** Identity verified, or a reason recorded for why not. */
export const identityAccounted = (person: RelatedPerson): boolean =>
  person.verified || Boolean(person.notVerifiedReason.trim());

/**
 * The politically exposed people behind the entity, worst first, as one line
 * for the report: "Foreign politically exposed person (Jane Doe, director)".
 * Empty when nobody is marked as exposed.
 */
export function entityPepCategory(entity: ComplianceEntity | null | undefined): string {
  const exposed = (entity?.relatedPersons ?? []).filter((p) => p.pep);
  if (!exposed.length || !entity) return '';
  const worst = exposed.find((p) => isForeignPep(p.pepCategory)) ?? exposed[0];
  const names = exposed
    .map((p) => `${p.fullName}, ${rolesText(p, entity.kind).toLowerCase() || 'related person'}`)
    .join('; ');
  return `${worst.pepCategory || 'Politically exposed person'} (${names})`;
}

/** Whether any politically exposed person behind the entity is a foreign one. */
export const entityHasForeignPep = (entity: ComplianceEntity | null | undefined): boolean =>
  (entity?.relatedPersons ?? []).some((p) => p.pep && isForeignPep(p.pepCategory));

// ============================================================================
// Screening
// ============================================================================

/** Who a screening hit or alert is about: the entity itself, or one of the people behind it. */
export interface ScreenedParty {
  /** Empty for the entity itself. */
  personId: string;
  name: string;
  /** "Company", "Director, shareholder or member". */
  role: string;
  /**
   * What was actually screened for this party: names, identity number and
   * date of birth. A report compares it with the record at sign-off, so a
   * person added or changed after screening ran is never signed off unchecked.
   */
  screenedAs?: string;
}

/** The details of a party that screening depends on, as one comparable string. */
export function screenedAsOf(subject: ScreeningSubject): string {
  const clean = (v: string | undefined) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return [
    clean(subject.name),
    (subject.aliases ?? []).map(clean).sort().join(','),
    clean(subject.idNumber).replace(/\s/g, ''),
    clean(subject.dob),
  ].join('|');
}

/**
 * The parties behind this entity that the report's screening run did not
 * cover as they stand now: added since, renamed, or with a changed identity
 * number or date of birth. Empty means the run is still good.
 */
export function unscreenedParties(
  entity: ComplianceEntity,
  screened: readonly ScreenedParty[] | undefined,
): ScreenedParty[] {
  const covered = new Set(
    (screened ?? []).map(
      (p) => `${p.personId}#${p.screenedAs ?? `name:${p.name.trim().toLowerCase()}`}`,
    ),
  );
  return entityScreeningSubjects(entity)
    .map((s) => s.party)
    .filter(
      (p) =>
        !covered.has(`${p.personId}#${p.screenedAs}`) &&
        // A run recorded before `screenedAs` existed is matched on the name.
        !covered.has(`${p.personId}#name:${p.name.trim().toLowerCase()}`),
    );
}

export type EntityScreeningSubject = ScreeningSubject & { party: ScreenedParty };

/**
 * Everyone a report on this entity screens: the entity under its registered
 * and trading names, then every related person.
 */
export function entityScreeningSubjects(entity: ComplianceEntity): EntityScreeningSubject[] {
  const trading = entity.tradingName.trim();
  const withKey = (s: EntityScreeningSubject): EntityScreeningSubject => ({
    ...s,
    party: { ...s.party, screenedAs: screenedAsOf(s) },
  });
  const subjects: EntityScreeningSubject[] = [
    {
      name: entity.name,
      ...(trading && trading.toLowerCase() !== entity.name.trim().toLowerCase()
        ? { aliases: [trading] }
        : {}),
      party: {
        personId: '',
        name: entity.name,
        role: entity.kind === 'trust' ? 'Trust' : 'Company',
      },
    },
  ];
  for (const person of entity.relatedPersons) {
    if (!person.fullName.trim()) continue;
    const dob = natural(person) ? person.dateOfBirth : '';
    const idNumber = natural(person) ? person.idNumber : '';
    subjects.push({
      name: person.fullName,
      ...(dob ? { dob } : {}),
      ...(idNumber ? { idNumber } : {}),
      party: {
        personId: person.id,
        name: person.fullName,
        role: rolesText(person, entity.kind) || 'Related person',
      },
    });
  }
  return subjects.map(withKey);
}

/** Separates an entity's id from a related person's id in a re-screening subject id. */
export const RELATED_SUBJECT_SEPARATOR = '~';

/** The entity a re-screening subject id belongs to: itself, or the part before the separator. */
export const entityIdOfSubject = (subjectId: string): string =>
  subjectId.split(RELATED_SUBJECT_SEPARATOR)[0];

export interface RescreenSubject extends ScreeningSubject {
  id: string;
  /** What the alert calls them: "Jane Doe (director of Acme (Pty) Ltd)". */
  label?: string;
}

/**
 * Who the firm re-screens when a list changes, beyond clients and staff: every
 * active entity, and each person behind it who is not already screened as a
 * client or staff member. The browser and the nightly job both build the
 * population from here, so they always agree on who "everyone" is.
 */
export function entityRescreenSubjects(
  entities: readonly ComplianceEntity[],
  /** Ids already screened as clients or staff. */
  alreadyScreened: ReadonlySet<string> = new Set(),
): RescreenSubject[] {
  const subjects: RescreenSubject[] = [];
  for (const entity of entities) {
    if (!entity || entity.status === 'ended' || !entity.name.trim()) continue;
    for (const { party, ...subject } of entityScreeningSubjects(entity)) {
      if (!party.personId) {
        subjects.push({ id: entity.id, ...subject });
        continue;
      }
      const person = entity.relatedPersons.find((p) => p.id === party.personId);
      if (person?.linkedId && alreadyScreened.has(person.linkedId)) continue;
      subjects.push({
        id: entity.id + RELATED_SUBJECT_SEPARATOR + party.personId,
        ...subject,
        label: `${party.name} (${party.role.toLowerCase()} of ${entity.name})`,
      });
    }
  }
  return subjects;
}

// ============================================================================
// Validation
// ============================================================================

/** What stops an entity record from being saved, in words a person can act on. */
export function validateEntityDetails(details: EntityDetails): string[] {
  const problems: string[] = [];
  const company = details.kind === 'company';
  if (!details.name.trim()) {
    problems.push(company ? 'Enter the registered name.' : 'Enter the name of the trust.');
  }
  if (!details.entityType.trim()) {
    problems.push(company ? 'Choose the type of entity.' : 'Choose the type of trust.');
  }
  if (details.listed && !details.exchange.trim())
    problems.push('Say which exchange it is listed on.');
  if (details.regulated && !details.regulator.trim()) problems.push('Say who regulates it.');
  if (details.contactEmail.trim() && !isEmailAddress(details.contactEmail)) {
    problems.push('Enter a full email address for the contact person, like name@example.com.');
  }
  return problems;
}

/** What stops a related person from being saved. */
export function validateRelatedPerson(person: RelatedPerson, kind: EntityKind): string[] {
  const problems: string[] = [];
  if (!person.fullName.trim()) problems.push('Enter the full name.');
  if (!person.roles.length) problems.push('Choose at least one role.');
  if (person.roles.some((role) => !rolesFor(kind).includes(role))) {
    problems.push(`A role does not apply to a ${kind}.`);
  }
  const value = share(person);
  if (value !== null && (value < 0 || value > 100)) {
    problems.push('The percentage must be between 0 and 100.');
  }
  if (person.roles.includes('shareholder') && value === null) {
    problems.push('Enter the percentage this shareholder or member holds.');
  }
  if (person.pep && !person.pepCategory.trim()) {
    problems.push('Say what kind of politically exposed person this is.');
  }
  if (person.verified && !person.documentSeen.trim()) {
    problems.push('Say which document was seen.');
  }
  if (person.verified && !/^\d{4}-\d{2}-\d{2}$/.test(person.verifiedOn)) {
    problems.push('Give the date the document was seen.');
  }
  return problems;
}

/** What the People list flags: the ownership picture is not complete. */
export function ownershipIncomplete(entity: ComplianceEntity): boolean {
  const result = beneficialOwners(entity);
  return (
    result.owners.length === 0 ||
    result.gaps.length > 0 ||
    result.owners.some((o) => !identityAccounted(o.person))
  );
}
