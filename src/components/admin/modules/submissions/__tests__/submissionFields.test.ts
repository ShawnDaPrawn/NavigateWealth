import { expect, it } from 'vitest';
import { submissionFields } from '../submissionFields';
import type { Submission } from '../types';

const fields = (submission: Partial<Submission>, options?: { inDownload: boolean }) =>
  submissionFields(
    { type: 'contact', sourceChannel: 'website_form', payload: {}, ...submission } as Submission,
    options,
  ).map(({ label, value }) => `${label}: ${value}`);

const signUp: Partial<Submission> = {
  type: 'client_signup',
  payload: {
    userId: 'u',
    applicationId: 'a',
    applicationNumber: 'APP-1',
    accountType: 'Personal',
    applicationStatus: 'draft',
    cellphone: '082',
    signupTimestamp: '2026-12-18T07:05:00Z',
  },
};

it.each<[string, Partial<Submission>, string[]]>([
  [
    'a contact form, with what they wrote last and what they left out left out',
    {
      payload: {
        message: 'Good morning.\n\nPlease call.',
        service: 'retirement-planning',
        clientType: 'existing-client',
        company: '',
        phone: '082 555 0187',
        contactFormId: 'c-1',
      },
    },
    [
      'Service: Retirement planning',
      'Client type: Existing client',
      'Message: Good morning.\n\nPlease call.',
    ],
  ],
  [
    'a booking, with its date in words',
    {
      type: 'consultation',
      payload: {
        meetingType: 'video_call',
        preferredDate: '2027-01-08',
        preferredTime: '10:00',
        additionalNotes: '',
        consultationId: 'x',
      },
    },
    ['Meeting: Video call', 'Preferred date: 8 Jan 2027', 'Preferred time: 10:00'],
  ],
  [
    'a change request, in words and not in codes',
    {
      type: 'change_request',
      sourceChannel: 'client_portal',
      payload: {
        clientId: 'c',
        holdingId: 'h',
        changeType: 'bank_details',
        changeTypeLabel: 'New bank details',
        service: 'investments-guaranteed',
        serviceLabel: 'Guaranteed investments',
        policyNumber: 'AG-1',
        changeSummary: 'A new account',
        currentStatus: 'Active',
      },
    },
    [
      'Change: New bank details',
      'Service: Guaranteed investments',
      'Policy number: AG-1',
      'Current status: Active',
      'About the change: A new account',
    ],
  ],
  [
    'a hand-off from Ask Vasco, by its topic',
    {
      sourceChannel: 'ask_vasco',
      payload: { service: 'Retiring at 60', clientType: 'Ask Vasco', message: 'Can I?' },
    },
    ['Topic: Retiring at 60', 'Message: Can I?'],
  ],
  [
    'a quote, whose answers have headings of their own, with its service said once',
    {
      type: 'quote',
      payload: {
        service: 'medical-aid',
        productName: 'Medical Aid',
        stage: 'full',
        productDetails: { province: 'Gauteng' },
      },
    },
    ['Product: Medical Aid', 'Form: Full quote'],
  ],
  [
    'a quote for something its service does not say',
    {
      type: 'quote',
      payload: { service: 'estate-planning', productName: 'Will drafting', stage: 'initial' },
    },
    ['Service: Estate planning', 'Product: Will drafting', 'Form: First step only'],
  ],
  ['a sign-up, whose application is shown beside it', signUp, []],
  [
    'a form nobody has written yet',
    { payload: { sentAt: '2026-12-18T07:05:00Z', monthlyIncome: 5, extra: { deep: 'x' } } },
    ['Sent at: 18 Dec 2026 at 07:05', 'Monthly income: 5', 'Deep: x'],
  ],
  [
    'a list, whatever is in it',
    { payload: { children: [{ age: 4 }, 'Unknown'], others: [null, { colour: 'red' }], no: [{}] } },
    ['Children: Age 4, Unknown', 'Others: Colour: red'],
  ],
])('shows %s', (_, submission, lines) => {
  expect(fields(submission)).toEqual(lines);
});

it('names the application of a sign-up in the download, which has nothing beside it', () => {
  expect(fields(signUp, { inDownload: true })).toEqual([
    'Application number: APP-1',
    'Account type: Personal',
  ]);
});
