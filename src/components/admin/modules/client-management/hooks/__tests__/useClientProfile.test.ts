import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { useClientProfile } from '../useClientProfile';
import type { Client } from '../../types';
import { defaultProfileExtensionFields } from '../../../../../../shared/client-profile';
import { emptyComplianceReview } from '../../../../../../shared/compliance';

const mockFetchQuery = vi.fn();
const mockSetQueryData = vi.fn();
const mockInvalidateQueries = vi.fn();
const mockQueryClient = {
  fetchQuery: mockFetchQuery,
  setQueryData: mockSetQueryData,
  invalidateQueries: mockInvalidateQueries,
};

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockQueryClient,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const mockUpdateClientProfile = vi.fn();
const mockFetchClientProfile = vi.fn();

vi.mock('../../api', () => ({
  clientApi: {
    updateClientProfile: (...args: unknown[]) => mockUpdateClientProfile(...args),
    fetchClientProfile: (...args: unknown[]) => mockFetchClientProfile(...args),
  },
  getClientProfileQueryOptions: (userId: string) => ({
    queryKey: ['client-profile', userId],
    queryFn: () => mockFetchClientProfile(userId),
  }),
}));

vi.mock('../queryKeys', () => ({
  clientKeys: {
    lists: () => ['clients'],
    detail: (id: string) => ['clients', id],
  },
}));

const MINIMAL_CLIENT: Client = {
  id: 'user-001',
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane.doe@example.com',
  preferredName: 'Jane',
  createdAt: '2024-01-01T00:00:00Z',
  applicationStatus: 'active',
  deleted: false,
  suspended: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  // fetchQuery resolves to null (no stored profile) → triggers fallback
  mockFetchQuery.mockResolvedValue(null);
});

