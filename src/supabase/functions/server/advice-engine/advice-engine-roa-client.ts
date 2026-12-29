/**
 * The client in a Record of Advice
 * ================================
 *
 * One client for three readers: the snapshot that is kept with the record, the
 * pages about the client in the document, and the assistant that writes a
 * module together with the adviser.
 */
import {
  EMPLOYMENT_STATUS_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  RELATIONSHIP_OPTIONS,
  answerLabel,
  isSelfEmployed,
} from '../../../../shared/client-profile/profileAnswers.ts';
import { ageFromDateOfBirth, toAmount } from '../book-insights-core.ts';
import type { KvPolicy } from '../integrations-types.ts';
import { compact, policiesInWords } from '../vasco-client-record.ts';
import type {
  JsonRecord,
  RoAClientSnapshot,
  RoACompiledSection,
} from './advice-engine-roa-draft-types.ts';
import {
  asArray,
  asRecord,
  compactList,
  dayInWords,
  formatCurrency,
  linesFromPairs,
  readString,
} from './advice-engine-roa-utils.ts';

// ---------------------------------------------------------------------------
// What is kept with the record
// ---------------------------------------------------------------------------

const pick = (from: JsonRecord, fields: readonly string[]): JsonRecord =>
  Object.fromEntries(
    fields.filter((field) => from[field] !== undefined).map((field) => [field, from[field]]),
  );

const PERSONAL = [
  'title',
  'firstName',
  'middleName',
  'lastName',
  'dateOfBirth',
  'gender',
  'nationality',
  'idNumber',
  'passportNumber',
  'taxNumber',
  'maritalStatus',
  'maritalRegime',
];

const EMPLOYMENT = [
  'employmentStatus',
  'employers',
  'selfEmployedCompanyName',
  'selfEmployedIndustry',
  'selfEmployedDescription',
  'grossMonthlyIncome',
  'grossAnnualIncome',
  'netMonthlyIncome',
];

/**
 * The client's file under the four headings of a snapshot. `file` is the
 * complete one (`readClientFile`): the answers on it are the newest, those of
 * its `personalInformation` block can be the ones from the day of sign-up.
 */
export function clientDetails(
  file: JsonRecord,
): Pick<
  RoAClientSnapshot,
  'personalInformation' | 'contactInformation' | 'employmentInformation' | 'financialInformation'
> {
  const reach = {
    email: readString(file.email) || undefined,
    cellphone: readString(file.phoneNumber, file.phone) || undefined,
  };
  return {
    personalInformation: { ...pick(file, PERSONAL), ...reach },
    contactInformation: {
      ...reach,
      secondaryEmail: readString(file.secondaryEmail) || undefined,
      residentialAddress: {
        line1: file.residentialAddressLine1,
        line2: file.residentialAddressLine2,
        suburb: file.residentialSuburb,
        city: file.residentialCity,
        province: file.residentialProvince,
        postalCode: file.residentialPostalCode,
        country: file.residentialCountry,
      },
    },
    employmentInformation: {
      ...pick(file, EMPLOYMENT),
    },
    financialInformation: {
      grossIncome: file.grossIncome,
      netIncome: file.netIncome,
      goals: readString(asRecord(file._applicationMeta).financialGoals) || undefined,
      riskAssessment: file.riskAssessment,
    },
  };
}

// ---------------------------------------------------------------------------
// What the document says
// ---------------------------------------------------------------------------

/** The first amount on file; nothing for a 0, which is how an unanswered one is stored. */
function amountOf(...values: unknown[]): string {
  const amount = values.map(toAmount).find((value) => value > 0);
  return amount === undefined ? '' : formatCurrency(amount);
}

const inOneLine = (...parts: unknown[]) =>
  compactList(parts.map((part) => readString(part))).join(', ');

/** An address as it stands on an envelope, in one line. */
export function postalLine(address: unknown): string {
  const { line1, line2, suburb, city, province, postalCode, country } = asRecord(address);
  const inWords = answerLabel(PROVINCE_OPTIONS, province);
  return inOneLine(line1, line2, suburb, city, inWords, postalCode, country);
}

/** What the client does for a living, and where: "Teacher, Made-Up School". */
export function occupationOf(employment: JsonRecord): string {
  const employers = asArray(employment.employers).map(asRecord);
  const job = employers.find(({ isPrimary }) => isPrimary === true) ?? employers[0] ?? {};
  const employed = inOneLine(job.jobTitle, job.employerName);
  const own = inOneLine(
    readString(employment.selfEmployedDescription, employment.selfEmployedIndustry),
    employment.selfEmployedCompanyName,
  );
  return isSelfEmployed(employment.employmentStatus) ? own || employed : employed || own;
}

/** The result of the client's risk assessment, once there is one. */
export function riskCategoryOf(client: RoAClientSnapshot): string {
  const risk = asRecord(client.riskProfile);
  const assessed = asRecord(asRecord(client.financialInformation).riskAssessment);
  return readString(risk.riskCategory, risk.category, risk.profile, assessed.riskCategory);
}

