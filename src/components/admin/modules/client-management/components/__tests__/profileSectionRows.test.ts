import { expect, it } from 'vitest';
import {
  bankingTable,
  familyTable,
  healthView,
  kycTable,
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
      { fullName: 'Sam' },
    ],
    bankAccounts: [
      {
        accountNumber: '123 4567',
        isPrimary: true,
        customBankName: 'Other bank',
        customBranchCode: '001',
        proofOfBankDocument: 'proof.pdf',
      },
      { bankName: 'Bank', branchCode: '002', accountNumber: '4321' },
    ],
  });
  expect(bankingTable(data).rows).toEqual([
    ['Other bank', '', '', '•••• 4567', '001', 'Primary · Proof uploaded'],
    ['Bank', '', '', '4321', '002', 'No proof'],
  ]);
  expect(familyTable(data).rows).toEqual([
    ['Kim', '', '', '', '•••• 5678', 'Financially dependent'],
    ['Sam', '', '', '', '', 'Not dependent'],
  ]);
});

it('distinguishes a verified document from an unverified upload and a missing entry', () => {
  const data = legacyProfile({
    identityDocuments: [
      { type: 'passport', countryOfIssue: 'ZA', isVerified: true },
      { type: 'national-id', fileName: 'scan.png' },
      { type: 'Other' },
    ],
  });
  expect(kycTable(data).rows).toEqual([
    ['Passport', 'ZA', '—', '—', 'Verified'],
    ['Identity', '—', '—', '—', 'Uploaded'],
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
