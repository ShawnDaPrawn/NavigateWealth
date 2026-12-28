/** What each page of the client application needs, and the page the form opens at. */
import { describe, expect, it } from 'vitest';
import { applicationStepErrors, firstOpenStep } from '../steps';
import { answersUntil, completeAnswers } from './completeAnswers';

/** A complete application, to spoil one answer of. */
const valid = () => ({
  ...completeAnswers,
  industryOther: '',
  selfEmployedIndustry: '',
  selfEmployedDescription: '',
  otherReason: '',
  idType: 'sa_id' as string,
});

describe('page 1, identity', () => {
  it('passes a complete identity step', () => {
    expect(applicationStepErrors(1, valid())).toEqual([]);
  });

  it('flags missing required identity fields', () => {
    const d = valid();
    d.firstName = '';
    d.dateOfBirth = '';
    const errs = applicationStepErrors(1, d);
    expect(errs).toContain('First name is required');
    expect(errs).toContain('Date of birth is required');
  });

  it('rejects an SA ID that is not 13 digits', () => {
    const d = valid();
    d.idNumber = '123';
    expect(applicationStepErrors(1, d)).toContain('SA ID number must be exactly 13 digits');
  });

  it('requires a marital regime for married applicants', () => {
    const d = valid();
    d.maritalStatus = 'Married';
    d.maritalRegime = '';
    expect(applicationStepErrors(1, d)).toContain('Please select your marital regime');
  });
});

describe('page 2, contact and address', () => {
  it('passes a complete contact step', () => {
    expect(applicationStepErrors(2, valid())).toEqual([]);
  });

  it('rejects an invalid email', () => {
    const d = valid();
    d.emailAddress = 'not-an-email';
    expect(applicationStepErrors(2, d)).toContain('Please enter a valid email address');
  });

  it('flags a missing city', () => {
    const d = valid();
    d.residentialCity = '   ';
    expect(applicationStepErrors(2, d)).toContain('City is required');
  });
});

describe('page 3, employment', () => {
  it('passes an employed applicant with full details', () => {
    expect(applicationStepErrors(3, valid())).toEqual([]);
  });

  it('requires job + employer + industry when employed', () => {
    const d = valid();
    d.jobTitle = '';
    d.employerName = '';
    const errs = applicationStepErrors(3, d);
    expect(errs).toContain('Job title is required');
    expect(errs).toContain('Employer name is required');
  });

  it('requires the "Other" industry to be specified', () => {
    const d = valid();
    d.industry = 'Other';
    d.industryOther = '';
    expect(applicationStepErrors(3, d)).toContain('Please specify your industry');
  });

  it('requires industry + description when self-employed', () => {
    const d = valid();
    d.employmentStatus = 'self-employed';
    d.selfEmployedIndustry = '';
    d.selfEmployedDescription = '';
    const errs = applicationStepErrors(3, d);
    expect(errs).toContain('Industry is required');
    expect(errs).toContain('Business description is required');
  });
});

describe('page 4, services', () => {
  it('passes when a service and urgency are selected', () => {
    expect(applicationStepErrors(4, valid())).toEqual([]);
  });

  it('requires at least one service', () => {
    const d = valid();
    d.accountReasons = [];
    expect(applicationStepErrors(4, d)).toContain(
      'Please select at least one service you are interested in',
    );
  });

  it('requires the "Other" reason to be specified', () => {
    const d = valid();
    d.accountReasons = ['Other'];
    d.otherReason = '';
    expect(applicationStepErrors(4, d)).toContain('Please specify your reason');
  });
});

describe('page 5, consent and signature', () => {
  it('passes when all consents are given and the signature matches', () => {
    expect(applicationStepErrors(5, valid())).toEqual([]);
  });

  it('requires every consent acknowledgement', () => {
    const d = valid();
    d.termsAccepted = false;
    d.popiaConsent = false;
    const errs = applicationStepErrors(5, d);
    expect(errs).toContain('You must accept the Terms and Conditions');
    expect(errs).toContain('You must provide POPIA consent');
  });

  it('requires the signature to match the full legal name', () => {
    const d = valid();
    d.signatureFullName = 'Johnny Doe';
    expect(applicationStepErrors(5, d)).toContain(
      'Your signature must exactly match your full name: John Doe',
    );
  });
});

describe('answers that are not on file', () => {
  it('asks for them, and does not break on them', () => {
    expect(applicationStepErrors(1, {})).toContain('First name is required');
    expect(applicationStepErrors(2, { emailAddress: null })).toContain('Email address is required');
    expect(applicationStepErrors(3, {})).toEqual(['Please select your employment status']);
    expect(applicationStepErrors(4, {})).toHaveLength(2);
    expect(applicationStepErrors(5, {})).toHaveLength(5);
  });

  it('reads the services of an imported client, which are one text', () => {
    const d = { ...completeAnswers, accountReasons: 'Medical Aid; Tax Planning' };
    expect(applicationStepErrors(4, d)).toEqual([]);
  });

  it('counts only a real "yes" as consent', () => {
    const d = { ...completeAnswers, termsAccepted: 'false' };
    expect(applicationStepErrors(5, d)).toEqual(['You must accept the Terms and Conditions']);
  });

  it('does not mind a space too many in the name', () => {
    const d = { ...completeAnswers, firstName: 'John ', signatureFullName: ' john  doe ' };
    expect(applicationStepErrors(5, d)).toEqual([]);
  });
});

describe('the page the form opens at', () => {
  it('is the first one for somebody who has just signed up', () => {
    const signedUp = {
      firstName: 'John',
      lastName: 'Doe',
      emailAddress: 'john@example.test',
      cellphoneNumber: '+27821234567',
      accountType: 'Personal Client',
    };
    expect(firstOpenStep(signedUp)).toBe(1);
  });

  it.each([1, 2, 3, 4, 5] as const)('is page %i when the answers end before it', (step) => {
    expect(firstOpenStep(answersUntil(step))).toBe(step);
  });

  it('is the last one when nothing is missing', () => {
    expect(firstOpenStep(completeAnswers)).toBe(5);
  });
});
