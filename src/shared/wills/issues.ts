/**
 * Everything the will builder can raise about a set of answers.
 *
 * Four levels, by what they do:
 *
 *  - `blocker`: the will cannot be issued until the client fixes the answer.
 *  - `review`: the will is drafted but held for an adviser before release,
 *    because the situation needs a person's judgement.
 *  - `warning`: issued, and the client is told something that may surprise
 *    their family.
 *  - `info`: issued, with a note about how the will works.
 *
 * `law` names the source of the rule. It is shown to advisers, and it is the
 * list an attorney reviewing the builder checks first.
 */

export type WillIssueSeverity = 'blocker' | 'review' | 'warning' | 'info';

export type WillSection =
  'you' | 'family' | 'executor' | 'guardians' | 'bequests' | 'residue' | 'minors' | 'circumstances';

interface IssueDefinition {
  severity: WillIssueSeverity;
  section: WillSection;
  title: string;
  law?: string;
}

const define = <T extends Record<string, IssueDefinition>>(catalogue: T) => catalogue;

export const WILL_ISSUES = define({
  // ── You ────────────────────────────────────────────────────────────
  TESTATOR_UNDER_16: {
    severity: 'blocker',
    section: 'you',
    title: 'You must be 16 or older to make a will',
    law: 'Wills Act 7 of 1953 s4',
  },
  TESTATOR_ID_INVALID: {
    severity: 'blocker',
    section: 'you',
    title: 'Your identity number is not valid',
  },
  TESTATOR_ID_BIRTH_DATE_MISMATCH: {
    severity: 'blocker',
    section: 'you',
    title: 'Your identity number and date of birth disagree',
  },
  FOREIGN_DOMICILE: {
    severity: 'review',
    section: 'you',
    title: 'You live permanently outside South Africa',
  },

  // ── People ─────────────────────────────────────────────────────────
  DUPLICATE_PERSON: {
    severity: 'blocker',
    section: 'family',
    title: 'The same person is listed twice',
  },
  UNKNOWN_PERSON: {
    severity: 'blocker',
    section: 'family',
    title: 'Someone named in your will is missing from your list of people',
  },
  PERSON_ID_INVALID: {
    severity: 'blocker',
    section: 'family',
    title: 'An identity number is not valid',
  },
  PERSON_ID_BIRTH_DATE_MISMATCH: {
    severity: 'blocker',
    section: 'family',
    title: 'An identity number and a date of birth disagree',
  },
  PERSON_BIRTH_DATE_FUTURE: {
    severity: 'blocker',
    section: 'family',
    title: 'A date of birth is in the future',
  },
  BIRTH_DATE_MISSING: {
    severity: 'blocker',
    section: 'family',
    title: 'A date of birth is missing',
  },
  STEPCHILD_ONLY_IF_NAMED: {
    severity: 'info',
    section: 'family',
    title: 'Stepchildren inherit only where you name them',
  },

  // ── Marriage ───────────────────────────────────────────────────────
  PARTNER_STATUS_CONFLICT: {
    severity: 'blocker',
    section: 'family',
    title: 'Check your marital status and partner',
  },
  SPOUSE_MISSING: {
    severity: 'blocker',
    section: 'family',
    title: 'Add your spouse',
  },
  MARITAL_REGIME_MISSING: {
    severity: 'blocker',
    section: 'family',
    title: 'Tell us how you are married',
  },
  MULTIPLE_SPOUSES_NOT_CUSTOMARY: {
    severity: 'blocker',
    section: 'family',
    title: 'More than one spouse is listed',
  },
  POLYGAMOUS_MARRIAGE: {
    severity: 'review',
    section: 'family',
    title: 'You have more than one spouse',
  },
  RELIGIOUS_MARRIAGE: {
    severity: 'review',
    section: 'family',
    title: 'Your marriage was concluded by religious rites',
  },
  FOREIGN_MATRIMONIAL_REGIME: {
    severity: 'review',
    section: 'family',
    title: 'Your marriage is governed by the law of another country',
  },
  IN_COMMUNITY_HALF_ESTATE: {
    severity: 'warning',
    section: 'family',
    title: 'Your will covers your half of the joint estate',
  },
  ACCRUAL_CLAIM: {
    severity: 'warning',
    section: 'family',
    title: 'An accrual claim is settled before your heirs inherit',
    law: 'Matrimonial Property Act 88 of 1984 s3',
  },
  SPOUSE_NOT_PROVIDED_FOR: {
    severity: 'review',
    section: 'family',
    title: 'Your will leaves nothing to your spouse',
    law: 'Maintenance of Surviving Spouses Act 27 of 1990 s2',
  },
  LIFE_PARTNER_ONLY_IF_NAMED: {
    severity: 'info',
    section: 'family',
    title: 'Your partner inherits what your will leaves them',
  },
  FORMER_SPOUSE_BENEFITS: {
    severity: 'info',
    section: 'family',
    title: 'Your former spouse inherits under this will',
    law: 'Wills Act 7 of 1953 s2B',
  },
  MAINTENANCE_ORDER: {
    severity: 'warning',
    section: 'family',
    title: 'A maintenance order may be a claim against your estate',
  },

  // ── Executor ───────────────────────────────────────────────────────
  CO_EXECUTOR_NOT_A_PERSON: {
    severity: 'blocker',
    section: 'executor',
    title: 'A co-executor must be a person',
  },
  CO_EXECUTOR_MINOR: {
    severity: 'blocker',
    section: 'executor',
    title: 'A co-executor must be 18 or older',
  },
  CO_EXECUTOR_ID_MISSING: {
    severity: 'blocker',
    section: 'executor',
    title: 'Add your co-executor’s identity or passport number',
  },
  CO_EXECUTOR_MUST_NOT_WITNESS: {
    severity: 'info',
    section: 'executor',
    title: 'Your co-executor must not witness your will',
    law: 'Wills Act 7 of 1953 s4A',
  },

  // ── Guardians ──────────────────────────────────────────────────────
  GUARDIAN_NEEDED: {
    severity: 'review',
    section: 'guardians',
    title: 'No guardian is named for your minor children',
    law: 'Children’s Act 38 of 2005 s27',
  },
  GUARDIAN_NOT_NAMED: {
    severity: 'warning',
    section: 'guardians',
    title: 'No guardian is named for your minor children',
    law: 'Children’s Act 38 of 2005 s27',
  },
  GUARDIAN_NOT_A_PERSON: {
    severity: 'blocker',
    section: 'guardians',
    title: 'A guardian must be a person',
  },
  GUARDIAN_MINOR: {
    severity: 'blocker',
    section: 'guardians',
    title: 'A guardian must be 18 or older',
  },
  GUARDIAN_PRIMARY_MISSING: {
    severity: 'blocker',
    section: 'guardians',
    title: 'Name a guardian before an alternate',
  },
  GUARDIAN_ALTERNATE_SAME: {
    severity: 'blocker',
    section: 'guardians',
    title: 'The alternate guardian is the same person as the guardian',
  },
  GUARDIAN_AFTER_SURVIVING_PARENT: {
    severity: 'info',
    section: 'guardians',
    title: 'Your guardian acts only if the other parent cannot',
    law: 'Children’s Act 38 of 2005 s27',
  },

  // ── Bequests ───────────────────────────────────────────────────────
  DUPLICATE_BEQUEST: {
    severity: 'blocker',
    section: 'bequests',
    title: 'The same gift is listed twice',
  },
  BEQUEST_NO_BENEFICIARY: {
    severity: 'blocker',
    section: 'bequests',
    title: 'Say who receives this gift',
  },
  CASH_AMOUNT_MISSING: {
    severity: 'blocker',
    section: 'bequests',
    title: 'Give the amount of this cash gift',
  },
  SUBSTITUTE_MISSING: {
    severity: 'blocker',
    section: 'bequests',
    title: 'Name the person who inherits instead',
  },
  BEQUEST_SUBSTITUTE_SAME: {
    severity: 'blocker',
    section: 'bequests',
    title: 'Choose a substitute who is not a recipient of this gift',
  },
  BARE_OWNER_MISSING: {
    severity: 'blocker',
    section: 'bequests',
    title: 'Say who owns the asset while someone else has the use of it',
  },
  LIMITED_RIGHT_NOT_POSSIBLE: {
    severity: 'blocker',
    section: 'bequests',
    title: 'This asset cannot be left for use only',
  },
  LIMITED_RIGHT: {
    severity: 'review',
    section: 'bequests',
    title: 'You are leaving the use of an asset, not the asset',
  },
  FARM_LAND: {
    severity: 'review',
    section: 'bequests',
    title: 'Farm land cannot be left to several people in shares',
    law: 'Subdivision of Agricultural Land Act 70 of 1970 s3',
  },
  BUSINESS_INTEREST: {
    severity: 'review',
    section: 'bequests',
    title: 'You are leaving an interest in a business',
  },
  BOND_SETTLED_BY_ESTATE: {
    severity: 'warning',
    section: 'bequests',
    title: 'Your estate must have the cash to settle this bond',
  },
  BOND_TAKEN_OVER_BY_HEIR: {
    severity: 'warning',
    section: 'bequests',
    title: 'Your heir must qualify to take over this bond',
  },
  JOINTLY_OWNED_PROPERTY: {
    severity: 'info',
    section: 'bequests',
    title: 'You can leave only your own share of this property',
  },
  FIREARM: {
    severity: 'warning',
    section: 'bequests',
    title: 'Whoever inherits a firearm needs their own licence',
    law: 'Firearms Control Act 60 of 2000',
  },

  // ── Residue ────────────────────────────────────────────────────────
  RESIDUE_EMPTY: {
    severity: 'blocker',
    section: 'residue',
    title: 'Say who inherits the rest of your estate',
  },
  RESIDUE_NOT_100: {
    severity: 'blocker',
    section: 'residue',
    title: 'The shares do not add up to 100%',
  },
  RESIDUE_DUPLICATE_HEIR: {
    severity: 'blocker',
    section: 'residue',
    title: 'The same heir is listed twice',
  },
  RESIDUE_SUBSTITUTE_MISSING: {
    severity: 'blocker',
    section: 'residue',
    title: 'Choose a substitute for each heir',
  },
  RESIDUE_FALLBACK_CONFLICT: {
    severity: 'blocker',
    section: 'residue',
    title: 'Choose someone else as a last resort',
  },
  NO_FINAL_FALLBACK: {
    severity: 'warning',
    section: 'residue',
    title: 'Nobody is named to inherit if your heirs die before you',
    law: 'Intestate Succession Act 81 of 1987',
  },

  // ── Minors ─────────────────────────────────────────────────────────
  MINOR_PROVISION_MISSING: {
    severity: 'blocker',
    section: 'minors',
    title: 'Say how a child’s inheritance should be looked after',
  },
  POTENTIAL_MINOR_HEIRS: {
    severity: 'warning',
    section: 'minors',
    title: 'A child could inherit in place of an heir',
  },
  TRUSTEE_MISSING: {
    severity: 'blocker',
    section: 'minors',
    title: 'Name at least one trustee',
    law: 'Trust Property Control Act 57 of 1988',
  },
  TRUSTEE_NOT_A_PERSON: {
    severity: 'blocker',
    section: 'minors',
    title: 'A trustee must be a person',
  },
  TRUSTEE_MINOR: {
    severity: 'blocker',
    section: 'minors',
    title: 'A trustee must be 18 or older',
  },
  GUARDIANS_FUND: {
    severity: 'warning',
    section: 'minors',
    title: 'A child’s inheritance will go to the Guardian’s Fund',
    law: 'Administration of Estates Act 66 of 1965 s43',
  },
  GUARDIAN_HOLDS_INHERITANCE: {
    severity: 'warning',
    section: 'minors',
    title: 'A child’s inheritance will be handed to their guardian',
    law: 'Administration of Estates Act 66 of 1965 s43',
  },
  DEPENDANT_WITH_DISABILITY: {
    severity: 'review',
    section: 'minors',
    title: 'An heir cannot manage their own affairs',
    law: 'Income Tax Act 58 of 1962 s1, "special trust"',
  },

  // ── Circumstances ──────────────────────────────────────────────────
  FOREIGN_ASSETS: {
    severity: 'review',
    section: 'circumstances',
    title: 'You own assets outside South Africa',
  },
  FOREIGN_WILL: {
    severity: 'review',
    section: 'circumstances',
    title: 'You have a will in another country',
  },
  TRUST_ASSETS_OUTSIDE_WILL: {
    severity: 'warning',
    section: 'circumstances',
    title: 'Assets held in a trust do not pass under your will',
  },
  DISINHERITANCE: {
    severity: 'review',
    section: 'circumstances',
    title: 'You want to leave out a spouse or a child',
    law: 'Maintenance of Surviving Spouses Act 27 of 1990; a child’s common-law claim for maintenance',
  },
  PREVIOUS_WILL_REVOKED: {
    severity: 'info',
    section: 'circumstances',
    title: 'This will replaces your earlier will once it is signed',
  },
});

export type WillIssueCode = keyof typeof WILL_ISSUES;

export interface WillIssue {
  code: WillIssueCode;
  severity: WillIssueSeverity;
  section: WillSection;
  title: string;
  /** What it means for this client, in plain words. */
  detail: string;
  law?: string;
  /** The person or bequest the issue is about, so a screen can point at it. */
  subjectId?: string;
}

export function raise(code: WillIssueCode, detail: string, subjectId?: string): WillIssue {
  const definition: IssueDefinition = WILL_ISSUES[code];
  return {
    code,
    severity: definition.severity,
    section: definition.section,
    title: definition.title,
    detail,
    ...(definition.law ? { law: definition.law } : {}),
    ...(subjectId ? { subjectId } : {}),
  };
}
