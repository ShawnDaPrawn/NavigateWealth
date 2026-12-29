/**
 * Which papers a client's file should hold, and which it does: identity,
 * address and bank account, one schedule for each kind of policy the client
 * has, one record for each needs analysis. Shown in the client rail and printed
 * in the overview PDF.
 *
 * A paper is on file when the file itself is stored. An ID number or an address
 * that somebody typed is no copy of the document, and for FICA the copy is what
 * counts. Income and tax have no upload of their own, so those two rows ask for
 * the answer and are named after it.
 */

import { isStoredFile } from '../../../../../../shared/client-profile';
import type { IdentityDocumentType, ProfileData } from '../../types';
import type { Policy } from '../clientOverview/policyFields';

type DocumentStatus = 'available' | 'missing' | 'not-applicable';

type DocumentCategory = 'fica' | 'income' | 'policies' | 'fna';

export interface DocumentItem {
  id: string;
  label: string;
  category: DocumentCategory;
  status: DocumentStatus;
}

/** The parts of a client's profile that name a stored paper. */
type Papers = Partial<
  Pick<ProfileData, 'identityDocuments' | 'proofOfResidencePath' | 'bankAccounts' | 'taxNumber'>
>;

const POLICY_PAPERS = [
  { bucket: 'risk', label: 'Risk Planning Policy Schedule' },
  { bucket: 'medical', label: 'Medical Aid Membership Certificate' },
  { bucket: 'retirement', label: 'Retirement Fund Statement' },
  { bucket: 'investment', label: 'Investment Portfolio Statement' },
  { bucket: 'employee', label: 'Employee Benefits Schedule' },
  { bucket: 'estate', label: 'Estate Plan / Will' },
];

const status = (onFile: boolean): DocumentStatus => (onFile ? 'available' : 'missing');

export function deriveDocumentChecklist({
  profile,
  hasIncome,
  policiesByCategory,
  analyses,
}: {
  profile: Papers | null | undefined;
  hasIncome: boolean;
  policiesByCategory: Record<string, Policy[]>;
  /** The needs analyses of every area, as far as they have been read. */
  analyses: { key: string; name: string; status: string; loading?: boolean }[];
}): DocumentItem[] {
  const stored = (...types: IdentityDocumentType[]) =>
    (profile?.identityDocuments ?? []).some(
      (document) => types.includes(document.type) && isStoredFile(document.fileUrl),
    );
  const proofOfBank = (profile?.bankAccounts ?? []).some((account) =>
    isStoredFile(account.proofOfBankDocument),
  );

  return [
    {
      id: 'fica-id',
      label: 'ID Document / Passport',
      category: 'fica',
      status: status(stored('national-id', 'passport')),
    },
    {
      id: 'fica-address',
      label: 'Proof of Address',
      category: 'fica',
      status: status(
        isStoredFile(profile?.proofOfResidencePath) || stored('proof-of-residence', 'utility-bill'),
      ),
    },
    {
      id: 'fica-bank',
      label: 'Bank Confirmation / Statement',
      category: 'fica',
      status: status(proofOfBank || stored('proof-primary-bank-account')),
    },
    {
      id: 'income-details',
      label: 'Income Details',
      category: 'income',
      status: status(hasIncome),
    },
    {
      id: 'income-tax',
      label: 'Tax Number',
      category: 'income',
      status: status(Boolean(profile?.taxNumber)),
    },
    // A schedule can only be missing for a policy the client has.
    ...POLICY_PAPERS.map(({ bucket, label }): DocumentItem => {
      const policies = policiesByCategory[bucket] ?? [];
      return {
        id: `policy-${bucket}`,
        label,
        category: 'policies',
        status:
          policies.length === 0
            ? 'not-applicable'
            : status(policies.every((policy) => policy.document)),
      };
    }),
    // One that has not been read yet may be there, so it is not called missing.
    ...analyses.map((analysis): DocumentItem => ({
      id: `fna-${analysis.key}`,
      label: analysis.name,
      category: 'fna',
      status: analysis.loading ? 'not-applicable' : status(analysis.status === 'published'),
    })),
  ];
}
