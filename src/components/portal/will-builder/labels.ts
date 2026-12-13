/**
 * The questionnaire's words for each choice: what a person reads on a card,
 * and one line under it where the choice needs explaining.
 *
 * These explain a question. They are not the will's wording, which comes
 * from the fixed clauses and the drafting step.
 */
import type { QuestionStep, StepId } from '../../../shared/wills/questionnaire/reading';
import type {
  WillWorking,
  WorkingBequest,
  WorkingPerson,
} from '../../../shared/wills/questionnaire/working';

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

type Marital = WillWorking['marital'];

export const STEP_LABELS: Record<StepId, { title: string; short: string; intro: string }> = {
  you: {
    title: 'About you',
    short: 'You',
    intro: 'A will starts by saying whose it is. These details are printed in it exactly as given.',
  },
  family: {
    title: 'Your family and the people in your will',
    short: 'Family',
    intro:
      'List everyone your will should name: your spouse or partner, your children, and anyone else you want to leave something to or ask to act for you.',
  },
  executor: {
    title: 'Your executor',
    short: 'Executor',
    intro: 'The executor winds up your estate: pays what is owed and hands over what you leave.',
  },
  guardians: {
    title: 'Guardians for your children',
    short: 'Guardians',
    intro: 'You have a child under 18. Say who should raise your children if you are not there.',
  },
  bequests: {
    title: 'Particular gifts',
    short: 'Gifts',
    intro:
      'A particular gift is one named thing, or a sum of money, left to a named person before the rest of your estate is divided.',
  },
  residue: {
    title: 'The rest of your estate',
    short: 'The rest',
    intro:
      'Everything left after your debts and your particular gifts goes to the heirs you name here.',
  },
  minors: {
    title: 'Inheritances for young heirs',
    short: 'Young heirs',
    intro: 'Someone under 18 cannot receive an inheritance directly. Say how it should be kept.',
  },
  circumstances: {
    title: 'Your circumstances and wishes',
    short: 'Circumstances',
    intro:
      'A few questions that decide whether an adviser should read your will before you sign it.',
  },
  review: {
    title: 'Review and draft your will',
    short: 'Review',
    intro: 'Check your answers. When nothing is left open, your will can be drafted.',
  },
};

export const ID_TYPE_OPTIONS: Option<WorkingPerson['idType']>[] = [
  { value: 'sa_id', label: 'South African ID' },
  { value: 'passport', label: 'Passport' },
];

export const DOMICILE_OPTIONS: Option<Exclude<WillWorking['testator']['domicile'], ''>>[] = [
  {
    value: 'south_africa',
    label: 'Yes, South Africa is my permanent home',
  },
  {
    value: 'other',
    label: 'No, my permanent home is in another country',
    hint: 'Another country’s law may then apply to your estate, so an adviser reads your will first.',
  },
];

export const MARITAL_STATUS_OPTIONS: Option<Exclude<Marital['status'], ''>>[] = [
  { value: 'single', label: 'Single' },
  { value: 'married', label: 'Married' },
  { value: 'life_partner', label: 'Living with a life partner' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'widowed', label: 'Widowed' },
];

export const MARRIAGE_TYPE_OPTIONS: Option<Exclude<Marital['marriageType'], ''>>[] = [
  { value: 'civil', label: 'Civil marriage', hint: 'Registered under the Marriage Act.' },
  { value: 'civil_union', label: 'Civil union', hint: 'Registered under the Civil Union Act.' },
  {
    value: 'customary',
    label: 'Customary marriage',
    hint: 'Under African customary law, registered or not.',
  },
  {
    value: 'religious',
    label: 'Religious marriage only',
    hint: 'A Muslim, Hindu or other religious marriage that was not also registered as a civil marriage.',
  },
];

export const MARITAL_REGIME_OPTIONS: Option<Exclude<Marital['regime'], ''>>[] = [
  {
    value: 'in_community',
    label: 'In community of property',
    hint: 'No antenuptial contract. You and your spouse own one joint estate.',
  },
  {
    value: 'accrual',
    label: 'Out of community, with accrual',
    hint: 'An antenuptial contract that keeps your estates apart and shares their growth.',
  },
  {
    value: 'no_accrual',
    label: 'Out of community, without accrual',
    hint: 'An antenuptial contract that keeps your estates apart and excludes accrual.',
  },
  {
    value: 'foreign',
    label: 'Married under another country’s law',
    hint: 'Choose this if you married outside South Africa and are not sure South African law applies.',
  },
];

export const RELATIONSHIP_OPTIONS: Option<Exclude<WorkingPerson['relationship'], ''>>[] = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'life_partner', label: 'Life partner' },
  { value: 'former_spouse', label: 'Former spouse' },
  { value: 'child', label: 'Child', hint: 'Your own or adopted child.' },
  { value: 'stepchild', label: 'Stepchild' },
  { value: 'grandchild', label: 'Grandchild' },
  { value: 'parent', label: 'Parent' },
  { value: 'sibling', label: 'Brother or sister' },
  { value: 'other_relative', label: 'Other relative' },
  { value: 'friend', label: 'Friend' },
  { value: 'other', label: 'Someone else' },
];

export const ORGANISATION_RELATIONSHIP_OPTIONS: Option<
  Exclude<WorkingPerson['relationship'], ''>
