/**
 * The lists on a client's profile: bank accounts, family, assets, debts,
 * conditions, employers and identity documents.
 *
 * Both editors, the client's own page and the adviser's, put an entry on the
 * profile as soon as "Add" is pressed and then store the profile as a whole.
 * So both need the same three answers: what a new entry starts with, what is
 * still missing before it can be stored, and whether anybody has filled it in
 * at all. Until 2026-12 each had its own copy of the first two and nobody asked
 * the third: "Add family member" followed by "Save changes" stored a person
 * without a name, who then counted as a dependant.
 */
import { occupationalDutiesError } from './employerRole';

const NEW_ENTRY = {
  bankAccounts: {
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    accountType: 'checking',
    branchCode: '',
    isPrimary: false,
  },
  familyMembers: {
    fullName: '',
    relationship: '',
    dateOfBirth: '',
    gender: '',
    idPassportNumber: '',
    isFinanciallyDependent: false,
    isIncludedInEstatePlanning: false,
    shareProfileInformation: false,
    shareEmail: '',
    notes: '',
  },
  assets: { type: '', name: '', description: '', value: 0, ownershipType: '', provider: '' },
  liabilities: {
    type: '',
    name: '',
    description: '',
    provider: '',
    outstandingBalance: 0,
    monthlyPayment: 0,
    interestRate: 0,
  },
  chronicConditions: {
    conditionName: '',
    monthDiagnosed: '',
    yearDiagnosed: '',
    onTreatment: false,
    treatingDoctor: '',
  },
  employers: { jobTitle: '', employerName: '', industry: '' },
  identityDocuments: {
    number: '',
    countryOfIssue: 'South Africa',
    expiryDate: '',
    isVerified: false,
  },
};

export type EntryList = keyof typeof NEW_ENTRY;
type Fields = Record<string, unknown>;

/** The entry that "Add" puts on the profile. */
export function newEntry<L extends EntryList>(list: L): { id: string } & (typeof NEW_ENTRY)[L] {
  return { id: Date.now().toString(), ...NEW_ENTRY[list] };
}

/** What an entry is about. With none of it there, Cancel takes a new entry away again. */
const MAIN_FIELDS: Record<EntryList, string[]> = {
  bankAccounts: ['accountHolderName', 'bankName', 'accountNumber'],
  familyMembers: ['fullName', 'relationship'],
  assets: ['type', 'name', 'ownershipType'],
  liabilities: ['type', 'name', 'provider'],
  chronicConditions: ['conditionName'],
  employers: ['employerName', 'jobTitle', 'industry'],
  identityDocuments: ['number', 'fileName'],
};

export function hasNoMainFields(list: EntryList, entry: object): boolean {
  return MAIN_FIELDS[list].every((field) => !(entry as Fields)[field]);
}

const REQUIRED: Record<Exclude<EntryList, 'identityDocuments'>, { and?: string[]; ask: string }> = {
  bankAccounts: {
    and: ['accountType'],
    ask: 'Please fill in all required fields (Account Holder Name, Bank Name, Account Number, and Account Type) before saving',
  },
  familyMembers: {
    ask: 'Please fill in all required fields (Full Name and Relationship) before saving',
  },
  assets: {
    ask: 'Please fill in all required fields (Asset Type, Asset Name, and Ownership Type) before saving',
  },
  liabilities: {
    ask: 'Please fill in all required fields (Liability Type, Liability Name, and Provider) before saving',
  },
  chronicConditions: { ask: 'Please enter the name of the condition before saving' },
  employers: {
    ask: 'Please fill in all required fields (Employer Name, Job Title, and Industry) before saving',
  },
};

const FILE_ONLY = ['proof-of-residence', 'proof-primary-bank-account', 'utility-bill'];

function documentProblem(document: Fields): string | null {
  if (document.type === 'national-id' && !(document.number && document.fileName)) {
    return 'Please fill in the ID number and upload the document before saving';
  }
  if (FILE_ONLY.includes(document.type as string) && !document.fileName) {
    return 'Please upload the document before saving';
  }
  return document.number || document.fileName
    ? null
    : 'Please fill in the document number or upload the document before saving';
}

/** What is still missing before the entry can be stored, or null. */
export function entryProblem(list: EntryList, entry: object): string | null {
  const it = entry as Fields;
  if (list === 'identityDocuments') return documentProblem(it);

  const { and = [], ask } = REQUIRED[list];
  if ([...MAIN_FIELDS[list], ...and].some((field) => !it[field])) return ask;

  switch (list) {
    case 'bankAccounts':
      if (it.bankName !== 'Other') {
        return it.branchCode ? null : 'Please provide the Branch Code before saving';
      }
      return it.customBankName && it.customBranchCode
        ? null
        : 'For "Other" banks, please provide the Custom Bank Name and Custom Branch Code';
    case 'assets':
      return it.type === 'Other' && !it.customType
        ? 'For "Other" asset types, please specify the custom asset type'
        : null;
    case 'liabilities':
      return it.type === 'Other' && !it.customType
        ? 'For "Other" liability types, please specify the custom liability type'
        : null;
    case 'employers':
      return occupationalDutiesError(it.occupationalDuties);
    default:
      return null;
  }
}

/** Said by which button was pressed, or by the list as a whole, and typed by nobody. */
const NOT_TYPED = new Set(['id', 'identityDocuments.type', 'employers.isPrimary']);

function isNothing(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() === '';
  if (typeof value === 'object' && value !== null) return Object.values(value).every(isNothing);
  return !value;
}

/** Whether the entry is still the empty form that "Add" opened. */
export function isUntouched(list: EntryList, entry: object): boolean {
  const start: Fields = NEW_ENTRY[list];
  return Object.entries(entry).every(
    ([field, value]) =>
      isNothing(value) ||
      value === start[field] ||
      NOT_TYPED.has(field) ||
      NOT_TYPED.has(`${list}.${field}`),
  );
}

type ProfileLists = { [L in EntryList]?: ReadonlyArray<{ id: string }> };
/** The ids of the entries that are open for editing. */
export type OpenEntries = { [L in EntryList]?: ReadonlySet<string> };
const LISTS = Object.keys(NEW_ENTRY) as EntryList[];

/** The profile as it is stored: without the open forms that nobody has filled in. */
export function withoutUntouchedEntries<P extends ProfileLists>(profile: P, open: OpenEntries): P {
  const stored = { ...profile };
  for (const list of LISTS) {
    const isFilledIn = (entry: { id: string }) =>
      !open[list]?.has(entry.id) || !isUntouched(list, entry);
    const entries = profile[list];
    if (entries && !entries.every(isFilledIn)) {
      stored[list] = entries.filter(isFilledIn) as P[typeof list];
    }
  }
  return stored;
}

/**
 * What is still missing in an entry that is open for editing, or null.
 *
 * "Save changes" stores the open entries too, so it has to ask what their own
 * Save would. Entries that are not open never stand in the way: a record from
 * an import may lack a field, and somebody may only be changing an address.
 * Nor does an identity document: its number may be stored before the scan is
 * at hand.
 */
export function openEntryProblem(profile: ProfileLists, open: OpenEntries): string | null {
  for (const list of LISTS) {
    if (list === 'identityDocuments') continue;
    for (const entry of profile[list] ?? []) {
      if (!open[list]?.has(entry.id) || isUntouched(list, entry)) continue;
      const problem = entryProblem(list, entry);
      if (problem) return problem;
    }
  }
  return null;
}