/** The pages about the client. */
export function clientSections(client: RoAClientSnapshot | undefined): RoACompiledSection[] {
  if (!client) {
    return [
      {
        id: 'client_profile_summary',
        title: 'Client Profile Summary',
        content: 'No client profile snapshot is attached to this RoA.',
      },
    ];
  }

  const personal = asRecord(client.personalInformation);
  const contact = asRecord(client.contactInformation);
  const employment = asRecord(client.employmentInformation);
  const financial = asRecord(client.financialInformation);

  return [
    {
      id: 'client_personal_details',
      title: 'Personal And Contact Details',
      content: linesFromPairs([
        ['Client', client.displayName],
        ['ID or passport', readString(personal.idNumber, personal.passportNumber)],
        ['Date of birth', dayInWords(personal.dateOfBirth)],
        ['Nationality', readString(personal.nationality)],
        ['Marital status', answerLabel(MARITAL_STATUS_OPTIONS, personal.maritalStatus)],
        ['Email', readString(contact.email, personal.email)],
        ['Cellphone', readString(contact.cellphone, personal.cellphone)],
        ['Residential address', postalLine(contact.residentialAddress)],
      ]),
    },
    {
      id: 'client_family_employment',
      title: 'Family, Employment And Income',
      content: linesFromPairs([
        [
          'Family members or dependants',
          client.familyMembers.length > 0
            ? `${client.familyMembers.length} recorded`
            : 'None recorded',
        ],
        ['Employment status', answerLabel(EMPLOYMENT_STATUS_OPTIONS, employment.employmentStatus)],
        ['Occupation or employer', occupationOf(employment)],
        ['Gross monthly income', amountOf(employment.grossMonthlyIncome, financial.grossIncome)],
        ['Net monthly income', amountOf(employment.netMonthlyIncome, financial.netIncome)],
      ]),
    },
    {
      id: 'client_financial_position',
      title: 'Financial Position Snapshot',
      content: linesFromPairs([
        ['Assets recorded', client.assets.length],
        ['Liabilities recorded', client.liabilities.length],
        ['Policies recorded', client.policies.length],
        ['Risk profile', riskCategoryOf(client)],
        ['Goals or objectives', financial.goals],
      ]),
    },
  ];
}

// ---------------------------------------------------------------------------
// What the assistant is told
// ---------------------------------------------------------------------------

const rows = (list: unknown[], fields: readonly string[]) =>
  list.map((entry) => pick(asRecord(entry), fields));

/**
 * The client as the assistant reads them, chosen field by field: an advice text
 * needs no identity or tax number, no bank account and no address, and the
 * document prints those itself. Every figure of a policy carries its name, so
 * nobody has to guess whether "rp_2" is cover or a premium.
 */
export async function clientForAssistant(client: RoAClientSnapshot): Promise<string> {
  const personal = asRecord(client.personalInformation);
  const employment = asRecord(client.employmentInformation);
  const financial = asRecord(client.financialInformation);
  const ageOf = (dateOfBirth: unknown) =>
    ageFromDateOfBirth(readString(dateOfBirth), new Date()) ?? undefined;

  const told = {
    name: client.displayName,
    ...pick(personal, ['title', 'gender', 'nationality']),
    age: ageOf(personal.dateOfBirth),
    maritalStatus: answerLabel(MARITAL_STATUS_OPTIONS, personal.maritalStatus),
    maritalRegime: answerLabel(MARITAL_REGIME_OPTIONS, personal.maritalRegime),
    employmentStatus: answerLabel(EMPLOYMENT_STATUS_OPTIONS, employment.employmentStatus),
    occupation: occupationOf(employment),
    grossMonthlyIncome: amountOf(employment.grossMonthlyIncome, financial.grossIncome),
    netMonthlyIncome: amountOf(employment.netMonthlyIncome, financial.netIncome),
    goals: financial.goals,
    riskProfile: riskCategoryOf(client),
    family: client.familyMembers.map(asRecord).map((member) => ({
      name: member.fullName,
      relationship: answerLabel(RELATIONSHIP_OPTIONS, member.relationship),
      age: ageOf(member.dateOfBirth),
      financiallyDependent: member.isFinanciallyDependent,
    })),
    assets: rows(client.assets, [
      'name',
      'type',
      'description',
      'value',
      'ownershipType',
      'provider',
    ]),
    liabilities: rows(client.liabilities, [
      'name',
      'type',
      'description',
      'provider',
      'outstandingBalance',
      'monthlyPayment',
      'interestRate',
    ]),
    policies:
      client.policies.length > 0
        ? await policiesInWords(client.policies as KvPolicy[], 'staff', Infinity)
        : 'None on file.',
  };
  return [
    JSON.stringify(compact(told), null, 2),
    'Identity and tax numbers, bank accounts and contact details are withheld on purpose: the document prints them itself. Do not ask for them.',
  ].join('\n');
}
