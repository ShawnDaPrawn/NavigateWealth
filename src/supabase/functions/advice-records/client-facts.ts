/**
 * The client in a Record of Advice, read from their file: who they are, their
 * situation in short lines, and what they have on the policy register.
 *
 * What is not on file stays as a line without a value. That is a gap the
 * adviser can fill here, in the record, without opening the client's file.
 *
 * @module advice-records/client-facts
 */
import type { ExistingProduct, Line, RecordPerson } from '../../../shared/advice-records/record.ts';
import {
  EMPLOYMENT_STATUS_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  RELATIONSHIP_OPTIONS,
  answerLabel,
  isMarried,
  isSelfEmployed,
} from '../../../shared/client-profile/profileAnswers.ts';
import { formatRand } from '../../../shared/formatting/format.ts';
import { buildPolicySummary, type PolicySummaryInput } from '../reports/policy-summary-model.ts';
import { ageFromDateOfBirth, toAmount } from '../server/book-insights-core.ts';
import { resolveClientFirstName, resolveClientFullName } from '../server/client-display-name.ts';
import { resolveContactEmail } from '../server/client-email-identity.ts';

type Row = Record<string, unknown>;

const words = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
const row = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.map(row) : []);
const joined = (...parts: unknown[]) => parts.map(words).filter(Boolean).join(', ');

function work(file: Row): string {
  const employers = rows(file.employers);
  const job = employers.find(({ isPrimary }) => isPrimary === true) ?? employers[0] ?? {};
  const employed = joined(job.jobTitle, job.employerName);
  const own = joined(
    words(file.selfEmployedDescription) || file.selfEmployedIndustry,
    file.selfEmployedCompanyName,
  );
  const named = isSelfEmployed(file.employmentStatus) ? own || employed : employed || own;
  return joined(answerLabel(EMPLOYMENT_STATUS_OPTIONS, file.employmentStatus), named);
}

/** A 0 is how an income nobody filled in is stored, so it counts as not known. */
function monthly(...amounts: unknown[]): string {
  const amount = amounts.map(toAmount).find((value) => value > 0);
  return amount === undefined ? '' : `${formatRand(amount)} a month`;
}

const total = (entries: Row[], field: string): string => {
  const sum = entries.reduce((all, entry) => all + toAmount(entry[field]), 0);
  return sum > 0 ? formatRand(sum) : '';
};

function dependants(file: Row, now: Date): string {
  return rows(file.familyMembers)
    .filter((member) => member.isFinanciallyDependent === true)
    .map((member) => {
      const age = ageFromDateOfBirth(words(member.dateOfBirth), now);
      return [
        answerLabel(RELATIONSHIP_OPTIONS, member.relationship) || 'Dependant',
        age === null ? '' : String(age),
      ]
        .filter(Boolean)
        .join(', ');
    })
    .join('; ');
}

function factsOf(file: Row, now: Date): Line[] {
  const age = ageFromDateOfBirth(words(file.dateOfBirth), now);
  const status = answerLabel(MARITAL_STATUS_OPTIONS, file.maritalStatus);
  const regime = isMarried(file.maritalStatus)
    ? answerLabel(MARITAL_REGIME_OPTIONS, file.maritalRegime)
    : '';
  return [
    { label: 'Age', value: age === null ? '' : String(age) },
    { label: 'Marital status', value: joined(status, regime) },
    { label: 'Dependants', value: dependants(file, now) },
    { label: 'Work', value: work(file) },
    { label: 'Income before tax', value: monthly(file.grossMonthlyIncome, file.grossIncome) },
    { label: 'Income after tax', value: monthly(file.netMonthlyIncome, file.netIncome) },
    { label: 'Assets', value: total(rows(file.assets), 'value') },
    { label: 'Debts', value: total(rows(file.liabilities), 'outstandingBalance') },
  ];
}

function identityOf(file: Row): Line[] {
  const idNumber = words(file.idNumber);
  return [
    idNumber
      ? { label: 'ID number', value: idNumber }
      : { label: 'Passport number', value: words(file.passportNumber) },
    { label: 'Email', value: resolveContactEmail(words(file.email), file) },
    { label: 'Cellphone', value: words(file.phoneNumber) || words(file.phone) },
    {
      label: 'Address',
      value: joined(
        ...[file.residentialAddressLine1, file.residentialAddressLine2],
        ...[file.residentialSuburb, file.residentialCity],
        ...[answerLabel(PROVINCE_OPTIONS, file.residentialProvince), file.residentialPostalCode],
      ),
    },
  ].filter(({ value }) => value);
}

const VALUE_OF = { life: ' life cover', value: '', maturity: ' at maturity' } as const;

function productsOf(input: PolicySummaryInput | null): ExistingProduct[] {
  if (!input) return [];
  return buildPolicySummary(input).policies.map((policy) => ({
    type: policy.section,
    product: joined(policy.provider, policy.product),
    number: policy.policyNumber,
    value: policy.coverOrValue
      ? `${formatRand(policy.coverOrValue.amount)}${VALUE_OF[policy.coverOrValue.kind]}`
      : '',
    premium: policy.premium === null ? '' : formatRand(policy.premium),
  }));
}

export function personFromFile(
  clientId: string,
  file: Row,
  policies: PolicySummaryInput | null,
  now: Date,
): RecordPerson {
  return {
    clientId,
    name: resolveClientFullName(file, null, 'Client'),
    firstName: resolveClientFirstName(file, null),
    identity: identityOf(file),
    facts: factsOf(file, now),
    products: productsOf(policies),
  };
}

/**
 * A draft's client as the file has them today. The adviser's own facts stay:
 * only a line that is still empty takes what the file has since learnt.
 */
export function personNow(kept: RecordPerson, fresh: RecordPerson): RecordPerson {
  const known = new Map(fresh.facts.map(({ label, value }) => [label, value]));
  return {
    ...fresh,
    facts: kept.facts.map(({ label, value }) => ({
      label,
      value: value.trim() ? value : (known.get(label) ?? ''),
    })),
  };
}
