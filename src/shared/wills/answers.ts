/**
 * What a client tells the will builder: the questionnaire's answers.
 *
 * Everyone named in a will is listed once, in `people`, and every other
 * section points at a person by id. That is what lets the drafting step hand a
 * model "Person 2, a daughter, a minor" instead of a name and an identity
 * number, and put the real details back when the document is rendered
 * (GUIDELINES §24.2).
 *
 * The schema checks shape only. An answer set that parses can still be
 * incomplete or legally unsound: a residue that adds up to 80%, a guardian who
 * is twelve. Those are found by `assessWill`, which runs on a half-finished
 * questionnaire and says what is missing in plain words, where a schema error
 * could only say which field failed.
 */
import { z } from 'zod';
import { WILL_LAW } from './willLaw.ts';

const id = z.string().trim().min(1).max(40);
/** A date that exists: 30 February parses as a pattern and is still refused. */
function isCalendarDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine(isCalendarDate, { message: 'That date does not exist' });
const text = (max: number) => z.string().trim().max(max);

export const RELATIONSHIPS = [
  'spouse',
  'life_partner',
  'former_spouse',
  'child',
  'stepchild',
  'grandchild',
  'parent',
  'sibling',
  'other_relative',
  'friend',
  'charity',
  'trust',
  'other',
] as const;

export const WillPersonSchema = z.object({
  id,
  /** A natural person, or an organisation such as a charity or a trust. */
  kind: z.enum(['person', 'organisation']),
  fullName: z.string().trim().min(2).max(120),
  relationship: z.enum(RELATIONSHIPS),
  idType: z.enum(['sa_id', 'passport']).optional(),
  idNumber: text(30).optional(),
  dateOfBirth: isoDate.optional(),
  /** An organisation's registration, trust or NPO number. */
  registrationNumber: text(40).optional(),
  /** Someone who cannot manage their own affairs because of a disability. */
  hasDisability: z.boolean().optional(),
});

export const WillTestatorSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  idType: z.enum(['sa_id', 'passport']),
  idNumber: z.string().trim().min(5).max(30),
  dateOfBirth: isoDate,
  address: z.string().trim().min(5).max(300),
  /** Where the testator lives permanently; decides which law governs the estate. */
  domicile: z.enum(['south_africa', 'other']),
});

export const WillMaritalSchema = z.object({
  status: z.enum(['single', 'married', 'life_partner', 'divorced', 'widowed']),
  marriageType: z.enum(['civil', 'civil_union', 'customary', 'religious']).optional(),
  regime: z.enum(['in_community', 'accrual', 'no_accrual', 'foreign']).optional(),
  /** The spouse or spouses, or the life partner. */
  partnerPersonIds: z.array(id).max(6),
  /** A court order to maintain a former spouse or a child. */
  maintenanceOrder: z.boolean(),
});

export const hasPartner = (status: WillAnswers['marital']['status'] | '') =>
  status === 'married' || status === 'life_partner';

export const WillGuardiansSchema = z.object({
  otherParentAlive: z.enum(['yes', 'no', 'unknown']),
  guardianPersonId: id.optional(),
  alternateGuardianPersonId: id.optional(),
});

export const BEQUEST_TYPES = [
  'cash',
  'fixed_property',
  'vehicle',
  'firearm',
  'business_interest',
  'personal_item',
  'digital_asset',
  'pet',
  'other',
] as const;

export const WillBequestSchema = z.object({
  id,
  type: z.enum(BEQUEST_TYPES),
  description: z.string().trim().min(3).max(300),
  /** Rand amount, for a cash bequest. */
  amount: z.number().positive().max(1_000_000_000).optional(),
  /** Several beneficiaries take in equal shares. */
  beneficiaryPersonIds: z.array(id).max(10),
  /** Full ownership, or only the use of the asset for life. */
  right: z.enum(['ownership', 'usufruct', 'habitation']),
  /** Who owns the asset while someone else has the use of it. */
  bareOwnerPersonIds: z.array(id).max(10),
  ifBeneficiaryPredeceases: z.enum(['descendants', 'substitute', 'residue']),
  substitutePersonId: id.optional(),
  property: z
    .object({
      bond: z.enum(['none', 'heir_takes_over', 'estate_settles']),
      jointlyOwned: z.boolean(),
      farmLand: z.boolean(),
    })
    .optional(),
  /** A business interest covered by a buy-and-sell agreement. */
  buySellAgreement: z.boolean().optional(),
});

export const WillResidueSchema = z.object({
  heirs: z.array(z.object({ personId: id, sharePercent: z.number().positive().max(100) })).max(20),
  /**
   * What happens to the share of an heir who dies first: to that heir's
   * descendants and failing them the other heirs, straight to the other heirs,
   * or to a person named for that heir.
   */
  ifHeirPredeceases: z.enum(['descendants', 'other_heirs', 'named_substitute']),
  substitutes: z.array(z.object({ forPersonId: id, personId: id })).max(20),
  /** Who inherits if no heir and no substitute survives. */
  fallbackPersonIds: z.array(id).max(10),
});

export const WillMinorsSchema = z.object({
  method: z.enum(['testamentary_trust', 'guardian_holds', 'guardians_fund']),
  vestingAge: z
    .number()
    .refine((age) => (WILL_LAW.vestingAges as readonly number[]).includes(age), {
      message: `Choose one of ${WILL_LAW.vestingAges.join(', ')}`,
    }),
  trusteePersonIds: z.array(id).max(3),
});

export const WillCircumstancesSchema = z.object({
  hasForeignAssets: z.boolean(),
  hasForeignWill: z.boolean(),
  hasTrustInterests: z.boolean(),
  /** Wants to leave out a spouse or a child who would otherwise expect to inherit. */
  wantsToDisinherit: z.boolean(),
  hasPreviousWill: z.boolean(),
});

export const WillWishesSchema = z.object({
  funeral: z.enum(['burial', 'cremation', 'no_preference']),
  funeralNote: text(500).optional(),
  organDonor: z.boolean().optional(),
});

/** The version of the questions these answers belong to. */
export const WILL_ANSWERS_SCHEMA_VERSION = 1;

export const WillAnswersSchema = z.object({
  schemaVersion: z.literal(WILL_ANSWERS_SCHEMA_VERSION),
  testator: WillTestatorSchema,
  people: z.array(WillPersonSchema).max(60),
  marital: WillMaritalSchema,
  /** The firm is always the first executor; the client may add one person. */
  coExecutorPersonId: id.optional(),
  guardians: WillGuardiansSchema.optional(),
  bequests: z.array(WillBequestSchema).max(40),
  residue: WillResidueSchema,
  minors: WillMinorsSchema.optional(),
  circumstances: WillCircumstancesSchema,
  /** Keep inheritances out of heirs' marriages in community and accrual claims. */
  protectInheritances: z.boolean(),
  wishes: WillWishesSchema.optional(),
});

export type WillPerson = z.infer<typeof WillPersonSchema>;
export type WillBequest = z.infer<typeof WillBequestSchema>;
export type WillAnswers = z.infer<typeof WillAnswersSchema>;
