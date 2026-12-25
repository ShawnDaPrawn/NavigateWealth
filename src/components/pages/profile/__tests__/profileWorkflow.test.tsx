import { createContext, useContext } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ProfilePage } from '../../ProfilePage';
import { DocumentUpload } from '../DocumentUpload';
import { EditableListItem } from '../EditableListItem';
import { TextField } from '../FormField';
import { FormSection } from '../FormSection';
import { IdentityDocumentActions } from '../IdentityDocumentActions';
import { ProfileNavigation } from '../ProfileNavigation';
import {
  createAsset,
  createBankAccount,
  createLiability,
  createChronicCondition,
  createIdentityDocument,
} from '../profileHandlers';

const AccountId = createContext('client-1');
const { get, post, sessionId } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  sessionId: vi.fn(() => 'client-1'),
}));

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: useContext(AccountId) }, updateUser: vi.fn() }),
}));
vi.mock('@/utils/auth/authService', () => ({
  getSession: async () => ({ user: { id: sessionId() }, access_token: 'test-token' }),
}));
vi.mock('../../portfolio/hooks', () => ({ usePortfolioSummary: () => ({}) }));
vi.mock('@/utils/api/client', () => ({
  api: { get, post },
}));

function openProfile(tab: string, savedFields: Record<string, unknown> = {}) {
  post.mockReset();
  get.mockResolvedValue({
    success: true,
    data: {
      firstName: 'Alex',
      employmentStatus: 'employed',
      assets: [{ ...createAsset(), name: 'Car', value: 500 }],
      liabilities: [{ ...createLiability(), name: 'Loan', outstandingBalance: 850 }],
      ...savedFields,
    },
  });
  const router = createMemoryRouter([{ path: '/', element: <ProfilePage /> }], {
    initialEntries: ['/?tab=' + tab],
  });
  render(<RouterProvider router={router} />);
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('starts a risk assessment from quick navigation and tracks unsaved answers', async () => {
  openProfile('personal');
  expect(await screen.findByDisplayValue('Alex')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Risk profile/ }));
  expect(screen.getByText('No risk assessment completed')).toBeTruthy();
  click('Start Assessment');
  fireEvent.click(screen.getByText('Less than 2 years'));
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
});

it('saves only the edited field and clears the profile change indicator', async () => {
  openProfile('personal');
  fireEvent.change(await screen.findByDisplayValue('Alex'), { target: { value: 'Alice' } });
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  await expectSavedPatch({ firstName: 'Alice' });
  expect(screen.queryByText('Unsaved changes')).toBeNull();
});

