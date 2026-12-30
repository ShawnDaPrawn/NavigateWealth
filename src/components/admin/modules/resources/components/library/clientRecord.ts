/**
 * A client's details as record keys, for filling a form or a letter from the
 * client's record.
 *
 * Client records come in two shapes in production. Most nest their details
 * under `personalInformation` (`cellphone`, ID numbers inside
 * `identityDocuments`); records edited on the profile page keep them flat
 * (`phoneNumber`, `idNumber`, `residentialAddressLine1`). Some hold both: the
 * flat field wins, as in `normalizeClientProfileKv`, because the profile page
 * writes it and the nested copy can be stale. A detail missing from both is
 * left out, so the form's box stays blank.
 */
import {
  BANK_ACCOUNT_TYPE_OPTIONS,
  CONTACT_METHOD_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  INVESTMENT_KNOWLEDGE_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  SMOKING_LABELS,
  answerLabel,
  asksForEmployers,
  hasPartner,
  isMarried,
  isSelfEmployed,
  sameAnswer,
  smokingAnswer,
  withBothIncomes,
} from '@/shared/client-profile';
import { formatCurrency } from '@/shared/formatting/format';

/** The client the picker returns. */
export interface PickedClient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  idNumber?: string;
  profile?: Record<string, unknown>;
}

type Obj = Record<string, unknown>;

const asObj = (value: unknown): Obj =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {};

/** The first value that is a string with something in it, trimmed. */
function pick(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return '';
}

/** The first identity document of this type that has a number. */
function identityDocument(lists: unknown[], type: string): Obj {
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const found = list.map(asObj).find((doc) => doc.type === type && pick(doc.number));
    if (found) return found;
  }
  return {};
}

/** The one marked as the client's main one, or else the first. */
const mainOf = (entries: Obj[]): Obj =>
  entries.find((entry) => entry.isPrimary === true) ?? entries[0] ?? {};

const amount = (value: unknown): string => (Number(value) > 0 ? formatCurrency(Number(value)) : '');

/** A size with its unit. */
const measure = (value: unknown, unit: string): string =>
  Number(value) > 0 ? `${pick(value)} ${unit}` : '';

const sum = (entries: Obj[], field: string): number =>
  entries.reduce((total, entry) => total + (Number(entry[field]) || 0), 0);

/** The picker fills a missing first name with "Unknown": not a name. */
const realName = (value: string) => (value === 'Unknown' ? '' : value);

/** What a form says of a postal address that is the home address. */
export const SAME_AS_HOME = 'Same as Physical';

/**
 * Every detail that a client's record can hold, '' where this one holds nothing.
 * The client may sign the form, so it says nothing that they were never asked.
 */
