/**
 * Option lists for the application review dialog's selects.
 *
 * Split out of shared.tsx so that file exports components only: a module that
 * mixes component and non-component exports defeats React Fast Refresh, which
 * is what react-refresh/only-export-components warns about.
 *
 * They are the lists of the client's record. An application stores the words
 * people read, except for the employment status, which it stores as a code.
 */
import {
  CONTACT_METHOD_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  TITLE_OPTIONS,
  type AnswerOption,
} from '../../../../../../shared/client-profile';

const words = (options: readonly AnswerOption[]) => options.map((option) => option.label);

export const TITLES = words(TITLE_OPTIONS);
export const GENDERS = words(GENDER_OPTIONS);
export const MARITAL_STATUSES = words(MARITAL_STATUS_OPTIONS);
/** The application form does not ask about a customary marriage. */
export const MARITAL_REGIMES = words(
  MARITAL_REGIME_OPTIONS.filter((option) => option.value !== 'customary-marriage'),
);
export const PROVINCES = words(PROVINCE_OPTIONS);
export const CONTACT_METHODS = words(CONTACT_METHOD_OPTIONS);
export const EMPLOYMENT_STATUSES = [...EMPLOYMENT_STATUS_OPTIONS];