describe('useClientProfile', () => {
  it('initializes with loading true and no error', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.loading).toBe(true);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.hasChanges).toBe(false);
  });

  it('initializes profileData firstName/lastName from clientData', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.profileData.firstName).toBe('Jane');
    expect(result.current.state.profileData.lastName).toBe('Doe');
    expect(result.current.state.profileData.email).toBe('jane.doe@example.com');
  });

  it('initializes profileData with South African defaults', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.profileData.nationality).toBe('South Africa');
    expect(result.current.state.profileData.idCountry).toBe('South Africa');
    expect(result.current.state.profileData.residentialCountry).toBe('South Africa');
  });

  it('initializes arrays as empty', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.profileData.assets).toEqual([]);
    expect(result.current.state.profileData.liabilities).toEqual([]);
    expect(result.current.state.profileData.familyMembers).toEqual([]);
    expect(result.current.state.profileData.bankAccounts).toEqual([]);
    expect(result.current.state.profileData.employers).toEqual([]);
    expect(result.current.state.profileData.chronicConditions).toEqual([]);
    expect(result.current.state.profileData.identityDocuments).toEqual([]);
  });

  it('initializes edit-mode sets as empty', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.assetsInEditMode.size).toBe(0);
    expect(result.current.state.liabilitiesInEditMode.size).toBe(0);
    expect(result.current.state.familyMembersInEditMode.size).toBe(0);
    expect(result.current.state.bankAccountsInEditMode.size).toBe(0);
  });

  it('initializes delete confirmation states as null/false', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.assetToDelete).toBeNull();
    expect(result.current.state.liabilityToDelete).toBeNull();
    expect(result.current.state.bankAccountToDelete).toBeNull();
    expect(result.current.state.familyMemberToDelete).toBeNull();
    expect(result.current.state.proofOfResidenceToDelete).toBe(false);
  });

  it('returns all expected action handlers', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    const { actions } = result.current;
    expect(typeof actions.handleInputChange).toBe('function');
    expect(typeof actions.handleSave).toBe('function');
    expect(typeof actions.handleDiscard).toBe('function');
    expect(typeof actions.addAsset).toBe('function');
    expect(typeof actions.addLiability).toBe('function');
    expect(typeof actions.addFamilyMember).toBe('function');
    expect(typeof actions.addBankAccount).toBe('function');
    expect(typeof actions.addEmployer).toBe('function');
    expect(typeof actions.addChronicCondition).toBe('function');
    expect(typeof actions.addIdentityDocument).toBe('function');
  });

  it('handleInputChange updates a top-level field and marks dirty', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.handleInputChange('firstName', 'Alice');
    });
    expect(result.current.state.profileData.firstName).toBe('Alice');
    expect(result.current.state.hasChanges).toBe(true);
  });

  it('handleInputChange on grossMonthlyIncome auto-calculates annual income', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.handleInputChange('grossMonthlyIncome', 10000);
    });
    expect(result.current.state.profileData.grossMonthlyIncome).toBe(10000);
    expect(result.current.state.profileData.grossAnnualIncome).toBe(120000);
  });

  it('handleInputChange on netMonthlyIncome auto-calculates annual income', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.handleInputChange('netMonthlyIncome', 8000);
    });
    expect(result.current.state.profileData.netAnnualIncome).toBe(96000);
  });

  it('addAsset adds a new asset to the list and marks dirty', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    expect(result.current.state.profileData.assets.length).toBe(1);
    expect(result.current.state.hasChanges).toBe(true);
  });

  it('addAsset puts new asset into edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    const assetId = result.current.state.profileData.assets[0].id;
    expect(result.current.state.assetsInEditMode.has(assetId)).toBe(true);
  });

  it('confirmDeleteAsset sets assetToDelete', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    const assetId = result.current.state.profileData.assets[0].id;
    act(() => {
      result.current.actions.confirmDeleteAsset(assetId);
    });
    expect(result.current.state.assetToDelete).toBe(assetId);
  });

  it('removeAsset removes the confirmed asset', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    const assetId = result.current.state.profileData.assets[0].id;
    act(() => {
      result.current.actions.confirmDeleteAsset(assetId);
    });
    act(() => {
      result.current.actions.removeAsset();
    });
    expect(result.current.state.profileData.assets.length).toBe(0);
    expect(result.current.state.assetToDelete).toBeNull();
  });

  it('editAsset marks asset as in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    const assetId = result.current.state.profileData.assets[0].id;
    act(() => {
      result.current.actions.cancelEditAsset(assetId);
    });
    expect(result.current.state.assetsInEditMode.has(assetId)).toBe(false);
    act(() => {
      result.current.actions.editAsset(assetId);
    });
    expect(result.current.state.assetsInEditMode.has(assetId)).toBe(true);
  });

  it('updateAsset updates a field on the asset', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addAsset();
    });
    const assetId = result.current.state.profileData.assets[0].id;
    act(() => {
      result.current.actions.updateAsset(assetId, { name: 'My House', value: 500000 });
    });
    const updated = result.current.state.profileData.assets.find((a) => a.id === assetId);
    expect(updated?.name).toBe('My House');
    expect(updated?.value).toBe(500000);
  });

  it('addLiability adds a new liability in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addLiability();
    });
    expect(result.current.state.profileData.liabilities.length).toBe(1);
    const id = result.current.state.profileData.liabilities[0].id;
    expect(result.current.state.liabilitiesInEditMode.has(id)).toBe(true);
  });

  it('confirmDeleteLiability then removeLiability clears the item', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addLiability();
    });
    const id = result.current.state.profileData.liabilities[0].id;
    act(() => {
      result.current.actions.confirmDeleteLiability(id);
    });
    act(() => {
      result.current.actions.removeLiability();
    });
    expect(result.current.state.profileData.liabilities.length).toBe(0);
  });

  it('addFamilyMember adds a new family member in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addFamilyMember();
    });
    expect(result.current.state.profileData.familyMembers.length).toBe(1);
    const id = result.current.state.profileData.familyMembers[0].id;
    expect(result.current.state.familyMembersInEditMode.has(id)).toBe(true);
  });

  it('updateFamilyMember updates a field on the member', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addFamilyMember();
    });
    const id = result.current.state.profileData.familyMembers[0].id;
    act(() => {
      result.current.actions.updateFamilyMember(id, { fullName: 'Bob Doe' });
    });
    const member = result.current.state.profileData.familyMembers.find((m) => m.id === id);
    expect(member?.fullName).toBe('Bob Doe');
  });

  it('addBankAccount adds a new bank account in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addBankAccount();
    });
    expect(result.current.state.profileData.bankAccounts.length).toBe(1);
    const id = result.current.state.profileData.bankAccounts[0].id;
    expect(result.current.state.bankAccountsInEditMode.has(id)).toBe(true);
  });

  it('addEmployer adds a new employer in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addEmployer();
    });
    expect(result.current.state.profileData.employers.length).toBe(1);
    const id = result.current.state.profileData.employers[0].id;
    expect(result.current.state.employersInEditMode.has(id)).toBe(true);
  });

  it('addChronicCondition turns on "has chronic conditions", or the row is hidden', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.state.profileData.hasChronicConditions).toBe(false);
    act(() => {
      result.current.actions.addChronicCondition();
    });
    expect(result.current.state.profileData.hasChronicConditions).toBe(true);
  });

  it('addChronicCondition adds a new condition in edit mode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addChronicCondition();
    });
    expect(result.current.state.profileData.chronicConditions.length).toBe(1);
  });

  it('addIdentityDocument adds a new document', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addIdentityDocument('national-id');
    });
    expect(result.current.state.profileData.identityDocuments.length).toBe(1);
    const doc = result.current.state.profileData.identityDocuments[0];
    expect(doc.type).toBe('national-id');
    expect(doc.countryOfIssue).toBe('South Africa');
  });

  it('addIdentityDocument rejects duplicate document type', async () => {
    const { toast } = await import('sonner');
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addIdentityDocument('passport');
    });
    act(() => {
      result.current.actions.addIdentityDocument('passport');
    });
    expect(result.current.state.profileData.identityDocuments.length).toBe(1);
    expect(toast.error).toHaveBeenCalled();
  });

  it('hasDocumentType returns true for existing document type', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.addIdentityDocument('drivers-license');
    });
    expect(result.current.actions.hasDocumentType('drivers-license')).toBe(true);
    expect(result.current.actions.hasDocumentType('passport')).toBe(false);
  });

  it('getDocumentTypeLabel returns a non-empty label', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.actions.getDocumentTypeLabel('national-id').length).toBeGreaterThan(0);
    expect(result.current.actions.getDocumentTypeLabel('passport').length).toBeGreaterThan(0);
  });

  it('getDocumentTypeIcon returns a non-null icon', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    expect(result.current.actions.getDocumentTypeIcon('national-id')).toBeTruthy();
  });

  it('updateRiskQuestion sets a question score', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.updateRiskQuestion(1, 3);
    });
    expect(result.current.state.profileData.riskAssessment.question1).toBe(3);
  });

  it('assessmentStarted becomes true when all 10 questions answered', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      for (let i = 1; i <= 10; i++) {
        result.current.actions.updateRiskQuestion(i, 2);
      }
    });
    expect(result.current.state.assessmentStarted).toBe(true);
  });

  it('handleSave returns false when client has no id', async () => {
    const noIdClient = { ...MINIMAL_CLIENT, id: '' };
    const { result } = renderHook(() => useClientProfile(noIdClient));
    let returnValue: boolean | undefined;
    await act(async () => {
      returnValue = await result.current.actions.handleSave();
    });
    expect(returnValue).toBe(false);
  });

  it('handleSave calls updateClientProfile on success', async () => {
    mockUpdateClientProfile.mockResolvedValue(undefined);
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    let returnValue: boolean | undefined;
    await act(async () => {
      returnValue = await result.current.actions.handleSave();
    });
    expect(mockUpdateClientProfile).toHaveBeenCalled();
    expect(returnValue).toBe(true);
    // The open profile's header reads clientKeys.detail, so a save that only
    // refreshes the list leaves the old name on screen.
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['clients', 'user-001'] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['clients'] });
  });

  // The Compliance tab saves the compliance record on its own. This editor
  // sends the whole profile, so it must write back what is stored at save
  // time, not the copy it loaded when it opened.
  it('handleSave writes back the compliance record as stored now, not as loaded', async () => {
    mockFetchQuery.mockResolvedValue({
      firstName: 'Aaron',
      complianceReview: { schemaVersion: 1, riskRating: 'low' },
    });
    mockFetchClientProfile.mockResolvedValue({
      success: true,
      data: {
        firstName: 'Aaron',
        complianceReview: { schemaVersion: 1, riskRating: 'high' },
        complianceDeclarations: { schemaVersion: 1, isPep: 'yes' },
      },
    });
    mockUpdateClientProfile.mockResolvedValue(undefined);
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.profileData.firstName).toBe('Aaron'));
    expect(result.current.state.profileData.complianceReview.riskRating).toBe('low');

    await act(async () => {
      await result.current.actions.handleSave();
    });

    const payload = mockUpdateClientProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.complianceReview).toEqual({ schemaVersion: 1, riskRating: 'high' });
    expect(payload.complianceDeclarations).toEqual({ schemaVersion: 1, isPep: 'yes' });
  });

  it('handleSave leaves the compliance record out when none is stored', async () => {
    mockFetchClientProfile.mockResolvedValue({ success: false, data: null });
    mockUpdateClientProfile.mockResolvedValue(undefined);
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await act(async () => {
      await result.current.actions.handleSave();
    });
    const payload = mockUpdateClientProfile.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('complianceReview');
    expect(payload).not.toHaveProperty('complianceDeclarations');
  });

  it('handleSave does not write a legacy nested personalInformation back', async () => {
    mockFetchQuery.mockResolvedValue({
      firstName: 'Aaron',
      lastName: 'Teng',
      personalInformation: { firstName: 'Individual', lastName: 'Legacy' },
    });
    mockUpdateClientProfile.mockResolvedValue(undefined);
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.profileData.firstName).toBe('Aaron'));

    await act(async () => {
      await result.current.actions.handleSave();
    });

    const payload = mockUpdateClientProfile.mock.calls[0]?.[1] as {
      firstName?: string;
      personalInformation?: unknown;
    };
    expect(payload.firstName).toBe('Aaron');
    expect(payload.personalInformation).toBeUndefined();
  });

  it('handleSave returns false when updateClientProfile throws', async () => {
    mockUpdateClientProfile.mockRejectedValue(new Error('Network error'));
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    let returnValue: boolean | undefined;
    await act(async () => {
      returnValue = await result.current.actions.handleSave();
    });
    expect(returnValue).toBe(false);
  });

  it('editSelfEmployed sets selfEmployedInEditMode to true', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.editSelfEmployed();
    });
    expect(result.current.state.selfEmployedInEditMode).toBe(true);
  });

  it('cancelEditSelfEmployed resets selfEmployedInEditMode', () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    act(() => {
      result.current.actions.editSelfEmployed();
    });
    act(() => {
      result.current.actions.cancelEditSelfEmployed();
    });
    expect(result.current.state.selfEmployedInEditMode).toBe(false);
  });

  it('uses profile.personalInformation data from clientData when provided', () => {
    const clientWithProfile: Client = {
      ...MINIMAL_CLIENT,
      profile: {
        personalInformation: {
          title: 'Mrs',
          firstName: 'Clara',
          middleName: 'Anne',
          lastName: 'Smith',
          dateOfBirth: '1990-05-10',
          gender: 'Female',
          nationality: 'South African',
          taxNumber: '123456789',
          maritalStatus: 'married',
          maritalRegime: '',
          grossIncome: 50000,
          netIncome: 40000,
          grossMonthlyIncome: 50000,
          netMonthlyIncome: 40000,
          grossAnnualIncome: 600000,
          netAnnualIncome: 480000,
          email: 'clara@example.com',
          secondaryEmail: '',
          phoneNumber: '0821234567',
          alternativePhone: '',
          preferredContactMethod: 'phone',
          emergencyContactName: '',
          emergencyContactRelationship: '',
          emergencyContactPhone: '',
          emergencyContactEmail: '',
          idCountry: 'South Africa',
          idNumber: '9005100001082',
          passportCountry: '',
          passportNumber: '',
          employmentCountry: '',
          workPermitNumber: '',
          identityDocuments: [],
          residentialAddressLine1: '1 Main St',
          residentialAddressLine2: '',
          residentialSuburb: '',
          residentialCity: 'Cape Town',
          residentialProvince: 'Western Cape',
          residentialPostalCode: '8001',
          residentialCountry: 'South Africa',
          proofOfResidenceUploaded: false,
          workAddressLine1: '',
          workAddressLine2: '',
          workSuburb: '',
          workCity: '',
          workProvince: '',
          workPostalCode: '',
          workCountry: 'South Africa',
          employmentStatus: 'employed',
          employers: [],
          selfEmployedCompanyName: '',
          selfEmployedIndustry: '',
          selfEmployedDescription: '',
          additionalIncomeSources: [],
          height: 165,
          heightUnit: 'cm',
          weight: 60,
          weightUnit: 'kg',
          bloodType: 'A+',
          smokerStatus: false,
          hasChronicConditions: false,
          chronicConditions: [],
          familyMembers: [],
          bankAccounts: [],
          riskAssessment: {
            question1: 0,
            question2: 0,
            question3: 0,
            question4: 0,
            question5: 0,
            question6: 0,
            question7: 0,
            question8: 0,
            question9: 0,
            question10: 0,
            totalScore: 0,
            riskCategory: '',
            dateCompleted: '',
            canRetake: true,
          },
          assets: [],
          liabilities: [],
          ...defaultProfileExtensionFields(),
          complianceReview: emptyComplianceReview(),
        },
      },
    };
    const { result } = renderHook(() => useClientProfile(clientWithProfile));
    expect(result.current.state.profileData.firstName).toBe('Clara');
    expect(result.current.state.profileData.maritalStatus).toBe('married');
    expect(result.current.state.profileData.idNumber).toBe('9005100001082');
  });

  it('handleSave refuses an employer whose duties do not add up to 100%, even after Cancel', async () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    act(() => {
      result.current.actions.addEmployer();
    });
    const id = result.current.state.profileData.employers[0].id;
    act(() => {
      result.current.actions.updateEmployer(id, {
        employerName: 'Acme',
        jobTitle: 'Engineer',
        industry: 'Mining',
        occupationalDuties: { admin: 70, travel: 0, supervision: 0, manual: 0 },
      });
    });
    act(() => {
      result.current.actions.cancelEditEmployer(id);
    });
    expect(result.current.state.profileData.employers).toHaveLength(1);
    let saved = true;
    await act(async () => {
      saved = await result.current.actions.handleSave();
    });
    expect(saved).toBe(false);
    expect(mockUpdateClientProfile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      'Acme: Occupational duties must add up to 100% (currently 70%)',
    );
  });

  // "You have unsaved changes" has to be true when it is shown. Until 2026-12
  // it came back by itself a few seconds after every save, and the editor
  // asked "save before leaving?" with nothing to save.
  describe('unsaved changes', () => {
    const STORED = {
      firstName: 'Aaron',
      lastName: 'Teng',
      email: 'aaron@example.com',
      residentialCity: 'Pretoria',
      height: 180,
    };

    async function openStored() {
      mockFetchQuery.mockResolvedValue({ ...STORED });
      mockFetchClientProfile.mockResolvedValue({ success: true, data: { ...STORED } });
      mockUpdateClientProfile.mockResolvedValue(undefined);
      const hook = renderHook(({ client }) => useClientProfile(client), {
        initialProps: { client: MINIMAL_CLIENT },
      });
      await waitFor(() => expect(hook.result.current.state.profileData.firstName).toBe('Aaron'));
      expect(hook.result.current.state.hasChanges).toBe(false);
      return hook;
    }

    it('is not a change when a field is put back as it was', async () => {
      const { result } = await openStored();
      act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));
      expect(result.current.state.hasChanges).toBe(true);
      act(() => result.current.actions.handleInputChange('residentialCity', 'Pretoria'));
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('is not a change when a stored number is typed back in', async () => {
      const { result } = await openStored();
      act(() => result.current.actions.handleInputChange('height', '181'));
      expect(result.current.state.hasChanges).toBe(true);
      // An input hands back text, the record holds a number.
      act(() => result.current.actions.handleInputChange('height', '180'));
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('is not a change when a new row is added and cancelled', async () => {
      const { result } = await openStored();
      act(() => result.current.actions.addBankAccount());
      expect(result.current.state.hasChanges).toBe(true);
      const id = result.current.state.profileData.bankAccounts[0].id;
      act(() => result.current.actions.updateBankAccount(id, { accountType: '' as never }));
      act(() => result.current.actions.cancelEditBankAccount(id));
      expect(result.current.state.profileData.bankAccounts).toHaveLength(0);
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('restores what was on screen for a client with no stored profile', async () => {
      const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
      await waitFor(() => expect(result.current.state.loading).toBe(false));
      act(() => result.current.actions.handleInputChange('firstName', 'Alice'));
      expect(result.current.state.hasChanges).toBe(true);
      act(() => result.current.actions.handleDiscard());
      expect(result.current.state.profileData.firstName).toBe('Jane');
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('finishes a save without waiting for the client list to reload', async () => {
      const { result } = await openStored();
      mockInvalidateQueries.mockReturnValue(new Promise(() => undefined));
      act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));
      let saved = false;
      await act(async () => {
        saved = await result.current.actions.handleSave();
      });
      expect(saved).toBe(true);
      expect(result.current.state.saving).toBe(false);
      expect(result.current.state.hasChanges).toBe(false);
    });

    // The order production runs in: the save goes through, the drawer
    // refetches the client's record and hands the editor a new object, and
    // only then does the (much larger) client list finish reloading.
    it('stays saved when the record reloads before the client list does', async () => {
      const { result, rerender } = await openStored();
      let listReloaded: () => void = () => undefined;
      mockInvalidateQueries.mockImplementation(({ queryKey }: { queryKey: unknown[] }) =>
        queryKey.length === 1
          ? new Promise<void>((resolve) => {
              listReloaded = resolve;
            })
          : Promise.resolve(),
      );
      act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));

      let save: Promise<boolean> = Promise.resolve(false);
      act(() => {
        save = result.current.actions.handleSave();
      });
      await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalled());
      const sent = mockUpdateClientProfile.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(sent.residentialCity).toBe('Irene');

      // The record changed, so the editor reloads the profile (now the saved one).
      mockFetchQuery.mockResolvedValue({ ...sent });
      rerender({ client: { ...MINIMAL_CLIENT } });
      await waitFor(() => expect(mockFetchQuery).toHaveBeenCalledTimes(2));
      await act(async () => undefined);

      await act(async () => {
        listReloaded();
        await save;
      });
      await act(async () => undefined);

      expect(result.current.state.profileData.residentialCity).toBe('Irene');
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('keeps unsaved edits when the record changes behind the editor', async () => {
      const { result, rerender } = await openStored();
      act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));

      rerender({ client: { ...MINIMAL_CLIENT } });
      await waitFor(() => expect(mockFetchQuery).toHaveBeenCalledTimes(2));
      await act(async () => undefined);

      expect(result.current.state.profileData.residentialCity).toBe('Irene');
      expect(result.current.state.hasChanges).toBe(true);
      act(() => result.current.actions.handleDiscard());
      expect(result.current.state.profileData.residentialCity).toBe('Pretoria');
    });

    it('takes the reloaded record when nothing is unsaved', async () => {
      const { result, rerender } = await openStored();
      mockFetchQuery.mockResolvedValue({ ...STORED, residentialCity: 'Durban' });
      rerender({ client: { ...MINIMAL_CLIENT } });
      await waitFor(() => expect(result.current.state.profileData.residentialCity).toBe('Durban'));
      expect(result.current.state.hasChanges).toBe(false);
    });
  });

  // A row's "Save" stores the profile (until 2026-12 it only closed the row).
  describe("a row's Save", () => {
    const STORED = { firstName: 'Aaron', lastName: 'Teng', email: 'aaron@example.com' };

    async function openStored() {
      mockFetchQuery.mockResolvedValue({ ...STORED });
      mockFetchClientProfile.mockResolvedValue({ success: true, data: { ...STORED } });
      mockUpdateClientProfile.mockResolvedValue(undefined);
      const hook = renderHook(() => useClientProfile(MINIMAL_CLIENT));
      await waitFor(() => expect(hook.result.current.state.profileData.firstName).toBe('Aaron'));
      return hook;
    }

    async function addCompleteBankAccount(
      result: Awaited<ReturnType<typeof openStored>>['result'],
    ) {
      act(() => result.current.actions.addBankAccount());
      const id = result.current.state.profileData.bankAccounts[0].id;
      act(() =>
        result.current.actions.updateBankAccount(id, {
          accountHolderName: 'A Teng',
          bankName: 'FNB',
          accountNumber: '62000000000',
          branchCode: '250655',
        }),
      );
      return id;
    }

    it('stores the profile and closes the row', async () => {
      const { result } = await openStored();
      const id = await addCompleteBankAccount(result);

      let stored = false;
      await act(async () => {
        stored = await result.current.actions.saveBankAccount(id);
      });

      expect(stored).toBe(true);
      expect(mockUpdateClientProfile).toHaveBeenCalledTimes(1);
      const sent = mockUpdateClientProfile.mock.calls[0]?.[1] as { bankAccounts: unknown[] };
      expect(sent.bankAccounts).toHaveLength(1);
      expect(result.current.state.bankAccountsInEditMode.has(id)).toBe(false);
      expect(result.current.state.hasChanges).toBe(false);
      expect(toast.success).toHaveBeenCalledWith('Profile updated successfully');
    });

    it('stores nothing and keeps the row open when the row is incomplete', async () => {
      const { result } = await openStored();
      act(() => result.current.actions.addBankAccount());
      const id = result.current.state.profileData.bankAccounts[0].id;

      let stored = true;
      await act(async () => {
        stored = await result.current.actions.saveBankAccount(id);
      });

      expect(stored).toBe(false);
      expect(mockUpdateClientProfile).not.toHaveBeenCalled();
      expect(result.current.state.bankAccountsInEditMode.has(id)).toBe(true);
      expect(toast.error).toHaveBeenCalled();
    });

    it('sends nothing when the row was opened and closed without a change', async () => {
      mockFetchQuery.mockResolvedValue({
        ...STORED,
        familyMembers: [{ id: 'f1', fullName: 'Mpho Teng', relationship: 'Spouse' }],
      });
      mockUpdateClientProfile.mockResolvedValue(undefined);
      const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
      await waitFor(() => expect(result.current.state.profileData.familyMembers).toHaveLength(1));

      act(() => result.current.actions.editFamilyMember('f1'));
      let stored = false;
      await act(async () => {
        stored = await result.current.actions.saveFamilyMember('f1');
      });

      expect(stored).toBe(true);
      expect(mockUpdateClientProfile).not.toHaveBeenCalled();
      expect(result.current.state.familyMembersInEditMode.has('f1')).toBe(false);
    });

    it('keeps the change on screen, unsaved, when the store fails', async () => {
      const { result } = await openStored();
      const id = await addCompleteBankAccount(result);
      mockUpdateClientProfile.mockRejectedValue(new Error('Network error'));

      let stored = true;
      await act(async () => {
        stored = await result.current.actions.saveBankAccount(id);
      });

      expect(stored).toBe(false);
      expect(result.current.state.profileData.bankAccounts).toHaveLength(1);
      expect(result.current.state.hasChanges).toBe(true);
    });

    // Codex review on #642: a second row saved while the first save was on its
    // way was dropped, and the first save then put back the profile it had
    // sent, losing the second row's edit.
    it('stores a second row saved while the first save is on its way', async () => {
      const { result } = await openStored();
      const first = await addCompleteBankAccount(result);
      const finishes: Array<() => void> = [];
      mockUpdateClientProfile.mockImplementation(
        () => new Promise<void>((resolve) => finishes.push(resolve)),
      );

      let firstSave: Promise<boolean> = Promise.resolve(false);
      act(() => {
        firstSave = result.current.actions.saveBankAccount(first);
      });
      await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalledTimes(1));

      act(() => result.current.actions.addFamilyMember());
      const member = result.current.state.profileData.familyMembers[0].id;
      act(() =>
        result.current.actions.updateFamilyMember(member, {
          fullName: 'Mpho Teng',
          relationship: 'Spouse',
        }),
      );
      let secondSave: Promise<boolean> = Promise.resolve(false);
      act(() => {
        secondSave = result.current.actions.saveFamilyMember(member);
      });

      await act(async () => {
        finishes[0]();
        await firstSave;
      });
      // The second row is still on screen, not replaced by what the first sent.
      expect(result.current.state.profileData.familyMembers).toHaveLength(1);
      await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalledTimes(2));
      await act(async () => {
        finishes[1]();
        expect(await secondSave).toBe(true);
      });

      const sent = mockUpdateClientProfile.mock.calls[1]?.[1] as {
        bankAccounts: unknown[];
        familyMembers: unknown[];
      };
      expect(sent.bankAccounts).toHaveLength(1);
      expect(sent.familyMembers).toHaveLength(1);
      expect(result.current.state.hasChanges).toBe(false);
    });

    it('keeps an edit typed while a save is on its way, as unsaved', async () => {
      const { result } = await openStored();
      const id = await addCompleteBankAccount(result);
      let finish: () => void = () => undefined;
      mockUpdateClientProfile.mockImplementation(
        () => new Promise<void>((resolve) => (finish = resolve)),
      );

      let save: Promise<boolean> = Promise.resolve(false);
      act(() => {
        save = result.current.actions.saveBankAccount(id);
      });
      await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalledTimes(1));
      act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));
      await act(async () => {
        finish();
        await save;
      });

      expect(result.current.state.profileData.residentialCity).toBe('Irene');
      expect(result.current.state.profileData.bankAccounts).toHaveLength(1);
      expect(result.current.state.hasChanges).toBe(true);
      act(() => result.current.actions.handleDiscard());
      expect(result.current.state.profileData.residentialCity).toBeFalsy();
      expect(result.current.state.profileData.bankAccounts).toHaveLength(1);
    });

    it('sends the profile once when Save is pressed twice', async () => {
      const { result } = await openStored();
      const id = await addCompleteBankAccount(result);
      let finish: () => void = () => undefined;
      mockUpdateClientProfile.mockImplementation(
        () => new Promise<void>((resolve) => (finish = resolve)),
      );

      let first: Promise<boolean> = Promise.resolve(false);
      let second: Promise<boolean> = Promise.resolve(false);
      act(() => {
        first = result.current.actions.saveBankAccount(id);
        second = result.current.actions.saveBankAccount(id);
      });
      await waitFor(() => expect(mockUpdateClientProfile).toHaveBeenCalledTimes(1));
      await act(async () => {
        finish();
        await Promise.all([first, second]);
      });

      expect(mockUpdateClientProfile).toHaveBeenCalledTimes(1);
      expect(result.current.state.hasChanges).toBe(false);
    });
  });
});