>[] = [
  { value: 'charity', label: 'Charity or non-profit' },
  { value: 'trust', label: 'Trust' },
  { value: 'other', label: 'Another organisation' },
];

export const OTHER_PARENT_OPTIONS: Option<
  Exclude<WillWorking['guardians']['otherParentAlive'], ''>
>[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unknown', label: 'I do not know' },
];

export const BEQUEST_TYPE_OPTIONS: Option<Exclude<WorkingBequest['type'], ''>>[] = [
  { value: 'cash', label: 'A sum of money' },
  { value: 'fixed_property', label: 'A house, flat or land' },
  { value: 'vehicle', label: 'A vehicle' },
  {
    value: 'personal_item',
    label: 'A personal item',
    hint: 'Jewellery, furniture, art, a collection.',
  },
  {
    value: 'business_interest',
    label: 'A business interest',
    hint: 'Shares, or a member’s interest.',
  },
  { value: 'firearm', label: 'A firearm' },
  {
    value: 'digital_asset',
    label: 'A digital asset',
    hint: 'Crypto, a domain name, an online account.',
  },
  { value: 'pet', label: 'A pet' },
  { value: 'other', label: 'Something else' },
];

const BEQUEST_TYPE_WORDS = new Map<string, string>(
  BEQUEST_TYPE_OPTIONS.map((option) => [option.value, option.label]),
);
export const bequestTypeLabel = (bequest: WorkingBequest): string =>
  BEQUEST_TYPE_WORDS.get(bequest.type) ?? 'A gift';

export const BEQUEST_RIGHT_OPTIONS: Option<WorkingBequest['right']>[] = [
  { value: 'ownership', label: 'They own it outright' },
  {
    value: 'usufruct',
    label: 'They have the use of it for life',
    hint: 'A usufruct: they use it and keep its income, and someone else owns it afterwards.',
  },
  {
    value: 'habitation',
    label: 'They may live in it for life',
    hint: 'A right of habitation, for a home: someone else owns it.',
  },
];

export const IF_BENEFICIARY_DIES_OPTIONS: Option<
  Exclude<WorkingBequest['ifBeneficiaryPredeceases'], ''>
>[] = [
  { value: 'residue', label: 'It becomes part of the rest of my estate' },
  {
    value: 'descendants',
    label: 'It goes to their descendants',
    hint: 'Their children, and the children of a child of theirs who has died.',
  },
  { value: 'substitute', label: 'It goes to someone else I name' },
];

export const BOND_OPTIONS: Option<Exclude<WorkingBequest['bond'], ''>>[] = [
  { value: 'none', label: 'There is no bond on it' },
  {
    value: 'estate_settles',
    label: 'My estate pays off the bond',
    hint: 'They receive it free of debt.',
  },
  {
    value: 'heir_takes_over',
    label: 'They take over the bond',
    hint: 'They receive it with its debt.',
  },
];

export const IF_HEIR_DIES_OPTIONS: Option<
  Exclude<WillWorking['residue']['ifHeirPredeceases'], ''>
>[] = [
  {
    value: 'descendants',
    label: 'Their share goes to their descendants',
    hint: 'Their children, and the children of a child of theirs who has died. If they leave none, my other heirs.',
  },
  { value: 'other_heirs', label: 'Their share goes to my other heirs' },
  { value: 'named_substitute', label: 'Their share goes to someone I name for each heir' },
];

export const MINORS_METHOD_OPTIONS: Option<Exclude<WillWorking['minors']['method'], ''>>[] = [
  {
    value: 'testamentary_trust',
    label: 'In a trust set up by my will',
    hint: 'Trustees you choose look after it and pay for the child’s needs until the age you set.',
  },
  {
    value: 'guardian_holds',
    label: 'With the child’s guardian',
    hint: 'The guardian receives it and looks after it for the child until 18.',
  },
  {
    value: 'guardians_fund',
    label: 'In the Guardian’s Fund',
    hint: 'The Master of the High Court keeps it until the child is 18.',
  },
];

export const FUNERAL_OPTIONS: Option<Exclude<WillWorking['wishes']['funeral'], ''>>[] = [
  { value: 'burial', label: 'Burial' },
  { value: 'cremation', label: 'Cremation' },
  { value: 'no_preference', label: 'No preference' },
];

/** The two lists share keys (`other`), so each kind reads its own. */
const RELATIONSHIP_WORDS: Record<WorkingPerson['kind'], Map<string, string>> = {
  person: new Map(RELATIONSHIP_OPTIONS.map((option) => [option.value, option.label])),
  organisation: new Map(
    ORGANISATION_RELATIONSHIP_OPTIONS.map((option) => [option.value, option.label]),
  ),
};

/** "Child", "Charity or non-profit", or nothing while it is unanswered. */
export const relationshipLabel = (person: WorkingPerson): string =>
  RELATIONSHIP_WORDS[person.kind].get(person.relationship) ?? '';

/** A person as a line of text: their name, or what to call them until they have one. */
export const personName = (person: WorkingPerson): string =>
  person.fullName.trim() || (person.kind === 'organisation' ? 'Unnamed organisation' : 'Unnamed');

/** The question a step's entry in the list of steps is asking about. */
export const isQuestionStep = (step: StepId): step is QuestionStep => step !== 'review';
