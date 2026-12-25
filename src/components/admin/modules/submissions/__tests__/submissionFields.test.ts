import { expect, it } from 'vitest';
import { submissionFields } from '../submissionFields';
import type { Submission } from '../types';

const fields = (submission: Partial<Submission>) =>
  submissionFields({
    type: 'contact',
    sourceChannel: 'website_form',
    payload: {},
    ...submission,
  } as Submission).map(({ label, value }) => `${label}: ${value}`);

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
    'the second step of a quote, whose details have a layout of their own',
    {
      type: 'quote',
      payload: { productName: 'Life cover', stage: 'full', productDetails: { phase: 2, a: 1 } },
    },
    ['Product: Life cover', 'Form: Full quote'],
  ],
  [
    'an older quote, whose details do not',
    {
      type: 'quote',
      payload: {
        stage: 'initial',
        productDetails: {
          life_cover: { selected: true, adviser_assist: false, amount: 2500000 },
          income: { selected: true, adviser_assist: false, amount_per_month: 45000 },
          severe_illness: { selected: true, adviser_assist: true },
          disability: { selected: true, adviser_assist: false },
          funeral: { selected: false, adviser_assist: false },
          smoker: false,
          children: [{ dob: '2015-03-02' }, { age: 4 }],
          goals: ['Growth', 'Income'],
          other: [],
        },
      },
    },
    [
      'Form: First step only',
      'Life cover: R2,500,000',
      'Income: R45,000 /month',
      'Severe illness: Adviser assistance requested',
      'Disability: Amount not specified',
      'Smoker: No',
      'Children: Child 1: 2 Mar 2015, Child 2: Age 4',
      'Goals: Growth, Income',
    ],
  ],
  [
    'a sign-up, whose application is shown beside it',
    {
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
    },
    [],
  ],
  [
    'a form nobody has written yet',
    { payload: { sentAt: '2026-12-18T07:05:00Z', monthlyIncome: 5, extra: { deep: 'x' } } },
    ['Sent at: 18 Dec 2026 at 07:05', 'Monthly income: 5', 'Deep: x'],
  ],
  [
    'a list that mixes answers and plain text, as it was sent',
    { payload: { children: [{ age: 4 }, 'Unknown'], others: [null, 'x'] } },
    [
      'Children: ' + JSON.stringify([{ age: 4 }, 'Unknown'], null, 2),
      'Others: ' + JSON.stringify([null, 'x'], null, 2),
    ],
  ],
])('shows %s', (_, submission, lines) => {
  expect(fields(submission)).toEqual(lines);
});
