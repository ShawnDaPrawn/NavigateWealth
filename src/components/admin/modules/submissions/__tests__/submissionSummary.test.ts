import { expect, it } from 'vitest';
import { submissionSummary } from '../submissionSummary';
import type { Submission } from '../types';

const sent = (more: Partial<Submission>) =>
  submissionSummary({
    type: 'contact',
    sourceChannel: 'website_form',
    payload: {},
    ...more,
  } as Submission);

it.each<[string, Partial<Submission>, string, string]>([
  [
    'a contact form',
    { payload: { service: 'retirement-planning', message: ' Please\ncall me ' } },
    'Contact form · Retirement planning',
    '“Please call me”',
  ],
  ['an empty contact form', { payload: { service: '', message: '' } }, 'Contact form', ''],
  [
    'a booking, by when it is for',
    {
      type: 'consultation',
      payload: {
        meetingType: 'video_call',
        preferredDate: '2027-01-08',
        preferredTime: '10:00',
        additionalNotes: 'About retirement',
      },
    },
    'Consultation booking',
    'Asked for 8 Jan, 10:00, video call',
  ],
  [
    'a booking with a date nobody can read',
    { type: 'consultation', payload: { preferredDate: 'next week' } },
    'Consultation booking',
    'Asked for next week',
  ],
  [
    'a change request',
    {
      type: 'change_request',
      sourceChannel: 'client_portal',
      payload: {
        changeTypeLabel: 'New bank details',
        provider: 'Allan Gray',
        policyNumber: 'AG-1',
      },
    },
    'Change request · New bank details',
    'Allan Gray · AG-1',
  ],
  [
    'a hand-off from the website, with its topic as it was typed',
    { sourceChannel: 'ask_vasco', payload: { service: 'Tax-free savings', message: 'How much?' } },
    'Ask Vasco hand-off · Tax-free savings',
    '“How much?”',
  ],
  [
    'a hand-off from a client who was signed in',
    {
      sourceChannel: 'ask_vasco',
      payload: { clientId: 'c1', service: 'A question to Ask Vasco', message: 'Can I retire?' },
    },
    'Ask Vasco hand-off',
    '“Can I retire?”',
  ],
  [
    'a calculator report',
    { type: 'calculator', payload: { calculator: 'Bond repayment', answer: 'R12 400 a month' } },
    'Calculator report · Bond repayment',
    'R12 400 a month',
  ],
  [
    'a sign-up',
    {
      type: 'client_signup',
      payload: { accountType: 'Personal Client', applicationNumber: 'A-7' },
    },
    'New client sign-up',
    'Personal Client · A-7',
  ],
])('says what came in: %s', (_, submission, title, detail) => {
  expect(sent(submission)).toMatchObject({ title, detail });
});
