import {
  type AnswerOption,
  EMPLOYMENT_STATUS_OPTIONS as EMPLOYMENT_STATUSES,
  GENDER_OPTIONS as GENDERS,
  MARITAL_STATUS_OPTIONS as MARITAL_STATUSES,
} from '@/shared/client-profile';

const words = (options: readonly AnswerOption[]) => options.map((option) => option.label);

export const MARITAL_STATUS_OPTIONS = words(MARITAL_STATUSES);
export const EMPLOYMENT_STATUS_OPTIONS = words(EMPLOYMENT_STATUSES);
export const GENDER_OPTIONS = words(GENDERS);

// No "Other" here or among the occupations: nobody's record says "Other", so a
// rule on it would find nobody.
export const COUNTRY_OPTIONS = [
  'South Africa',
  'United Kingdom',
  'United States',
  'Australia',
  'Canada',
  'New Zealand',
  'Ireland',
  'Germany',
  'France',
  'Netherlands',
  'Switzerland',
];

// Common occupations for filtering, looked up in the client's job title
export const OCCUPATION_OPTIONS = [
  'Doctor',
  'Lawyer',
  'Engineer',
  'Teacher',
  'Business Owner',
  'Executive',
  'Manager',
  'Consultant',
  'Accountant',
  'IT Professional',
  'Sales Professional',
  'Healthcare Professional',
  'Tradesperson',
  'Artist/Creative',
  'Retired',
];
