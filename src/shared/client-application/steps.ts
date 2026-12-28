/**
 * The client application, page by page: what each of its five pages needs
 * before the next one opens, and the page a returning client goes on from.
 *
 * The form asks here, and so does the server before it accepts an application.
 * Someone who has just signed up has a name, an email address and a number on
 * file and nothing else: they start on the first page, which asks for the
 * identity number, and not on the third.
 */
import { answerList } from '../client-profile/answerList.ts';

export const APPLICATION_STEPS = 5;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is still missing on one page, in the words the form shows. */
export function applicationStepErrors(step: number, application: object): string[] {
  const answers = application as Record<string, unknown>;
  const text = (field: string) => {
    const value = answers[field];
    return typeof value === 'string' ? value.trim() : '';
  };
  const errors: string[] = [];
  const need = (field: string, message: string) => {
    if (!text(field)) errors.push(message);
  };

  switch (step) {
    case 1: {
      need('title', 'Please select a title');
      need('firstName', 'First name is required');
      need('lastName', 'Last name is required');
      need('dateOfBirth', 'Date of birth is required');
      need('gender', 'Please select your gender');
      need('nationality', 'Nationality is required');
      need('idType', 'Please select an identification type');
      if (text('idType')) need('idNumber', 'ID / Passport number is required');
      if (text('idType') === 'sa_id' && text('idNumber') && !/^\d{13}$/.test(text('idNumber'))) {
        errors.push('SA ID number must be exactly 13 digits');
      }
      need('maritalStatus', 'Please select your marital status');
      if (['Married', 'Life Partner'].includes(text('maritalStatus'))) {
        need('maritalRegime', 'Please select your marital regime');
      }
      break;
    }

    case 2:
      need('emailAddress', 'Email address is required');
      if (text('emailAddress') && !EMAIL.test(text('emailAddress'))) {
        errors.push('Please enter a valid email address');
      }
      need('cellphoneNumber', 'Cellphone number is required');
      need('residentialAddressLine1', 'Residential address is required');
      need('residentialCity', 'City is required');
      need('residentialProvince', 'State / Province / Region is required');
      need('residentialPostalCode', 'Postal / ZIP code is required');
      need('residentialCountry', 'Country is required');
      break;

    case 3: {
      const status = text('employmentStatus');
      need('employmentStatus', 'Please select your employment status');
      if (status === 'employed' || status === 'contract') {
        need('jobTitle', 'Job title is required');
        need('employerName', 'Employer name is required');
        need('industry', 'Industry is required');
        if (text('industry') === 'Other') need('industryOther', 'Please specify your industry');
      }
      if (status === 'self-employed') {
        need('selfEmployedIndustry', 'Industry is required');
        if (text('selfEmployedIndustry') === 'Other') {
          need('selfEmployedIndustryOther', 'Please specify your industry');
        }
        need('selfEmployedDescription', 'Business description is required');
      }
      break;
    }

    case 4: {
      const reasons = answerList(answers.accountReasons);
      if (reasons.length === 0) {
        errors.push('Please select at least one service you are interested in');
      }
      if (reasons.includes('Other')) need('otherReason', 'Please specify your reason');
      need('urgency', 'Please indicate how soon you would like to get started');
      break;
    }

    case 5: {
      const agreed = (field: string, message: string) => {
        if (answers[field] !== true) errors.push(message);
      };
      agreed('termsAccepted', 'You must accept the Terms and Conditions');
      agreed('popiaConsent', 'You must provide POPIA consent');
      agreed('disclosureAcknowledged', 'You must acknowledge the disclosure statement');
      agreed('faisAcknowledged', 'You must acknowledge the FAIS disclosure');
      need('signatureFullName', 'Please type your full name as a digital signature');

      // The full legal name, without the title. A space too many in one of the
      // names cannot be seen, so it does not count.
      const plain = (name: string) => name.replace(/\s+/g, ' ').trim();
      const name = plain(`${text('firstName')} ${text('middleName')} ${text('lastName')}`);
      const signature = plain(text('signatureFullName'));
      if (signature && signature.toLowerCase() !== name.toLowerCase()) {
        errors.push(`Your signature must exactly match your full name: ${name}`);
      }
      break;
    }
  }

  return errors;
}

/** The first page that still needs an answer: where the form opens. The last one when none does. */
export function firstOpenStep(application: object): number {
  for (let step = 1; step < APPLICATION_STEPS; step += 1) {
    if (applicationStepErrors(step, application).length > 0) return step;
  }
  return APPLICATION_STEPS;
}
