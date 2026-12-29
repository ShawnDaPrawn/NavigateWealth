import { expect, it } from 'vitest';
import {
  addressGroups,
  bankingTable,
  contactGroups,
  employmentView,
  familyTable,
  healthView,
  kycTable,
  personalGroups,
} from '../clientProfile/profileSectionRows';

import { initialProfile } from '../../hooks/clientProfile/initialProfile';

// Older records can have only part of each family, banking or identity row.
function legacyProfile(fields: Record<string, unknown>) {
  return {
    ...initialProfile({
      id: 'client',
      firstName: 'Sam',
      lastName: 'Test',
      email: 'sam@example.org',
      preferredName: 'Sam',
      createdAt: '2026-01-01',
      applicationStatus: 'approved',
      deleted: false,
      suspended: false,
    }),
    ...fields,
  };
}

it('uses custom banking details when supplied and masks account and family identifiers', () => {
  const data = legacyProfile({
    familyMembers: [
      { fullName: 'Kim', idPassportNumber: '12 345 678', isFinanciallyDependent: true },
      { fullName: 'Sam', relationship: 'child', gender: 'male' },
    ],
    bankAccounts: [
      {
        accountNumber: '123 4567',
        accountType: 'checking',
        isPrimary: true,
        customBankName: 'Other bank',
        customBranchCode: '001',
        proofOfBankDocument: 'proof.pdf',
      },
      { bankName: 'Bank', branchCode: '002', accountNumber: '4321' },
    ],
  });
  expect(bankingTable(data).rows).toEqual([
    ['Other bank', '', 'Cheque or current', '•••• 4567', '001', 'Primary · Proof uploaded'],
    ['Bank', '', '', '4321', '002', 'No proof'],
  ]);
  expect(familyTable(data).rows).toEqual([
    ['Kim', '', '', '', '•••• 5678', 'Financially dependent'],
    ['Sam', 'Child', '', 'Male', '', 'Not dependent'],
  ]);
});

it('distinguishes a verified document from an unverified upload and a missing entry', () => {
  const lost = { proofOfResidenceUploaded: true, proofOfResidenceFileName: 'lease.pdf' };
  const data = legacyProfile({
    ...lost,
    identityDocuments: [
      { type: 'passport', countryOfIssue: 'ZA', isVerified: true },
      { type: 'national-id', fileName: 'scan.png', fileUrl: 'client-1/1_scan.png' },
      { type: 'utility-bill', fileName: 'bill.pdf', fileUrl: 'blob:https://example.invalid/1' },
      { type: 'Other' },
    ],
  });
  const residence = (profile: typeof data) =>
    addressGroups(profile)[0].rows.find((row) => row.label === 'Proof of residence')?.value;
  expect(residence(data)).toBe('The file was not stored. Upload it again.');
  expect(residence({ ...data, proofOfResidencePath: 'client-1/1_lease.pdf' })).toBe('lease.pdf');
  expect(kycTable(data).rows).toEqual([
    ['Passport', 'ZA', '—', '—', 'Verified'],
    ['Identity', '—', '—', '—', 'Uploaded'],
    ['Utility bill', '—', '—', '—', 'The file was not stored. Upload it again.'],
    ['Other', '—', '—', '—', 'Missing'],
  ]);
});

it('uses default measurement units and includes treatment and smoking history', () => {
  const data = legacyProfile({
    height: 180,
    weight: 75,
    formerSmoker: true,
    quitSmokingYear: 2020,
    hasChronicConditions: true,
    chronicConditions: [
      { conditionName: 'A', onTreatment: true },
      { conditionName: 'B', onTreatment: false },
    ],
  });
  const summary = healthView(data);
  expect(summary.groups[0].rows.map((r) => r.value)).toEqual(
    expect.arrayContaining(['180 cm', '75 kg', 'Former smoker (stopped 2020)', 'Yes']),
  );
  expect(summary.tables[0].rows).toEqual([
    ['A', '', '', 'On treatment'],
    ['B', '', '', 'Not on treatment'],
  ]);
});

it('leaves open what nobody has answered', () => {
  const shown = (fields: Record<string, unknown>) => {
    const rows = healthView(legacyProfile(fields)).groups.flatMap((group) => group.rows);
    return ['Smoking', 'Health conditions'].map(
      (label) => rows.find((row) => row.label === label)?.value,
    );
  };
  expect(shown({})).toEqual(['', '']);
  expect(shown({ smokerStatus: false })).toEqual(['', '']);
  expect(shown({ smokerStatus: false, formerSmoker: false })).toEqual(['Never smoked', '']);
  expect(shown({ smokerStatus: true, hasChronicConditions: false })).toEqual([
    'Current smoker',
    'No',
  ]);
});

it('reads an answer in words, whichever way it is spelled on file', () => {
  const answers = (fields: Record<string, unknown>) => {
    const data = legacyProfile(fields);
    return Object.fromEntries(
      [
        ...personalGroups(data),
        ...contactGroups(data),
        ...addressGroups(data),
        ...employmentView(data).groups,
      ]
        .flatMap((group) => group.rows)
        .map((row) => [row.label, row.value]),
    );
  };
  const inWords = {
    Gender: 'Female',
    'Marital status': 'Married',
    'Marital regime': 'Out of Community of Property (with accrual)',
    'Preferred contact method': 'Phone',
    Province: 'KwaZulu-Natal',
    'Employment status': 'Contract Worker',
  };
  // As the application form and the client import store them, and as the editors do.
  expect(
    answers({
      gender: 'Female',
      maritalStatus: 'Married',
      maritalRegime: 'Out of Community of Property (with accrual)',
      preferredContactMethod: 'Phone Call',
      residentialProvince: 'KwaZulu-Natal',
      workProvince: 'KwaZulu-Natal',
      employmentStatus: 'contract',
    }),
  ).toMatchObject(inWords);
  expect(
    answers({
      gender: 'female',
      maritalStatus: 'married',
      maritalRegime: 'antenuptial-with-accrual',
      preferredContactMethod: 'phone',
      residentialProvince: 'kwazulu-natal',
      workProvince: 'kwazulu-natal',
      employmentStatus: 'contract',
    }),
  ).toMatchObject(inWords);
  // The regime of a marriage that has ended is hidden, as it is in the editor.
  expect(answers({ maritalStatus: 'Divorced', maritalRegime: 'in_community' })).not.toHaveProperty(
    'Marital regime',
  );
});
