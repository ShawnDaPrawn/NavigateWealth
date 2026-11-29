/**
 * The common answers offered when a risk report asks why the relationship
 * exists and where the money comes from (FICA s21A). Each field also takes the
 * adviser's own words.
 */
import {
  SOURCE_OF_FUNDS_OPTIONS,
  SOURCE_OF_WEALTH_OPTIONS,
  type RelationshipDetails,
  type SubjectRecord,
} from '../../../../../../shared/compliance';

export const PURPOSE_OPTIONS = [
  'Retirement planning',
  'Investment and savings',
  'Life, disability and income cover',
  'Medical aid and gap cover',
  'Estate planning and wills',
  'Short-term insurance',
  'Employee benefits',
  'Full financial plan',
] as const;

const withoutOther = (options: ReadonlyArray<{ value: string; label: string }>) =>
  options.filter((o) => o.value !== 'other').map((o) => o.label);

export const FUNDS_OPTIONS: readonly string[] = withoutOther(SOURCE_OF_FUNDS_OPTIONS);

/** Where a company's or trust's money usually comes from. */
export const ENTITY_FUNDS_OPTIONS: readonly string[] = [
  'Trading income',
  'Sale of business or trust assets',
  'Capital or loans from shareholders or members',
  'Donation or loan from the founder',
  'Income from investments or property',
  'Funds from a related entity or the group',
  'Inheritance paid to the trust',
];
export const ENTITY_WEALTH_OPTIONS: readonly string[] = [
  'Retained profits from trading',
  'Capital contributed by the owners',
  'Assets donated or sold to the trust by the founder',
  'Sale of a business or property',
  'Inheritance',
  'Investment growth',
];
export const WEALTH_OPTIONS: readonly string[] = withoutOther(SOURCE_OF_WEALTH_OPTIONS);

/**
 * What the client declared in the portal for one heading, in readable words.
 * `declared` holds lines such as "Source of funds: salary, savings".
 */
export function declaredSource(
  declared: readonly string[] | undefined,
  heading: 'Source of funds' | 'Source of wealth',
): string {
  const line = declared?.find((l) => l.startsWith(heading + ':'));
  if (!line) return '';
  const options =
    heading === 'Source of funds' ? SOURCE_OF_FUNDS_OPTIONS : SOURCE_OF_WEALTH_OPTIONS;
  return line
    .slice(heading.length + 1)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => options.find((o) => o.value === part)?.label ?? part)
    .join(', ');
}

/**
 * What can be carried into a new report from the person's standing record:
 * only the fields the report has not filled in yet.
 */
export function prefillFromRecord(
  relationship: RelationshipDetails,
  record: Pick<SubjectRecord, 'purpose' | 'expectedPayments' | 'expectedValue'> | null | undefined,
): Partial<RelationshipDetails> {
  if (!record) return {};
  const patch: Partial<RelationshipDetails> = {};
  for (const key of ['purpose', 'expectedPayments', 'expectedValue'] as const) {
    if (!relationship[key].trim() && record[key].trim()) patch[key] = record[key].trim();
  }
  return patch;
}