function detailsOf(client: PickedClient): Record<string, string> {
  const flat = asObj(client.profile);
  const nested = asObj(flat.personalInformation);
  const contact = asObj(flat.contactInformation);
  const address = asObj(flat.residentialAddress);
  const from = (name: string) => pick(flat[name], nested[name]);
  const stored = (name: string) => flat[name] ?? nested[name];
  const entries = (name: string): Obj[] => {
    const list = [flat[name], nested[name]].find((v) => Array.isArray(v) && v.length > 0);
    return Array.isArray(list) ? list.map(asObj) : [];
  };
  const documents = [nested.identityDocuments, flat.identityDocuments];
  const identity = identityDocument(documents, 'national-id');
  const passport = identityDocument(documents, 'passport');

  const first = pick(from('firstName'), realName(client.firstName));
  const last = pick(from('lastName'), client.lastName);
  // Never the picker's own idNumber: it falls back to a passport number.
  const idNumber = pick(from('idNumber'), identity.number);
  const passportNumber = pick(from('passportNumber'), passport.number);

  const status = from('maritalStatus');
  const family = entries('familyMembers');
  const spouse = hasPartner(status)
    ? family.find((person) => sameAnswer(person.relationship, 'spouse'))
    : undefined;
  // Nobody is not "0": most lists hold only the spouse, whom the application asks for.
  const counted = (which: (person: Obj) => boolean) => pick(family.filter(which).length || '');

  // A former employer stays on file, hidden on the profile page.
  const working = from('employmentStatus');
  const employers = entries('employers');
  const work = asksForEmployers(working, employers) ? mainOf(employers) : {};
  const own = (name: string) => (!working || isSelfEmployed(working) ? from(name) : '');
  const account = mainOf(entries('bankAccounts'));
  const income = withBothIncomes({ ...nested, ...flat });
  const riskCategory = pick(asObj(stored('riskAssessment')).riskCategory);
  const assets = sum(entries('assets'), 'value');
  const debts = sum(entries('liabilities'), 'outstandingBalance');
  const smoking = smokingAnswer({
    smokerStatus: stored('smokerStatus'),
    formerSmoker: stored('formerSmoker'),
  });
  const sameAddress = stored('postalSameAsResidential') === true;
  const postal = (name: string) => (sameAddress ? '' : from(name));

  return {
    profile_title: from('title'),
    profile_first_name: first,
    profile_middle_name: from('middleName'),
    profile_last_name: last,
    profile_full_name: [first, last].filter(Boolean).join(' '),
    profile_date_of_birth: from('dateOfBirth'),
    profile_gender: answerLabel(GENDER_OPTIONS, from('gender')),
    profile_nationality: from('nationality'),
    profile_marital_status: answerLabel(MARITAL_STATUS_OPTIONS, status),
    profile_marital_regime: isMarried(status)
      ? answerLabel(MARITAL_REGIME_OPTIONS, from('maritalRegime'))
      : '',

    profile_id_number: idNumber,
    // The profile page starts every client with "South Africa" here.
    profile_id_country: idNumber && pick(from('idCountry'), identity.countryOfIssue),
    profile_passport_number: passportNumber,
    profile_passport_country:
      passportNumber && pick(from('passportCountry'), passport.countryOfIssue),
    profile_tax_number: from('taxNumber'),
    profile_work_permit_number: from('workPermitNumber'),

    profile_email: pick(from('email'), client.email),
    profile_secondary_email: from('secondaryEmail'),
    // The profile page's phoneNumber is the nested cellphone.
    profile_phone_number: pick(
      flat.phoneNumber,
      flat.cellphone,
      nested.cellphone,
      nested.phoneNumber,
      contact.cellphone,
      contact.phone,
    ),
    profile_alternative_phone: from('alternativePhone'),
    profile_preferred_contact_method: answerLabel(
      CONTACT_METHOD_OPTIONS,
      from('preferredContactMethod'),
    ),
    profile_emergency_contact_name: from('emergencyContactName'),
    profile_emergency_contact_relationship: from('emergencyContactRelationship'),
    profile_emergency_contact_phone: from('emergencyContactPhone'),
    profile_emergency_contact_email: from('emergencyContactEmail'),

    profile_residential_address_line1: pick(from('residentialAddressLine1'), address.streetAddress),
    profile_residential_address_line2: from('residentialAddressLine2'),
    profile_residential_suburb: pick(from('residentialSuburb'), address.suburb),
    profile_residential_city: pick(from('residentialCity'), address.city),
    profile_residential_province: answerLabel(
      PROVINCE_OPTIONS,
      pick(from('residentialProvince'), address.province),
    ),
    profile_residential_postal_code: pick(from('residentialPostalCode'), address.postalCode),
    profile_residential_country: pick(from('residentialCountry'), address.country),
    profile_work_address_line1: from('workAddressLine1'),
    profile_work_address_line2: from('workAddressLine2'),
    profile_work_suburb: from('workSuburb'),
    profile_work_city: from('workCity'),
    profile_work_province: answerLabel(PROVINCE_OPTIONS, from('workProvince')),
    profile_work_postal_code: from('workPostalCode'),
    profile_work_country: from('workCountry'),

    profile_employment_status: answerLabel(EMPLOYMENT_STATUS_OPTIONS, working),
    profile_employer_name: pick(work.employerName, own('selfEmployedCompanyName')),
    profile_job_title: pick(work.jobTitle),
    profile_industry: pick(work.industry, own('selfEmployedIndustry')),
    profile_occupation: pick(work.jobTitle, own('selfEmployedDescription'), from('occupation')),

    profile_height: measure(stored('height'), from('heightUnit') || 'cm'),
    profile_weight: measure(stored('weight'), from('weightUnit') || 'kg'),
    profile_blood_type: from('bloodType'),
    profile_smoker_status: smoking ? SMOKING_LABELS[smoking] : '',
    // A stored "no" is no answer: until 2026-12 every approval put one there.
    profile_has_chronic_conditions: stored('hasChronicConditions') === true ? 'Yes' : '',

    profile_spouse_name: pick(from('spouseName'), spouse?.fullName),
    profile_number_of_dependents: pick(
      counted((person) => person.isFinanciallyDependent === true),
      asObj(flat._applicationMeta).numberOfDependants,
    ),
    profile_number_of_children: counted((person) => sameAnswer(person.relationship, 'child')),

    profile_bank_name: pick(account.customBankName, account.bankName),
    profile_account_number: pick(account.accountNumber),
    profile_account_type: answerLabel(BANK_ACCOUNT_TYPE_OPTIONS, account.accountType),
    profile_branch_code: pick(account.customBranchCode, account.branchCode),

    profile_risk_tolerance: riskCategory,
    profile_risk_category: riskCategory,
    profile_investment_experience: answerLabel(
      INVESTMENT_KNOWLEDGE_OPTIONS,
      asObj(stored('planningProfile')).investmentKnowledge,
    ),

    profile_gross_income: amount(income.grossMonthlyIncome),
    profile_net_income: amount(income.netMonthlyIncome),
    profile_gross_annual_income: amount(stored('grossAnnualIncome')),
    profile_net_annual_income: amount(stored('netAnnualIncome')),
    profile_monthly_expenses: amount(sum(entries('budgetExpenses'), 'amount')),
    profile_total_assets: amount(assets),
    profile_total_liabilities: amount(debts),
    profile_net_worth: assets || debts ? formatCurrency(assets - debts) : '',

    // For the address, the bank details and a table's cells: the picker has no key for these.
    profile_account_holder: pick(account.accountHolderName),
    profile_employment_country: from('employmentCountry'),
    profile_postal_address: sameAddress
      ? SAME_AS_HOME
      : [postal('postalAddressLine1'), postal('postalAddressLine2')].filter(Boolean).join(', '),
    profile_postal_city: postal('postalCity') || postal('postalSuburb'),
    profile_postal_code: postal('postalPostalCode'),
    profile_postal_country: postal('postalCountry'),
  };
}

