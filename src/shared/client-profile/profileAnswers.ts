/**
 * The answers of a client's record that are one choice from a list.
 *
 * They reach the record from several places, each with its own spelling: the
 * application form, the "new client" form and the client import store the words
 * people read ("Male", "Phone Call", "Out of Community of Property (with
 * accrual)"), the profile editors a short code ("male", "phone"). Both are on
 * file, so look an answer up by what it means and never compare it with one
 * spelling: `profile.gender === 'male'` misses most of the clients.
 */

export interface AnswerOption {
  value: string;
  label: string;
}

type Options = readonly AnswerOption[];

export const TITLE_OPTIONS: Options = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof'].map((title) => ({
  value: title,
  label: title,
}));

export const GENDER_OPTIONS: Options = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
];

export const MARITAL_STATUS_OPTIONS: Options = [
  { value: 'single', label: 'Single' },
  { value: 'married', label: 'Married' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'widowed', label: 'Widowed' },
  { value: 'life-partner', label: 'Life Partner' },
];

export const MARITAL_REGIME_OPTIONS: Options = [
  { value: 'in_community', label: 'In Community of Property' },
  { value: 'out_community_accrual', label: 'Out of Community of Property (with accrual)' },
  { value: 'out_community_no_accrual', label: 'Out of Community of Property (without accrual)' },
  { value: 'customary-marriage', label: 'Customary Marriage' },
];

export const CONTACT_METHOD_OPTIONS: Options = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
];

export const EMPLOYMENT_STATUS_OPTIONS: Options = [
  { value: 'employed', label: 'Employed' },
  { value: 'self-employed', label: 'Self-Employed' },
  { value: 'contract', label: 'Contract Worker' },
  { value: 'unemployed', label: 'Unemployed' },
  { value: 'retired', label: 'Retired' },
  { value: 'student', label: 'Student' },
];

export const RELATIONSHIP_OPTIONS: Options = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'child', label: 'Child' },
  { value: 'parent', label: 'Parent' },
  { value: 'sibling', label: 'Sibling' },
  { value: 'other', label: 'Other' },
];

export const BANK_ACCOUNT_TYPE_OPTIONS: Options = [
  { value: 'checking', label: 'Cheque or current' },
  { value: 'savings', label: 'Savings' },
  { value: 'transmission', label: 'Transmission' },
];

export const PROVINCE_OPTIONS: Options = [
  { value: 'eastern-cape', label: 'Eastern Cape' },
  { value: 'free-state', label: 'Free State' },
  { value: 'gauteng', label: 'Gauteng' },
  { value: 'kwazulu-natal', label: 'KwaZulu-Natal' },
  { value: 'limpopo', label: 'Limpopo' },
  { value: 'mpumalanga', label: 'Mpumalanga' },
  { value: 'north-west', label: 'North West' },
  { value: 'northern-cape', label: 'Northern Cape' },
  { value: 'western-cape', label: 'Western Cape' },
];

/** Spellings that differ from an option in more than capitals and dashes. */
const SAME_AS: Record<string, string> = {
  m: 'male',
  f: 'female',
  civilunion: 'married',
  commonlaw: 'lifepartner',
  contractworker: 'contract',
  phonecall: 'phone',
  cheque: 'checking',
  // People give their nationality or their country, and both mean the same here.
  american: 'unitedstates',
  australian: 'australia',
  british: 'unitedkingdom',
  canadian: 'canada',
  dutch: 'netherlands',
  french: 'france',
  german: 'germany',
  irish: 'ireland',
  newzealander: 'newzealand',
  southafrican: 'southafrica',
  swiss: 'switzerland',
  uk: 'unitedkingdom',
  usa: 'unitedstates',
  // The portal's codes for the marital regime until 2026-12.
  communityofproperty: 'incommunity',
  antenuptialwithaccrual: 'outcommunityaccrual',
  antenuptial: 'outcommunitynoaccrual',
  // The application form's words for it.
  incommunityofproperty: 'incommunity',
  outofcommunityofpropertywithaccrual: 'outcommunityaccrual',
  outofcommunityofpropertywithoutaccrual: 'outcommunitynoaccrual',
};

function meaning(answer: unknown): string {
  const letters = String(answer ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return SAME_AS[letters] ?? letters;
}

/** Whether two answers say the same thing: "Life Partner" and "life-partner" do. */
export function sameAnswer(one: unknown, other: unknown): boolean {
  return meaning(one) !== '' && meaning(one) === meaning(other);
}

/** What a document on a client's file is. */
export const DOCUMENT_TYPE_OPTIONS: Options = [
  { value: 'national-id', label: 'Identity' },
  { value: 'passport', label: 'Passport' },
  { value: 'drivers-license', label: "Driver's licence" },
  { value: 'proof-of-residence', label: 'Proof of residence' },
  { value: 'proof-primary-bank-account', label: 'Proof of primary bank account' },
  { value: 'utility-bill', label: 'Utility bill' },
];

/** The option an answer stands for, however it is spelled. */
export function answerOption<O extends AnswerOption>(
  options: readonly O[],
  answer: unknown,
): O | undefined {
  return options.find((option) => sameAnswer(option.value, answer));
}

/** "domestic-partnership" -> "Domestic partnership"; words people typed stay as they are. */
function inWords(written: string): string {
  if (!/^[a-z0-9]+([-_][a-z0-9]+)*$/.test(written)) return written;
  const words = written.replace(/[-_]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** An answer in the words people read, also when no option matches it. */
export function answerLabel(options: Options, answer: unknown): string {
  return answerOption(options, answer)?.label ?? inWords(String(answer ?? '').trim());
}

/**
 * What a select shows for an answer: the matching value, and the options. An
 * answer that matches none is offered as one more, so that the box is never
 * empty while the record holds something.
 */
export function shownAnswer(
  options: Options,
  answer: unknown,
): { value: string; options: Options } {
  const written = String(answer ?? '').trim();
  const option = answerOption(options, written);
  if (option || !written) return { value: option?.value ?? '', options };
  return { value: written, options: [...options, { value: written, label: inWords(written) }] };
}

export function isMarried(maritalStatus: unknown): boolean {
  return sameAnswer(maritalStatus, 'married');
}

/** Married, or living with a life partner: the record may name one. */
export function hasPartner(maritalStatus: unknown): boolean {
  return isMarried(maritalStatus) || sameAnswer(maritalStatus, 'life-partner');
}

/** Works for somebody else, on contract included: the record may name employers. */
export function hasEmployer(employmentStatus: unknown): boolean {
  return sameAnswer(employmentStatus, 'employed') || sameAnswer(employmentStatus, 'contract');
}

/** Whether a page asks for employers: also while some are on file without a status. */
export function asksForEmployers(employmentStatus: unknown, employers: unknown[]): boolean {
  return hasEmployer(employmentStatus) || (!employmentStatus && employers.length > 0);
}

export function isSelfEmployed(employmentStatus: unknown): boolean {
  return sameAnswer(employmentStatus, 'self-employed');
}
