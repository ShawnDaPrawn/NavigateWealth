/**
 * Until December 2026 the practice's profile page kept only the name of a file, or a
 * link into the browser that had picked it. The client read "Uploaded" beside such a
 * file, so nobody sent it again.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AddressSection } from '../AddressSection';
import { BankingSection } from '../BankingSection';
import { IdentitySection } from '../IdentitySection';
import { getInitialProfileData } from '../../profileDefaults';
import type { BankAccount, IdentityDocument, ProfileData } from '../../types';

const LOST = 'blob:https://www.example.test/1234';
const STORED = 'client-1/1766000000000_file.pdf';
const NOTICE = 'file.pdf: The file was not stored. Upload it again.';

const record = (answers: Partial<ProfileData>) =>
  ({ ...getInitialProfileData(), ...answers }) as ProfileData;

const uploadField = () => document.querySelector('input[type=file]');

const identity = (fileUrl: string | undefined, editing: boolean) =>
  render(
    <IdentitySection
      profileData={record({
        identityDocuments: [
          {
            id: 'd1',
            type: 'national-id',
            number: '0101015000082',
            countryOfIssue: 'South Africa',
            fileName: 'file.pdf',
            fileSize: 2048,
            uploadDate: '2026-05-04T10:00:00Z',
            fileUrl,
            isVerified: false,
          } as IdentityDocument,
        ],
      })}
      identityDocsInEditMode={new Set(editing ? ['d1'] : [])}
      identityDocToDelete={null}
      setIdentityDocToDelete={vi.fn()}
      hasDocumentType={() => true}
      addIdentityDocument={vi.fn()}
      updateIdentityDocument={vi.fn()}
      saveIdentityDocument={vi.fn()}
      editIdentityDocument={vi.fn()}
      cancelEditIdentityDocument={vi.fn()}
      confirmDeleteIdentityDocument={vi.fn()}
      removeIdentityDocument={vi.fn()}
      handleDocumentUpload={vi.fn()}
      uploading={false}
      getDocumentTypeLabel={() => 'National ID'}
      getDocumentTypeIcon={() => ({ icon: () => null, color: 'blue' })}
    />,
  );

const residence = (proofOfResidencePath: string | undefined) =>
  render(
    <AddressSection
      profileData={record({
        proofOfResidenceUploaded: true,
        proofOfResidenceFileName: 'file.pdf',
        proofOfResidencePath,
      })}
      handleInputChange={vi.fn()}
      proofOfResidenceInEditMode={false}
      proofOfResidenceToDelete={false}
      setProofOfResidenceToDelete={vi.fn()}
      handleProofOfResidenceUpload={vi.fn()}
      editProofOfResidence={vi.fn()}
      saveProofOfResidence={vi.fn()}
      confirmDeleteProofOfResidence={vi.fn()}
      removeProofOfResidence={vi.fn()}
    />,
  );

const bank = (proofOfBankDocument: string, editing: boolean) =>
  render(
    <BankingSection
      profileData={record({
        bankAccounts: [
          {
            id: 'b1',
            accountHolderName: 'Test Client',
            bankName: 'FNB',
            accountNumber: '1',
            branchCode: '250655',
            accountType: 'savings',
            proofOfBankDocument,
            proofOfBankFileName: 'file.pdf',
          } as BankAccount,
        ],
      })}
      bankAccountsInEditMode={new Set(editing ? ['b1'] : [])}
      bankAccountToDelete={null}
      setBankAccountToDelete={vi.fn()}
      proofOfBankToDelete={null}
      setProofOfBankToDelete={vi.fn()}
      addBankAccount={vi.fn()}
      updateBankAccount={vi.fn()}
      saveBankAccount={vi.fn()}
      editBankAccount={vi.fn()}
      cancelEditBankAccount={vi.fn()}
      confirmDeleteBankAccount={vi.fn()}
      removeBankAccount={vi.fn()}
      handleProofOfBankUpload={vi.fn()}
      uploading={false}
      confirmDeleteProofOfBank={vi.fn()}
      removeProofOfBank={vi.fn()}
    />,
  );

describe('a file that was never stored', () => {
  it.each([LOST, undefined])('is asked for again on an identity document (%s)', (fileUrl) => {
    const view = identity(fileUrl, false);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText(/KB . Uploaded/)).toBeNull();
    view.unmount();

    identity(fileUrl, true);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(uploadField()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    // An identity document needs its copy, as a new one does.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  });

  it('is asked for again as proof of residence', () => {
    residence(undefined);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText('Document uploaded successfully')).toBeNull();
    expect(uploadField()).toBeTruthy();
  });

  it('is asked for again as proof of a bank account', () => {
    const view = bank(LOST, false);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText('Uploaded')).toBeNull();
    view.unmount();

    bank(LOST, true);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.queryByText('Document uploaded')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose File' })).toBeTruthy();
  });
});

describe('a stored file', () => {
  it('is shown as uploaded on all three', () => {
    identity(STORED, false);
    expect(screen.getByText(/2 KB . Uploaded/)).toBeTruthy();
    residence(STORED);
    expect(screen.getByText('Document uploaded successfully')).toBeTruthy();
    // Nobody checks a proof of bank here, so the page does not say "Verified".
    bank(STORED, false);
    expect(screen.getByText('Uploaded')).toBeTruthy();
    expect(screen.queryByText('Verified')).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('can be removed or replaced while the identity document is edited', () => {
    identity(STORED, true);
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(uploadField()).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false);
  });
});