/** The details a form can fill from a client's record, and so all that the builder offers. */
export const ON_THE_RECORD: ReadonlySet<string> = new Set(
  Object.keys(detailsOf({ id: '', firstName: '', lastName: '', email: '' })),
);

/** Every record key this client has a value for. */
export function recordValues(client: PickedClient): Record<string, string> {
  return Object.fromEntries(Object.entries(detailsOf(client)).filter(([, value]) => value));
}

/** Names for the same details that a table's cells, the address and the bank details use. */
export const OTHER_NAMES: Readonly<Record<string, string>> = {
  'personalInformation.title': 'profile_title',
  'personalInformation.firstName': 'profile_first_name',
  'personalInformation.middleName': 'profile_middle_name',
  'personalInformation.lastName': 'profile_last_name',
  'personalInformation.dateOfBirth': 'profile_date_of_birth',
  'personalInformation.idCountry': 'profile_id_country',
  'personalInformation.idNumber': 'profile_id_number',
  'personalInformation.passportCountry': 'profile_passport_country',
  'personalInformation.passportNumber': 'profile_passport_number',
  'personalInformation.taxNumber': 'profile_tax_number',
  'personalInformation.employmentCountry': 'profile_employment_country',
  'personalInformation.workPermitNumber': 'profile_work_permit_number',
  'personalInformation.nationality': 'profile_nationality',
  'personalInformation.gender': 'profile_gender',
  'personalInformation.maritalStatus': 'profile_marital_status',
  'personalInformation.maritalRegime': 'profile_marital_regime',
  'personalInformation.email': 'profile_email',
  'personalInformation.secondaryEmail': 'profile_secondary_email',
  'personalInformation.cellphone': 'profile_phone_number',
  'personalInformation.alternativePhone': 'profile_alternative_phone',
  'personalInformation.preferredContactMethod': 'profile_preferred_contact_method',
  'address.physicalLine1': 'profile_residential_address_line1',
  'address.physicalLine2': 'profile_residential_address_line2',
  'address.physicalSuburb': 'profile_residential_suburb',
  'address.physicalCity': 'profile_residential_city',
  'address.physicalProvince': 'profile_residential_province',
  'address.physicalCode': 'profile_residential_postal_code',
  'address.physicalCountry': 'profile_residential_country',
  'address.postal': 'profile_postal_address',
  'address.postalCity': 'profile_postal_city',
  'address.postalCode': 'profile_postal_code',
  'address.workLine1': 'profile_work_address_line1',
  'address.workLine2': 'profile_work_address_line2',
  'address.workSuburb': 'profile_work_suburb',
  'address.workCity': 'profile_work_city',
  'address.workProvince': 'profile_work_province',
  'address.workCode': 'profile_work_postal_code',
  'address.workCountry': 'profile_work_country',
  'employment.employerName': 'profile_employer_name',
  'employment.occupation': 'profile_occupation',
  'employment.status': 'profile_employment_status',
  'employment.grossIncome': 'profile_gross_income',
  'employment.netIncome': 'profile_net_income',
  'emergencyContact.name': 'profile_emergency_contact_name',
  'emergencyContact.relationship': 'profile_emergency_contact_relationship',
  'emergencyContact.phone': 'profile_emergency_contact_phone',
  'emergencyContact.email': 'profile_emergency_contact_email',
  'banking.bankName': 'profile_bank_name',
  'banking.accountNumber': 'profile_account_number',
  'banking.branchCode': 'profile_branch_code',
  'banking.accountType': 'profile_account_type',
  'banking.accountHolderName': 'profile_account_holder',
};