it('clears the prior account’s unsaved profile immediately on a session switch', async () => {
  post.mockReset();
  get.mockResolvedValueOnce({ success: true, data: { firstName: 'Alex' } });
  const router = createMemoryRouter([{ path: '/profile', element: <ProfilePage /> }], {
    initialEntries: ['/profile?tab=personal'],
  });
  const profile = (id: string) => (
    <AccountId.Provider value={id}>
      <RouterProvider router={router} />
    </AccountId.Provider>
  );
  const { rerender } = render(profile('client-1'));
  fireEvent.change(await screen.findByDisplayValue('Alex'), { target: { value: 'Private draft' } });
  expect(screen.getByText('Unsaved changes')).toBeTruthy();

  sessionId.mockReturnValueOnce('client-2');
  get.mockResolvedValueOnce({ success: true, data: { firstName: 'Sam' } });
  rerender(profile('client-2'));
  expect(screen.queryByDisplayValue('Private draft')).toBeNull();
  expect(await screen.findByDisplayValue('Sam')).toBeTruthy();
  expect(get).toHaveBeenLastCalledWith(
    '/profile/personal-info?key=user_profile%3Aclient-2%3Apersonal_info',
  );
  expect(screen.queryByText('Unsaved changes')).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it('prevents duplicate bank account drafts and cancels an empty account', async () => {
  openProfile('banking');
  const add = await screen.findByRole('button', { name: 'Add Account' });
  fireEvent.click(add);
  expect(add.hasAttribute('disabled')).toBe(true);
  expect(screen.getByPlaceholderText('Enter account number')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  click('Cancel');
  expect(add.hasAttribute('disabled')).toBe(false);
  expect(screen.queryByPlaceholderText('Enter account number')).toBeNull();
});

it('opens the assets deep link and subtracts debt from the captured asset value', async () => {
  openProfile('assets');
  expect(await screen.findByText('Negative net worth')).toBeTruthy();
  expect(screen.getByText('Manual Assets')).toBeTruthy();
  expect(screen.getByText('Car')).toBeTruthy();
  expect(screen.getByText('Loan')).toBeTruthy();
  expect(screen.getByText('Balance Sheet Position').nextElementSibling?.textContent).toMatch(
    /-.*350/,
  );
});

it('forwards section IDs and preserves a validation error while editing', () => {
  const onSectionChange = vi.fn(),
    onChange = vi.fn(),
    onSave = vi.fn(),
    onAdd = vi.fn();
  render(
    <>
      <ProfileNavigation activeSection="personal" onSectionChange={onSectionChange} />
      <FormSection title="Family members" onAdd={onAdd}>
        <EditableListItem
          isEditing
          isSaveDisabled
          onSave={onSave}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
        >
          <TextField
            label="Name"
            value=""
            error="Missing family name"
            hint="As on ID"
            onChange={onChange}
          />
        </EditableListItem>
      </FormSection>
    </>,
  );
  click('Family');
  expect(onSectionChange).toHaveBeenCalledWith('family');
  click('Add');
  expect(onAdd).toHaveBeenCalledOnce();
  expect(screen.getByText('Missing family name')).toBeTruthy();
  expect(screen.queryByText('As on ID')).toBeNull();
  click('Save');
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Taylor' } });
  expect(onChange).toHaveBeenCalledWith('Taylor');
});

it('allows cancelling an invalid identity document but blocks saving', () => {
  const onSave = vi.fn(),
    onCancel = vi.fn();
  render(<IdentityDocumentActions isValid={false} onSave={onSave} onCancel={onCancel} />);
  click('Save');
  click('Cancel');
  expect(onSave).not.toHaveBeenCalled();
  expect(onCancel).toHaveBeenCalledOnce();
});

it('rejects the wrong MIME type and accepts a PDF', () => {
  const onUpload = vi.fn();
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  try {
    const { container } = render(
      <DocumentUpload label="Proof" onUpload={onUpload} accept=".pdf" />,
    );
    const input = container.querySelector('input')!;
    const pdf = new File(['data'], 'proof.pdf', { type: 'application/pdf' });
    fireEvent.change(input, {
      target: { files: [new File(['txt'], 'text.pdf', { type: 'text/plain' })] },
    });
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('.pdf'));
    expect(onUpload).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [pdf] } });
    expect(onUpload).toHaveBeenCalledWith(pdf);
  } finally {
    alert.mockRestore();
  }
});

