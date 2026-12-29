import { answerLabel } from '../client-profile/profileAnswers.ts';
import { answerList } from '../client-profile/answerList.ts';

/**
 * The words for what an application stores as a code. The form a client fills
 * in, the Applications page and the spreadsheets of Reporting take them from
 * here, so that a report says what the screen says.
 */

/** Where an application stands. */
export const APPLICATION_STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'invited', label: 'Invited' },
  { value: 'submitted', label: 'Pending review' },
  { value: 'approved', label: 'Approved' },
  { value: 'declined', label: 'Rejected' },
];

/** Where the client's account stands because of it (`accountStatus` on the profile). */
const ACCOUNT_STATUS_OPTIONS = [
  { value: 'no_application', label: 'No application yet' },
  { value: 'application_in_progress', label: 'Application in progress' },
  { value: 'submitted_for_review', label: 'Pending review' },
  { value: 'approved', label: 'Approved' },
  { value: 'declined', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'closed', label: 'Closed' },
];

/** How soon somebody wants advice. */
export const URGENCY_OPTIONS = [
  { value: 'immediately', label: 'Immediately', description: 'I need to get started right away' },
  { value: 'within_1_month', label: 'Within 1 month', description: "I'd like to begin soon" },
  { value: 'within_3_months', label: 'Within 3 months', description: "I'm planning ahead" },
  { value: 'exploring', label: 'Just exploring', description: 'I want to understand my options' },
];

export const applicationStatusLabel = (status: unknown): string =>
  answerLabel(APPLICATION_STATUS_OPTIONS, status);

export const accountStatusLabel = (status: unknown): string =>
  answerLabel(ACCOUNT_STATUS_OPTIONS, status);

export const urgencyLabel = (urgency: unknown): string => answerLabel(URGENCY_OPTIONS, urgency);

/** The services somebody asked for, with what they typed beside "Other". */
export function requestedServices(answers: Record<string, unknown>): string[] {
  const other = String(answers.otherReason ?? '').trim();
  return answerList(answers.accountReasons).map((service) =>
    service === 'Other' && other ? `Other: ${other}` : service,
  );
}
