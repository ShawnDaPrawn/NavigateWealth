/**
 * ClientProfileViewerFull — Render / Characterization Test (Phase 4)
 * ===================================================================
 *
 * Locks the mount contract and the always-visible "Personal Info" section
 * navigation tab for this 1,052-line Phase 6 decomposition target.
 *
 * useClientProfile is mocked to avoid its complex state machinery. api is
 * mocked to prevent real HTTP calls during policy-assets fetch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { UnsavedChangesRegistryProvider } from '@/components/shared/unsaved-changes/UnsavedChangesRegistry';

const { mockApiGet } = vi.hoisted(() => ({ mockApiGet: vi.fn() }));

vi.mock('@/utils/api', () => ({
  api: { get: mockApiGet, post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const profileData = {
  title: '',
  firstName: 'Test',
  middleName: '',
  lastName: 'Client',
  dateOfBirth: '',
  idNumber: '',
  idType: 'sa_id',
  gender: '',
  maritalStatus: '',
  nationality: '',
  occupation: '',
  employer: '',
  incomeSource: '',
  grossMonthlyIncome: 0,
  netMonthlyIncome: 0,
  taxNumber: '',
  email: '',
  phone: '',
  mobile: '',
  alternativeEmail: '',
  linkedIn: '',
  physicalAddress: null,
  postalAddress: null,
  riskProfile: null,
  assets: [],
  liabilities: [],
  familyMembers: [
    {
      id: 'f1',
      fullName: 'Pieter van Wyk',
      relationship: 'Spouse',
      dateOfBirth: '1977-02-02',
      gender: 'Male',
      idPassportNumber: '7702025555088',
      isFinanciallyDependent: false,
    },
  ],
  residentialAddressLine1: '14 Jacaranda Street',
  residentialCity: 'Pretoria',
  bankAccounts: [],
  employers: [],
  chronicConditions: [],
  identityDocuments: [],
  proofOfResidence: null,
  proofOfBank: null,
};

vi.mock('@/components/admin/modules/client-management/hooks/useClientProfile', () => ({
  useClientProfile: () => ({
    state: {
      profileData,
      loading: false,
      error: null,
      saving: false,
      hasChanges: false,
      assetsInEditMode: new Set(),
      liabilitiesInEditMode: new Set(),
      familyMembersInEditMode: new Set(),
      bankAccountsInEditMode: new Set(),
      employersInEditMode: new Set(),
      chronicConditionsInEditMode: new Set(),
      identityDocsInEditMode: new Set(),
      selfEmployedInEditMode: false,
      proofOfResidenceInEditMode: false,
      assetToDelete: null,
      liabilityToDelete: null,
      bankAccountToDelete: null,
      familyMemberToDelete: null,
      chronicConditionToDelete: null,
      employerToDelete: null,
      identityDocToDelete: null,
      proofOfResidenceToDelete: null,
      proofOfBankToDelete: null,
      assessmentStarted: false,
      incomeValidationError: null,
    },
    actions: new Proxy(
      {},
      {
        get: () => vi.fn(),
      },
    ),
  }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ClientProfileViewerFull } from '../ClientProfileViewerFull';

const minimalClient = { id: 'c-1', name: 'Test Client', email: 'mail@example.test' };
const onOpenTab = vi.fn();

function renderClientProfileViewer(url = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <UnsavedChangesRegistryProvider>
            <ClientProfileViewerFull clientData={minimalClient as never} onOpenTab={onOpenTab} />
          </UnsavedChangesRegistryProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );

  return { router, ...render(<RouterProvider router={router} />) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApiGet.mockResolvedValue({ policies: [] });
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ClientProfileViewerFull', () => {
  it('mounts and shows the core profile section nav tabs', async () => {
    const { container } = renderClientProfileViewer();

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Personal info' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Contact details' })).toBeTruthy();
    });

    expect(container).toBeTruthy();
  }, 30000);

  it('shows the section card in view mode, with Edit swapping in the form', async () => {
    renderClientProfileViewer();
    const card = await screen.findByRole('region', { name: 'Personal info' });
    expect(within(card).getByText('First name')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Personal info' })).toBeNull();
  }, 30000);

  it('keeps the open section in the address', async () => {
    const { router } = renderClientProfileViewer('/?psec=contact');
    expect(await screen.findByRole('region', { name: 'Contact details' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Address' }));
    await waitFor(() => expect(router.state.location.search).toBe('?psec=address'));
  }, 30000);

  // Staff could type another one here. It was stored, and every email still
  // went to the address of the account.
  it('shows the address their mail goes to, and where that is changed', async () => {
    renderClientProfileViewer('/?psec=contact');
    const card = await screen.findByRole('region', { name: 'Contact details' });
    expect(within(card).getByText('mail@example.test')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    const email = await screen.findByDisplayValue<HTMLInputElement>('mail@example.test');
    expect(email.labels?.[0].textContent).toBe('Email');
    expect(email.readOnly).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Change it on the Security tab' }));
    expect(onOpenTab).toHaveBeenCalledExactlyOnceWith('security');
  }, 30000);

  it('shows each list section as a read-only table with Add and Edit', async () => {
    renderClientProfileViewer('/?psec=family');
    const card = await screen.findByRole('region', { name: 'Family members' });
    expect(within(card).getByText('Pieter van Wyk')).toBeTruthy();
    // ID numbers are masked in the view.
    expect(within(card).getByText('•••• 5088')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Add family member' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Family members' })).toBeNull(),
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  }, 30000);

  it('shows the address as a view card', async () => {
    renderClientProfileViewer('/?psec=address');
    const card = await screen.findByRole('region', { name: 'Address' });
    expect(within(card).getByText('14 Jacaranda Street')).toBeTruthy();
    expect(within(card).getByText('Work address')).toBeTruthy();
    // A record saved before the postal address existed reads as "same as residential".
    expect(within(card).getByText('Same as residential address')).toBeTruthy();
  }, 30000);

  it('has no compliance section: the compliance record lives in the Compliance tab', async () => {
    renderClientProfileViewer('/?psec=personal');
    const rail = await screen.findByRole('navigation', { name: 'Personal details sections' });
    expect(within(rail).queryByRole('button', { name: 'Compliance' })).toBeNull();
    expect(within(rail).getByRole('button', { name: 'KYC' })).toBeTruthy();
  }, 30000);

  it('shows planning for a client with nothing recorded yet', async () => {
    renderClientProfileViewer('/?psec=planning');
    const card = await screen.findByRole('region', { name: 'Planning' });
    expect(within(card).getByText('Planning profile')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    expect(
      await screen.findByText('Investment goals are captured in Goals on the Investments tab'),
    ).toBeTruthy();
  }, 30000);
});