it.each([
  ['family', 'Add a family member', 'Enter full name', 'Casey'],
  ['identity', 'Add National ID', 'Enter ID number', '1234'],
  ['employment', 'Add a new employer', 'Company name', 'Example Co'],
])('keeps incomplete %s entries in edit mode', async (tab, action, placeholder, value) => {
  openProfile(tab);
  const add =
    tab === 'family'
      ? await screen.findByRole('button', { name: action })
      : await screen.findByTitle(action);
  fireEvent.click(add);
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  expect(screen.getByDisplayValue(value)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  expect(add.hasAttribute('disabled')).toBe(true);
});

it('only shows the condition editor after a health declaration', async () => {
  openProfile('health');
  const title = await screen.findByText('Health Conditions');
  expect(screen.queryByText('Manage Health Conditions')).toBeNull();
  fireEvent.click(title.parentElement!.parentElement!.querySelector('[role="switch"]')!);
  click('Add Condition');
  fireEvent.change(screen.getByPlaceholderText('e.g., Diabetes, Hypertension'), {
    target: { value: 'Asthma' },
  });
  expect(screen.getByDisplayValue('Asthma')).toBeTruthy();
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
});

function editFields(changes: Record<string, string>) {
  for (const [id, value] of Object.entries(changes)) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
}

async function expectSavedPatch(data: Record<string, unknown>) {
  // Exercise the whole notice lifetime before the test window is torn down.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await act(async () => click('Save changes'));
    expect(screen.getByText('Saved')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByText('Saved')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
  expect(post).toHaveBeenCalledExactlyOnceWith('/profile/personal-info', {
    key: 'user_profile:client-1:personal_info',
    mode: 'merge',
    data,
  });
}

it('rejects excessive take-home pay, then calculates annual amounts from the corrected pay', async () => {
  openProfile('personal');
  await screen.findByDisplayValue('Alex');
  const gross = screen.getByLabelText(/Gross Monthly Income/);
  const net = screen.getByLabelText(/Net Monthly Income/);
  editFields({ grossIncome: '12500', netIncome: '13000' });
  fireEvent.blur(net);
  expect(screen.getByText(/cannot exceed gross income/)).toBeTruthy();
  click('Save changes');
  expect(screen.getByText(/Please correct this before saving/)).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  fireEvent.blur(gross);
  expect(screen.getByText(/cannot exceed gross income/)).toBeTruthy();
  editFields({ netIncome: '10250.50' });
  fireEvent.blur(net);
  expect(screen.queryByText(/cannot exceed gross income/)).toBeNull();
  await expectSavedPatch({
    grossIncome: 12500,
    netIncome: 10250.5,
    grossAnnualIncome: 150000,
    netAnnualIncome: 123006,
  });
});

it('persists amended annual amounts separately from monthly pay and keeps document numbers distinct', async () => {
  openProfile('personal', { grossIncome: 10000, netIncome: 8500 });
  await screen.findByDisplayValue('Alex');
  const fields = {
    middleName: 'Rae',
    lastName: 'Nkosi',
    dateOfBirth: '1990-01-03',
    nationality: 'South African',
    taxNumber: '0012345678',
    idNumber: '0012345678901',
    passportNumber: 'A123456',
    workPermitNumber: 'W0007',
  };
  editFields({ ...fields, grossAnnualIncome: '123456', netAnnualIncome: '102500' });
  await expectSavedPatch({ ...fields, grossAnnualIncome: 123456, netAnnualIncome: 102500 });
});

it('saves distinct emergency and personal contacts without changing the sign-in email', async () => {
  openProfile('contact', { email: 'login@example.test' });
  await screen.findByText('Emergency Contact');
  expect(screen.getByDisplayValue('login@example.test').hasAttribute('readonly')).toBe(true);
  const fields = {
    secondaryEmail: 'second@example.test',
    phoneNumber: '0110000001',
    alternativePhone: '0110000002',
    emergencyContactName: 'Sam',
    emergencyContactRelationship: 'Parent',
    emergencyContactPhone: '0110000003',
    emergencyContactEmail: 'parent@example.test',
  };
  editFields(fields);
  await expectSavedPatch(fields);
});

it('keeps residential and office addresses separate and preserves leading zeros in postal codes', async () => {
  openProfile('address');
  await screen.findByText('Residential Address');
  const fields = {
    residentialAddressLine1: '1 Long Road',
    residentialAddressLine2: 'Flat 2',
    residentialSuburb: 'Arcadia',
    residentialCity: 'Pretoria',
    residentialPostalCode: '0083',
    residentialCountry: 'ZA',
    workAddressLine1: '25 Park Road',
    workAddressLine2: 'Unit 1',
    workSuburb: 'Gardens',
    workCity: 'Cape Town',
    workPostalCode: '8001',
    workCountry: 'ZA',
  };
  editFields(fields);
  await expectSavedPatch(fields);
});

const bankAccount = {
  ...createBankAccount(),
  id: 'local',
  accountHolderName: 'Alex J',
  accountNumber: '00123456',
  bankName: 'Other',
  customBankName: 'Local Mutual',
  customBranchCode: '012345',
};

it('requires a custom branch code and saves edits against the correct bank account', async () => {
  openProfile('banking', { bankAccounts: [bankAccount] });
  await screen.findByText('Alex J');
  click('Edit');
  editFields({ 'custom-branch-local': '' });
  expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  editFields({
    'holder-local': 'Alex Jay',
    'custom-bank-local': 'City Bank',
    'custom-branch-local': '003214',
    'account-num-local': '0001234',
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set as primary bank account' }));
  click('Save');
  expect(screen.getByText('Primary')).toBeTruthy();
  expect(screen.getByText('City Bank')).toBeTruthy();
  await expectSavedPatch({
    bankAccounts: [
      {
        ...bankAccount,
        accountHolderName: 'Alex Jay',
        accountNumber: '0001234',
        customBankName: 'City Bank',
        customBranchCode: '003214',
        isPrimary: true,
      },
    ],
  });
});

it('rejects oversized proof before upload and requires confirmation to remove an uploaded document', async () => {
  const request = vi.fn(async () => Response.json({ path: 'client-1/proof.pdf' }));
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  vi.stubGlobal('fetch', request);
  try {
    openProfile('banking', { bankAccounts: [bankAccount] });
    await screen.findByText('Alex J');
    click('Edit');
    const input = screen.getByLabelText('Proof of Bank Document');
    const large = new File(['data'], 'oversize.pdf', { type: 'application/pdf' });
    Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
    const choose = vi.spyOn(input, 'click');
    click('Choose File');
    expect(choose).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { files: [large] } });
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('10MB'));
    expect(request).not.toHaveBeenCalled();
    const pdf = new File(['data'], 'proof.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [pdf] } });
    expect(await screen.findByText('proof.pdf')).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/profile\/upload$/),
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer test-token' } }),
    );
    click('Replace');
    expect(choose).toHaveBeenCalledTimes(2);
    const deleteProof = within(
      screen.getByRole('button', { name: 'Replace' }).parentElement!,
    ).getByRole('button', { name: '' });
    fireEvent.click(deleteProof);
    expect(screen.getByText('Delete Proof of Bank Document')).toBeTruthy();
    click('Cancel');
    expect(screen.getByText('proof.pdf')).toBeTruthy();
    fireEvent.click(deleteProof);
    click('Delete');
    expect(screen.queryByText('proof.pdf')).toBeNull();
    expect(screen.getByText('Upload Proof of Bank')).toBeTruthy();
  } finally {
    alert.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('only saves proof of residence after storage accepts the file for the current client', async () => {
  openProfile('address');
  await screen.findByText('Residential Address');
  const pdf = new File(['lease'], 'lease.pdf', { type: 'application/pdf' });
  const input = screen.getByLabelText(/Click to upload proof of residence/);
  const submit = () => fireEvent.change(input, { target: { files: [pdf] } });
  post.mockRejectedValueOnce(new Error('Upload failed'));
  submit();
  expect(post).toHaveBeenCalledWith('/profile/upload', expect.any(FormData), expect.any(Object));
  const form = post.mock.calls[0][1] as FormData;
  expect(form.get('file')).toBe(pdf);
  expect(form.get('userId')).toBe('client-1');
  await screen.findByRole('button', { name: 'Save changes' });
  expect(screen.queryByText('lease.pdf')).toBeNull();
  expect(screen.queryByText('Unsaved changes')).toBeNull();
  post.mockResolvedValueOnce({ success: true, path: 'client-1/123_lease.pdf' });
  submit();
  expect(await screen.findByText('lease.pdf')).toBeTruthy();
  post.mockClear();
  await expectSavedPatch({
    proofOfResidenceUploaded: true,
    proofOfResidenceFileName: 'lease.pdf',
    proofOfResidencePath: 'client-1/123_lease.pdf',
  });
});

it('clears the persisted proof path and filename when the user removes their previous proof', async () => {
  openProfile('address', {
    proofOfResidenceUploaded: true,
    proofOfResidenceFileName: 'bill.pdf',
    proofOfResidencePath: 'client-1/bill.pdf',
  });
  await screen.findByText('bill.pdf');
  const actions = within(screen.getByRole('button', { name: 'Edit' }).parentElement!);
  fireEvent.click(actions.getByRole('button', { name: '' }));
  click('Delete');
  await expectSavedPatch({
    proofOfResidenceUploaded: false,
    proofOfResidenceFileName: '',
    proofOfResidencePath: '',
  });
});

const passport = {
  ...createIdentityDocument('passport', 'passport.pdf', 1024),
  id: 'passport',
  number: 'P000123',
  expiryDate: '2035-03-01',
  isVerified: true,
};

it('rejects invalid uploads, then saves the ID and its authenticated upload without changing a passport', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ path: 'client-1/id.pdf' }));
  vi.stubGlobal('fetch', request);
  try {
    openProfile('identity', { identityDocuments: [passport] });
    fireEvent.click(await screen.findByTitle('Add National ID'));
    fireEvent.change(screen.getByPlaceholderText('Enter ID number'), {
      target: { value: '0012345678901' },
    });
    const choose = (file: File) =>
      fireEvent.change(screen.getByLabelText(/Click to upload national id card/), {
        target: { files: [file] },
      });
    choose(new File(['text'], 'invalid.pdf', { type: 'text/plain' }));
    const large = new File(['large'], 'large.pdf', { type: 'application/pdf' });
    Object.defineProperty(large, 'size', { value: 5 * 1024 * 1024 + 1 });
    choose(large);
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    const file = new File(['test'], 'id.pdf', { type: 'application/pdf' });
    choose(file);
    expect(await screen.findByText('id.pdf')).toBeTruthy();
    expect(request).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\/profile\/upload$/),
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer test-token' } }),
    );
    const body = request.mock.calls[0][1].body as FormData;
    expect(body.get('file')).toBe(file);
    expect(body.get('userId')).toBe('client-1');
    click('Save');
    expect(screen.getByTitle('National ID already added').hasAttribute('disabled')).toBe(true);
    await expectSavedPatch({
      identityDocuments: [
        passport,
        expect.objectContaining({
          type: 'national-id',
          number: '0012345678901',
          fileName: 'id.pdf',
          fileSize: file.size,
          fileUrl: 'client-1/id.pdf',
          isVerified: false,
          uploadDate: expect.any(String),
        }),
      ],
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('replaces a verified passport file and expiry and requires fresh verification', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ path: 'client-1/renewal.png' })),
  );
  try {
    openProfile('identity', { identityDocuments: [passport] });
    await screen.findByText('Verified');
    click('Edit');
    click('Remove');
    expect(screen.queryByText('passport.pdf')).toBeNull();
    const expiryDate = '2040-06-01';
    fireEvent.change(screen.getByDisplayValue(passport.expiryDate), {
      target: { value: expiryDate },
    });
    const file = new File(['new'], 'renewal.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Click to upload passport/), {
      target: { files: [file] },
    });
    await screen.findByText('renewal.png');
    click('Save');
    expect(screen.queryByText('Verified')).toBeNull();
    await expectSavedPatch({
      identityDocuments: [
        {
          ...passport,
          expiryDate,
          fileName: file.name,
          fileSize: file.size,
          fileUrl: 'client-1/renewal.png',
          uploadDate: expect.any(String),
          isVerified: false,
        },
      ],
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

function deleteBesideEdit() {
  const actions = within(screen.getByRole('button', { name: 'Edit' }).parentElement!);
  fireEvent.click(actions.getByRole('button', { name: '' }));
}

it('discards empty licence drafts but requires confirmation to delete a saved passport', async () => {
  openProfile('identity', { identityDocuments: [passport] });
  fireEvent.click(await screen.findByTitle("Add Driver's License"));
  expect(screen.getByPlaceholderText('Enter license number')).toBeTruthy();
  click('Cancel');
  expect(screen.queryByText("Driver's License")).toBeNull();
  click('Edit');
  click('Cancel');
  expect(screen.getByText('passport.pdf')).toBeTruthy();
  deleteBesideEdit();
  expect(screen.getByText('Delete Identity Document')).toBeTruthy();
  click('Cancel');
  expect(screen.getByText('ID: P000123')).toBeTruthy();
  deleteBesideEdit();
  click('Delete');
  expect(screen.getByText('Verify Your Identity')).toBeTruthy();
  await expectSavedPatch({ identityDocuments: [] });
});

const condition = {
  ...createChronicCondition(),
  id: 'condition',
  conditionName: 'Asthma',
  monthDiagnosed: 'May',
  yearDiagnosed: '2019',
};

it('submits corrected health measurements, diagnosis and treatment for the same condition', async () => {
  openProfile('health', { hasChronicConditions: true, chronicConditions: [condition] });
  await screen.findByText('Diagnosed: May 2019');
  click('Edit');
  editFields({
    height: '171.5',
    weight: '63.25',
    'condition-year-condition': '2020',
    'condition-doctor-condition': 'Dr Example',
  });
  fireEvent.click(screen.getByRole('switch', { name: 'Currently on Treatment?' }));
  click('Save');
  expect(screen.getByText('Diagnosed: May 2020')).toBeTruthy();
  expect(screen.getByText('Currently on treatment')).toBeTruthy();
  await expectSavedPatch({
    height: 171.5,
    weight: 63.25,
    chronicConditions: [
      { ...condition, yearDiagnosed: '2020', treatingDoctor: 'Dr Example', onTreatment: true },
    ],
  });
});

it('preserves a condition on cancellation and removes it only after confirmation', async () => {
  openProfile('health', { hasChronicConditions: true, chronicConditions: [condition] });
  await screen.findByText('Asthma');
  click('Add Condition');
  click('Cancel');
  deleteBesideEdit();
  expect(screen.getByText('Delete Health Condition')).toBeTruthy();
  click('Cancel');
  expect(screen.getByText('Asthma')).toBeTruthy();
  deleteBesideEdit();
  click('Delete');
  expect(screen.queryByText('Asthma')).toBeNull();
  await expectSavedPatch({ chronicConditions: [] });
});
