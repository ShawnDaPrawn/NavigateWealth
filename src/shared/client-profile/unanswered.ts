/**
 * Telling what a client said from what our own forms filled in.
 *
 * Until 2026-12 both profile pages opened with an answer to questions nobody
 * had been asked: Single, Employed, South African, contact by email, living in
 * South Africa, never smoked. Staff read them as facts, the first save of
 * anything else on the page stored them, and the FICA risk report took the
 * nationality from there. The pages start with these questions open now. On
 * records saved before that, the values below may still be the form's.
 */

/** What the forms and the sign-up put in by themselves, by field. */
const FILLED_IN: Record<string, string> = {
  nationality: 'South Africa',
  maritalStatus: 'single',
  preferredContactMethod: 'email',
  residentialCountry: 'South Africa',
  employmentStatus: 'employed',
};

/** Whether a stored value surely says something about the client. */
export function isAnswer(field: string, value: unknown): boolean {
  return value != null && value !== '' && value !== FILLED_IN[field];
}

export type SmokingAnswer = 'never' | 'former' | 'current';

export const SMOKING_LABELS: Record<SmokingAnswer, string> = {
  never: 'Never smoked',
  former: 'Former smoker',
  current: 'Current smoker',
};

/**
 * What a record says about smoking, or undefined while nobody has answered.
 *
 * `smokerStatus: false` by itself is no answer: until 2026-12 it was stored for
 * everybody whose application was approved. Whoever says that they never smoked
 * has `formerSmoker: false` beside it.
 */
export function smokingAnswer(record: object): SmokingAnswer | undefined {
  const { smokerStatus, formerSmoker } = record as {
    smokerStatus?: unknown;
    formerSmoker?: unknown;
  };
  if (smokerStatus === true) return 'current';
  if (formerSmoker === true) return 'former';
  return smokerStatus === false && formerSmoker === false ? 'never' : undefined;
}

/** A stored yes or no as a question shows it: '' while nobody has answered. */
export function yesOrNo(value: unknown): '' | 'yes' | 'no' {
  return value === true ? 'yes' : value === false ? 'no' : '';
}

const ADDRESS_PARTS = [
  'AddressLine1',
  'AddressLine2',
  'Suburb',
  'City',
  'Province',
  'PostalCode',
] as const;

/**
 * The country that goes with the first part of an address somebody enters:
 * South Africa, where most clients live. It is filled in only then, in a field
 * they see and can change, and never for a client who gave no address.
 */
export function countryOfNewAddress(
  profile: object,
  field: string,
  value: unknown,
): { residentialCountry?: string; workCountry?: string } {
  const stored = profile as Readonly<Record<string, unknown>>;
  const kind = (['residential', 'work'] as const).find((name) =>
    ADDRESS_PARTS.some((part) => field === `${name}${part}`),
  );
  if (!kind || !value || stored[`${kind}Country`]) return {};
  if (ADDRESS_PARTS.some((part) => stored[`${kind}${part}`])) return {};
  return { [`${kind}Country`]: 'South Africa' };
}
