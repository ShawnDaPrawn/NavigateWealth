import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AddressSection } from '../AddressSection';
import { BankingSection } from '../BankingSection';
import { HealthSection } from '../HealthSection';
import { EmploymentSection } from '../EmploymentSection';
import { AssetsLiabilitiesSection } from '../AssetsLiabilitiesSection';
import { ExtractionHistoryPanel } from '../ExtractionHistoryPanel';
import { api } from '@/utils/api';

vi.mock('@/utils/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

function addressHandlers() {
  return {
    handleInputChange: vi.fn(),
    editProofOfResidence: vi.fn(),
    confirmDeleteProofOfResidence: vi.fn(),
    handleProofOfResidenceUpload: vi.fn(),
    saveProofOfResidence: vi.fn(),
    removeProofOfResidence: vi.fn(),
    setProofOfResidenceToDelete: vi.fn(),
  };
}

it('keeps work and residential addresses distinct when editing the same city', () => {
  const handlers = addressHandlers();
  render(
    <AddressSection
      {...handlers}
      profileData={{ residentialCity: 'Pretoria', workCity: 'Cape Town' }}
      proofOfResidenceInEditMode={false}
      proofOfResidenceToDelete={false}
    />,
  );
  fireEvent.change(screen.getByDisplayValue('Pretoria'), { target: { value: 'Durban' } });
  expect(handlers.handleInputChange).toHaveBeenCalledWith('residentialCity', 'Durban');
  expect(screen.getByDisplayValue('Cape Town')).toBeTruthy();
});

function bankingHandlers() {
  return {
    addBankAccount: vi.fn(),
    editBankAccount: vi.fn(),
    saveBankAccount: vi.fn(),
    cancelEditBankAccount: vi.fn(),
    confirmDeleteBankAccount: vi.fn(),
    removeBankAccount: vi.fn(),
    updateBankAccount: vi.fn(),
    handleProofOfBankUpload: vi.fn(),
    confirmDeleteProofOfBank: vi.fn(),
    removeProofOfBank: vi.fn(),
    setBankAccountToDelete: vi.fn(),
    setProofOfBankToDelete: vi.fn(),
  };
}

it('prevents opening a second bank account editor', () => {
  const handlers = bankingHandlers();
  const props = {
    ...handlers,
    profileData: { bankAccounts: [] },
    bankAccountToDelete: null,
    proofOfBankToDelete: null,
  };
  const { rerender } = render(<BankingSection {...props} bankAccountsInEditMode={new Set()} />);
  fireEvent.click(screen.getByText('Add Account'));
  expect(handlers.addBankAccount).toHaveBeenCalledOnce();
  rerender(<BankingSection {...props} bankAccountsInEditMode={new Set(['a'])} />);
  expect(screen.getByRole('button', { name: 'Add Account' }).hasAttribute('disabled')).toBe(true);
});

function healthHandlers() {
  return {
    handleInputChange: vi.fn(),
    addChronicCondition: vi.fn(),
    editChronicCondition: vi.fn(),
    saveChronicCondition: vi.fn(),
    cancelEditChronicCondition: vi.fn(),
    confirmDeleteChronicCondition: vi.fn(),
    removeChronicCondition: vi.fn(),
    updateChronicCondition: vi.fn(),
    setChronicConditionToDelete: vi.fn(),
  };
}

it('shows chronic condition controls only after disclosure', () => {
  const handlers = healthHandlers();
  const props = {
    ...handlers,
    chronicConditionsInEditMode: new Set<string>(),
    chronicConditionToDelete: null,
  };
  const { rerender } = render(<HealthSection {...props} profileData={{}} />);
  // Nobody has answered yet: neither answer is chosen for them.
  const group = screen.getByRole('radiogroup', {
    name: 'Does the client have any health conditions?',
  });
  expect(within(group).queryByRole('radio', { checked: true })).toBeNull();
  expect(screen.getByRole('combobox', { name: /^Smoking/ }).textContent).toBe('Select');
  expect(screen.queryByText('Add Condition')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'No' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
  expect(handlers.handleInputChange.mock.calls).toEqual([
    ['hasChronicConditions', false],
    ['hasChronicConditions', true],
  ]);
  rerender(
    <HealthSection
      {...props}
      profileData={{ hasChronicConditions: true, chronicConditions: [] }}
    />,
  );
  fireEvent.click(screen.getByText('Add Condition'));
  expect(handlers.addChronicCondition).toHaveBeenCalledOnce();
});

function employmentHandlers() {
  return {
    handleInputChange: vi.fn(),
    addEmployer: vi.fn(),
    setPrimaryEmployer: vi.fn(),
    editEmployer: vi.fn(),
    saveEmployer: vi.fn(),
    cancelEditEmployer: vi.fn(),
    confirmDeleteEmployer: vi.fn(),
    removeEmployer: vi.fn(),
    updateEmployer: vi.fn(),
    editSelfEmployed: vi.fn(),
    saveSelfEmployed: vi.fn(),
    cancelEditSelfEmployed: vi.fn(),
    setEmployerToDelete: vi.fn(),
  };
}

it('switches from multiple employers to business details for self-employment', () => {
  const handlers = employmentHandlers();
  const props = { ...handlers, employersInEditMode: new Set<string>(), employerToDelete: null };
  const { rerender } = render(
    <EmploymentSection
      {...props}
      profileData={{ employmentStatus: 'employed' }}
      selfEmployedInEditMode={false}
    />,
  );
  fireEvent.click(screen.getByTitle('Add a new employer'));
  expect(handlers.addEmployer).toHaveBeenCalledOnce();
  rerender(
    <EmploymentSection
      {...props}
      profileData={{ employmentStatus: 'self-employed' }}
      selfEmployedInEditMode
    />,
  );
  expect(screen.queryByText('Add Employer')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText(/Consulting, Retail/), {
    target: { value: 'Retail' },
  });
  expect(handlers.handleInputChange).toHaveBeenCalledWith('selfEmployedIndustry', 'Retail');
});

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function editField(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}

it('routes each address line and postal code to its own profile field', () => {
  const handlers = addressHandlers();
  render(
    <AddressSection
      {...handlers}
      profileData={{}}
      proofOfResidenceInEditMode={false}
      proofOfResidenceToDelete={false}
    />,
  );
  const fields = {
    residentialAddressLine1: '1 Hill Lane',
    residentialAddressLine2: 'Flat 3',
    residentialSuburb: 'Arcadia',
    residentialCity: 'Pretoria',
    residentialPostalCode: '0083',
    residentialCountry: 'ZA',
    workAddressLine1: '2 High Road',
    workAddressLine2: 'Suite 1',
    workSuburb: 'Gardens',
    workCity: 'Cape Town',
    workPostalCode: '8001',
    workCountry: 'South Africa',
  };
  for (const [key, value] of Object.entries(fields)) {
    editField(key, value);
    expect(handlers.handleInputChange).toHaveBeenLastCalledWith(key, value);
  }
});

it('cancels proof of residence removal without deleting the old document', () => {
  const handlers = addressHandlers();
  const props = {
    ...handlers,
    profileData: { proofOfResidenceUploaded: true, proofOfResidenceFileName: 'lease.pdf' },
    proofOfResidenceInEditMode: false,
    proofOfResidenceToDelete: false,
  };
  const { rerender } = render(<AddressSection {...props} />);
  expect(screen.getByText('lease.pdf')).toBeTruthy();
  click('Remove proof of residence');
  expect(handlers.confirmDeleteProofOfResidence).toHaveBeenCalledOnce();
  rerender(<AddressSection {...props} proofOfResidenceToDelete />);
  expect(screen.getByText('Delete Proof of Residence')).toBeTruthy();
  click('Cancel');
  expect(handlers.setProofOfResidenceToDelete).toHaveBeenCalledWith(false);
  expect(handlers.removeProofOfResidence).not.toHaveBeenCalled();
});

const account = {
  id: 'bank1',
  accountHolderName: 'Alex',
  bankName: 'FNB',
  accountType: 'checking',
  accountNumber: '12345',
  isPrimary: false,
  branchCode: '250655',
};

it('requires both custom banking fields even when a previous branch code exists', () => {
  const handlers = bankingHandlers();
  const props = {
    ...handlers,
    bankAccountsInEditMode: new Set(['bank1']),
    bankAccountToDelete: null,
    proofOfBankToDelete: null,
  };
  const other = { ...account, bankName: 'Other' };
  const { rerender } = render(
    <BankingSection {...props} profileData={{ bankAccounts: [other] }} />,
  );
  click('Save');
  expect(handlers.saveBankAccount).not.toHaveBeenCalled();
  editField('custom-bank-bank1', 'Local Mutual');
  editField('custom-branch-bank1', '003214');
  expect(handlers.updateBankAccount.mock.calls).toEqual([
    ['bank1', { customBankName: 'Local Mutual' }],
    ['bank1', { customBranchCode: '003214' }],
  ]);
  rerender(
    <BankingSection
      {...props}
      profileData={{
        bankAccounts: [{ ...other, customBankName: 'Local Mutual', customBranchCode: '003214' }],
      }}
    />,
  );
  click('Save');
  expect(handlers.saveBankAccount).toHaveBeenCalledExactlyOnceWith('bank1');
});

it('edits the selected account, rejects an oversized proof, and forwards a replacement to that account only', () => {
  const handlers = bankingHandlers();
  const props = {
    ...handlers,
    profileData: { bankAccounts: [account] },
    bankAccountsInEditMode: new Set<string>(),
    bankAccountToDelete: null,
    proofOfBankToDelete: null,
  };
  const { rerender } = render(<BankingSection {...props} />);
  click('Edit');
  expect(handlers.editBankAccount).toHaveBeenCalledExactlyOnceWith('bank1');
  rerender(<BankingSection {...props} bankAccountsInEditMode={new Set(['bank1'])} />);
  editField('holder-bank1', 'Alex Jay');
  editField('branch-bank1', '012345');
  editField('account-num-bank1', '00123');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set as primary bank account' }));
  expect(handlers.updateBankAccount.mock.calls).toEqual([
    ['bank1', { accountHolderName: 'Alex Jay' }],
    ['bank1', { branchCode: '012345' }],
    ['bank1', { accountNumber: '00123' }],
    ['bank1', { isPrimary: true }],
  ]);
  const proof = screen.getByLabelText('Proof of Bank Document');
  const picker = vi.spyOn(proof, 'click');
  click('Choose File');
  expect(picker).toHaveBeenCalledOnce();
  const large = new File(['data'], 'oversize.pdf', { type: 'application/pdf' });
  Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
  fireEvent.change(proof, { target: { files: [large] } });
  expect(handlers.handleProofOfBankUpload).not.toHaveBeenCalled();
  const pdf = new File(['data'], 'letter.pdf', { type: 'application/pdf' });
  fireEvent.change(proof, { target: { files: [pdf] } });
  expect(handlers.handleProofOfBankUpload).toHaveBeenCalledExactlyOnceWith('bank1', pdf);
  click('Cancel');
  expect(handlers.cancelEditBankAccount).toHaveBeenCalledExactlyOnceWith('bank1');
});

it('separates removing banking evidence from deleting the entire account', () => {
  const handlers = bankingHandlers();
  const props = {
    ...handlers,
    profileData: {
      bankAccounts: [
        { ...account, proofOfBankDocument: 'proof-path', proofOfBankFileName: 'letter.pdf' },
        { ...account, id: 'bank2' },
      ],
    },
    bankAccountsInEditMode: new Set(['bank1']),
    bankAccountToDelete: null,
    proofOfBankToDelete: null,
  };
  const { rerender } = render(<BankingSection {...props} />);
  const picker = vi.spyOn(screen.getByLabelText('Proof of Bank Document'), 'click');
  click('Replace');
  expect(picker).toHaveBeenCalledOnce();
  click('Remove proof of bank account');
  expect(handlers.confirmDeleteProofOfBank).toHaveBeenCalledExactlyOnceWith('bank1');
  expect(handlers.confirmDeleteBankAccount).not.toHaveBeenCalled();
  rerender(<BankingSection {...props} proofOfBankToDelete="bank1" />);
  expect(screen.getByText('Delete Proof of Bank Document')).toBeTruthy();
  click('Delete');
  expect(handlers.removeProofOfBank).toHaveBeenCalledOnce();
  expect(handlers.removeBankAccount).not.toHaveBeenCalled();
});

it('shows the recorded diagnosis and keeps changes to treatment on the correct condition', () => {
  const handlers = healthHandlers();
  const condition = {
    id: 'c1',
    conditionName: 'Asthma',
    monthDiagnosed: 'June',
    yearDiagnosed: '2019',
    onTreatment: false,
    treatingDoctor: 'Dr J',
  };
  const props = {
    ...handlers,
    profileData: {
      smokerStatus: false,
      hasChronicConditions: true,
      chronicConditions: [condition],
    },
    chronicConditionsInEditMode: new Set<string>(),
    chronicConditionToDelete: null,
  };
  const { rerender } = render(<HealthSection {...props} />);
  expect(screen.getByText('Diagnosed: June 2019')).toBeTruthy();
  expect(screen.getByText('Not on treatment')).toBeTruthy();
  click('Edit');
  expect(handlers.editChronicCondition).toHaveBeenCalledExactlyOnceWith('c1');
  rerender(<HealthSection {...props} chronicConditionsInEditMode={new Set(['c1'])} />);
  expect(screen.getByRole('button', { name: 'Add Condition' }).hasAttribute('disabled')).toBe(true);
  editField('condition-name-c1', 'Allergic asthma');
  editField('condition-year-c1', '2018');
  editField('condition-doctor-c1', 'Dr K');
  fireEvent.click(screen.getByRole('switch', { name: 'Currently on Treatment?' }));
  expect(handlers.updateChronicCondition.mock.calls).toEqual([
    ['c1', { conditionName: 'Allergic asthma' }],
    ['c1', { yearDiagnosed: '2018' }],
    ['c1', { treatingDoctor: 'Dr K' }],
    ['c1', { onTreatment: true }],
  ]);
  click('Save');
  expect(handlers.saveChronicCondition).toHaveBeenCalledExactlyOnceWith('c1');
});

it('keeps height and weight numeric and does not remove a condition on cancelled confirmation', () => {
  const handlers = healthHandlers();
  const props = {
    ...handlers,
    profileData: {
      smokerStatus: false,
      hasChronicConditions: true,
      chronicConditions: [{ id: 'c1', conditionName: 'Asthma', onTreatment: true }],
    },
    chronicConditionsInEditMode: new Set<string>(),
    chronicConditionToDelete: null,
  };
  const { rerender } = render(<HealthSection {...props} />);
  editField('height', '168.5');
  editField('weight', '67.25');
  fireEvent.click(screen.getByRole('radio', { name: 'No' }));
  expect(handlers.handleInputChange.mock.calls).toEqual([
    ['height', 168.5],
    ['weight', 67.25],
    ['hasChronicConditions', false],
  ]);
  click('Remove condition');
  expect(handlers.confirmDeleteChronicCondition).toHaveBeenCalledExactlyOnceWith('c1');
  rerender(<HealthSection {...props} chronicConditionToDelete="c1" />);
  click('Cancel');
  expect(handlers.setChronicConditionToDelete).toHaveBeenCalledWith(null);
  expect(handlers.removeChronicCondition).not.toHaveBeenCalled();
});

it('requires an industry to save an employer and routes corrections to the current record', () => {
  const handlers = employmentHandlers();
  const employer = { id: 'e1', employerName: 'Company', jobTitle: 'Analyst', industry: 'Finance' };
  const props = {
    ...handlers,
    employersInEditMode: new Set<string>(),
    selfEmployedInEditMode: false,
    employerToDelete: null,
    profileData: { employmentStatus: 'employed', employers: [employer] },
  };
  const { rerender } = render(<EmploymentSection {...props} />);
  expect(screen.getByText('Primary')).toBeTruthy();
  click('Edit');
  expect(handlers.editEmployer).toHaveBeenCalledExactlyOnceWith('e1');
  const editing = new Set(['e1']);
  rerender(
    <EmploymentSection
      {...props}
      employersInEditMode={editing}
      profileData={{ ...props.profileData, employers: [{ ...employer, industry: '' }] }}
    />,
  );
  click('Save');
  expect(handlers.saveEmployer).not.toHaveBeenCalled();
  editField('employer-name-e1', 'ABC');
  editField('job-title-e1', 'Developer');
  editField('employer-industry-e1', 'Technology');
  expect(handlers.updateEmployer.mock.calls).toEqual([
    ['e1', { employerName: 'ABC' }],
    ['e1', { jobTitle: 'Developer' }],
    ['e1', { industry: 'Technology' }],
  ]);
  rerender(
    <EmploymentSection
      {...props}
      employersInEditMode={editing}
      profileData={{
        ...props.profileData,
        employers: [
          { ...employer, employerName: 'ABC', jobTitle: 'Developer', industry: 'Technology' },
        ],
      }}
    />,
  );
  click('Save');
  expect(handlers.saveEmployer).toHaveBeenCalledExactlyOnceWith('e1');
});

it('protects a self-employed profile from incomplete business details', () => {
  const handlers = employmentHandlers();
  const props = {
    ...handlers,
    employersInEditMode: new Set<string>(),
    selfEmployedInEditMode: false,
    employerToDelete: null,
    profileData: {
      employmentStatus: 'self-employed',
      selfEmployedIndustry: 'Software',
      selfEmployedDescription: '',
      selfEmployedCompanyName: '',
    },
  };
  const { rerender } = render(<EmploymentSection {...props} />);
  click('Edit');
  expect(handlers.editSelfEmployed).toHaveBeenCalledOnce();
  rerender(<EmploymentSection {...props} selfEmployedInEditMode />);
  click('Save');
  expect(handlers.saveSelfEmployed).not.toHaveBeenCalled();
  editField('selfEmployedCompanyName', 'Studio');
  editField('selfEmployedDescription', 'Build software');
  expect(handlers.handleInputChange.mock.calls).toEqual([
    ['selfEmployedCompanyName', 'Studio'],
    ['selfEmployedDescription', 'Build software'],
  ]);
  rerender(
    <EmploymentSection
      {...props}
      selfEmployedInEditMode
      profileData={{ ...props.profileData, selfEmployedDescription: 'Build software' }}
    />,
  );
  click('Save');
  expect(handlers.saveSelfEmployed).toHaveBeenCalledOnce();
  expect(handlers.saveEmployer).not.toHaveBeenCalled();
});

it('deducts the outstanding principal when computing net worth', () => {
  const handlers = {
    addAsset: vi.fn(),
    editAsset: vi.fn(),
    saveAsset: vi.fn(),
    cancelEditAsset: vi.fn(),
    confirmDeleteAsset: vi.fn(),
    removeAsset: vi.fn(),
    updateAsset: vi.fn(),
    addLiability: vi.fn(),
    editLiability: vi.fn(),
    saveLiability: vi.fn(),
    cancelEditLiability: vi.fn(),
    confirmDeleteLiability: vi.fn(),
    removeLiability: vi.fn(),
    updateLiability: vi.fn(),
    setAssetToDelete: vi.fn(),
    setLiabilityToDelete: vi.fn(),
  };
  render(
    <AssetsLiabilitiesSection
      {...handlers}
      assets={[
        {
          id: 'a',
          name: 'Family home',
          type: 'property',
          value: 300000,
          ownershipType: 'sole',
          provider: '',
          description: '',
        },
      ]}
      liabilities={[
        {
          id: 'l',
          name: 'Bond',
          type: 'mortgage',
          provider: 'Bank',
          description: '',
          outstandingBalance: 80000,
          monthlyPayment: 1000,
          interestRate: 5,
        },
      ]}
      assetToDelete={null}
      liabilityToDelete={null}
      assetsInEditMode={new Set()}
      liabilitiesInEditMode={new Set()}
      formatCurrency={(v) => 'R' + v}
    />,
  );
  expect(screen.getByText('R220000')).toBeTruthy();
  expect(screen.getByText('Family home')).toBeTruthy();
  expect(screen.getByText('Bond')).toBeTruthy();
  fireEvent.click(screen.getByText('Add liability'));
  fireEvent.click(screen.getByText('Add asset'));
  expect(handlers.addLiability).toHaveBeenCalledOnce();
  expect(handlers.addAsset).toHaveBeenCalledOnce();
});

it('compares older to newer even when selected in reverse, using inline snapshots if the server has no fields', async () => {
  vi.mocked(api.get).mockResolvedValue({ fields: [] });
  const entry = (id: string, date: string, value: string) => ({
    id,
    extractedAt: date,
    confidence: 0.9,
    status: 'completed' as const,
    fieldsMapped: 1,
    warningCount: 0,
    wasApplied: true,
    fieldMappingsSnapshot: [{ k: 'plan', f: 'p', n: 'Plan', v: value, c: 0.9 }],
  });
  render(
    <ExtractionHistoryPanel
      policyId="p"
      clientId="c"
      initialHistory={[entry('new', '2026-03-01', 'Premium'), entry('old', '2026-02-01', 'Basic')]}
    />,
  );
  fireEvent.click(screen.getByText('2 previous extractions'));
  const choices = screen.getAllByTitle('Select for comparison');
  fireEvent.click(choices[0]);
  expect(screen.getByText('Compare').hasAttribute('disabled')).toBe(true);
  fireEvent.click(choices[1]);
  fireEvent.click(screen.getByText('Compare'));
  expect(await screen.findByText('Premium')).toBeTruthy();
  expect(screen.getByText('Basic')).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith(expect.stringContaining('leftId=old&rightId=new'));
});
