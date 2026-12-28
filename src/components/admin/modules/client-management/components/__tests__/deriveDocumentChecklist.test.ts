import { describe, expect, it } from 'vitest';

import type { ProfileData } from '../../types';
import type { Policy } from '../clientOverview/policyFields';
import { deriveDocumentChecklist } from '../overview/deriveDocumentChecklist';

type Input = Parameters<typeof deriveDocumentChecklist>[0];

/** The status of every paper, by the name staff read. */
function papers(over: Partial<Input> = {}) {
  const list = deriveDocumentChecklist({
    profile: null,
    hasIncome: false,
    policiesByCategory: {},
    analyses: [],
    ...over,
  });
  return Object.fromEntries(list.map((paper) => [paper.label, paper.status]));
}

const STORED = 'documents/client-1/copy.pdf';
const profile = (fields: object) => fields as Partial<ProfileData>;
const policy = (id: string, document?: object) => ({ id, document }) as unknown as Policy;

describe('deriveDocumentChecklist', () => {
  it('does not take a typed number, address or account for the paper', () => {
    const typed = profile({
      idNumber: '0101015000082',
      residentialAddressLine1: '1 Example Street',
      identityDocuments: [{ type: 'national-id', number: '0101015000082' }],
      bankAccounts: [{ accountNumber: '1234567890' }],
    });
    expect(papers({ profile: typed })).toMatchObject({
      'ID Document / Passport': 'missing',
      'Proof of Address': 'missing',
      'Bank Confirmation / Statement': 'missing',
    });
  });

  it('knows a paper wherever its file was uploaded', () => {
    const beside = profile({
      identityDocuments: [{ type: 'passport', fileUrl: STORED }],
      proofOfResidencePath: STORED,
      bankAccounts: [{}, { proofOfBankDocument: STORED }],
    });
    const among = profile({
      identityDocuments: [
        { type: 'national-id', fileUrl: STORED },
        { type: 'utility-bill', fileUrl: STORED },
        { type: 'proof-primary-bank-account', fileUrl: STORED },
      ],
    });
    for (const uploaded of [beside, among]) {
      expect(papers({ profile: uploaded })).toMatchObject({
        'ID Document / Passport': 'available',
        'Proof of Address': 'available',
        'Bank Confirmation / Statement': 'available',
      });
    }
  });

  it('calls a file that never reached the server missing', () => {
    const lost = profile({
      identityDocuments: [{ type: 'national-id', fileName: 'id.pdf', fileUrl: 'blob:https://x/1' }],
      proofOfResidencePath: 'blob:https://x/2',
    });
    expect(papers({ profile: lost })).toMatchObject({
      'ID Document / Passport': 'missing',
      'Proof of Address': 'missing',
    });
  });

  it('asks for the income and the tax number themselves', () => {
    expect(papers()).toMatchObject({ 'Income Details': 'missing', 'Tax Number': 'missing' });
    expect(
      papers({ hasIncome: true, profile: profile({ taxNumber: '0123456789' }) }),
    ).toMatchObject({ 'Income Details': 'available', 'Tax Number': 'available' });
  });

  it('asks for a schedule only where the client has a policy, and for each of them', () => {
    const uploaded = { fileName: 'schedule.pdf' };
    expect(
      papers({
        policiesByCategory: {
          risk: [policy('a', uploaded), policy('b')],
          retirement: [policy('c', uploaded)],
          medical: [],
        },
      }),
    ).toMatchObject({
      'Risk Planning Policy Schedule': 'missing',
      'Retirement Fund Statement': 'available',
      'Medical Aid Membership Certificate': 'not-applicable',
      'Employee Benefits Schedule': 'not-applicable',
    });
  });

  it('counts a needs analysis once it is published, and not while it is being read', () => {
    expect(
      papers({
        analyses: [
          { key: 'risk', name: 'Risk', status: 'published' },
          { key: 'tax', name: 'Tax', status: 'draft' },
          { key: 'estate', name: 'Estate', status: 'not_started', loading: true },
        ],
      }),
    ).toMatchObject({ Risk: 'available', Tax: 'missing', Estate: 'not-applicable' });
  });
});
